#!/usr/bin/python3 -I
"""Fixed SSH entry point. Only accept a checked op tarball or the previous release."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time

root = Path("/srv/officialbench")
etc = Path("/etc/officialbench")
state = etc / "active.conf"
ports = {"blue": 3211, "green": 3212}
version = r"[0-9a-f]{40}-[0-9]+-[0-9]+"


def run(*args, **kw):
    return subprocess.run(args, check=True, **kw)


def slot_id(slot):
    path = root / slot
    return path.resolve().name if path.is_symlink() else None


def switch(text):
    tmp = state.with_suffix(".next")
    tmp.write_text(text)
    tmp.replace(state)
    run("nginx", "-t")
    run("systemctl", "reload", "nginx")


def config(slot, old=None):
    previous = f'"{slot_id(old)}" {ports[old]};' if old else ""
    return (f'map $host $current_version {{ default "{slot_id(slot)}"; }}\n'
            f'map $http_x_deployment_id $op_port {{ default {ports[slot]}; {previous} }}\n')


def receive(name, digest, patch):
    path = root / "releases" / name
    with tempfile.TemporaryFile() as archive:
        if patch:
            # Decode as the unprivileged uploader and verify the entire reconstructed tar.
            run("runuser", "-u", "ob-deploy", "--", "prlimit", "--fsize=268435456", "--",
                "bash", "-o", "pipefail", "-c", "gzip -dc | rdiff patch /srv/officialbench/base.tar",
                stdout=archive, timeout=900)
        else:
            shutil.copyfileobj(sys.stdin.buffer, archive)
        archive.seek(0)
        if hashlib.file_digest(archive, "sha256").hexdigest() != digest:
            sys.exit("Invalid digest")
        archive.seek(0)
        path.mkdir()
        shutil.chown(path, "ob-deploy")
        # Extract as an unprivileged user. The data filter confines symlinks to this release.
        run("runuser", "-u", "ob-deploy", "--", "python3", "-I", "-c",
            "import tarfile; tarfile.open(fileobj=open(0,'rb'),mode='r:*').extractall(filter='data')",
            cwd=path, stdin=archive)
        if patch:
            archive.seek(0)
            tmp = root / "base.next"
            with tmp.open("wb") as target:
                shutil.copyfileobj(archive, target)
            tmp.chmod(0o644)
            tmp.replace(root / "base.tar")
    op = path / "apps/op"
    if not (op / "server.js").is_file() or list(path.rglob(".env*")):
        sys.exit("Invalid standalone bundle")
    run("chown", "-Rh", "root:root", path)
    cache = op / ".next/cache"
    cache.mkdir(exist_ok=True)
    shutil.chown(cache, "ob-op")
    shutil.copytree(op / ".next/static", root / "static" / name)
    if (op / ".next/static/media").is_dir():
        shutil.copytree(op / ".next/static/media", root / "media", dirs_exist_ok=True)
    if not (path / "worker/src/runner/index.ts").is_file():
        sys.exit("Missing worker")


def check(slot, proxy=False):
    port = 3210 if proxy else ports[slot]

    def fetch(path, *args, target=port):
        return run("curl", "-sS", "--max-time", "15", "--retry", "5", "--retry-delay", "1",
                   "--retry-connrefused", *args, f"http://127.0.0.1:{target}{path}", stdout=subprocess.PIPE).stdout

    for _ in range(10):
        html = fetch("/op/login", "-fi")
        if not proxy or b"x-ob-release: " + slot_id(slot).encode() in html.lower():
            break
        time.sleep(1)
    else:
        raise RuntimeError("Wrong upstream version")
    script = re.search(rb'(/_next/static/[^" ]+?\.js[^" ]*)"', html)
    if not script or not fetch(script[1].decode(), "-f"):
        raise RuntimeError("Missing JS")
    if not proxy:
        fetch("/api/internal/ready", "-f")
    status = ["-o", "/dev/null", "-w", "%{http_code}"]
    if fetch("/api/op/stations", *status) != b"401":
        raise RuntimeError("OP auth check failed")
    if fetch("/api/runner/lease", *status, "-X", "POST", target=3213 if proxy else port) != b"401":
        raise RuntimeError("Runner auth check failed")


def workers(slot):
    tmp = root / "live.next"
    tmp.unlink(missing_ok=True)
    tmp.symlink_to(root / slot)
    tmp.replace(root / "live")
    services = [f"ob-worker@{role}" for role in ("runner", "runner2", "control", "sync")
                if (etc / f"{role}.enabled").exists()]
    if services:
        run("systemctl", "restart", *services)
        time.sleep(5)
        for unit in services:
            run("systemctl", "is-active", "--quiet", unit)


lock = open("/run/lock/ob-op.lock", "w")
fcntl.flock(lock, fcntl.LOCK_EX)
prior = state.read_text()
current = next((s for s in ports if slot_id(s) and f'default "{slot_id(s)}";' in prior), None)
next_slot = "green" if current == "blue" else "blue"
service = f"ob-op@{next_slot}"
if len(sys.argv) == 3 and sys.argv[1] == "--drain":
    if current and slot_id(current) == sys.argv[2]:
        switch(config(current))
        run("systemctl", "stop", service)
    sys.exit()
cmd = sys.argv[1] if len(sys.argv) == 2 else ""
if cmd == "signature":
    run("rdiff", "signature", root / "base.tar")
    sys.exit()
match = re.fullmatch(f"(deploy|patch) ({version}) ([a-f0-9]{{64}})", cmd)
if match:
    operation, name, digest = match.groups()
    receive(name, digest, operation == "patch")
elif cmd == "rollback" and current and slot_id(next_slot):
    name = slot_id(next_slot)
else:
    sys.exit("Unsupported operation or no previous release")

link = root / next_slot
previous = slot_id(next_slot)
if match and previous and f'"{previous}"' in prior:
    switch(config(current))
    prior = state.read_text()
if match:
    run("systemctl", "stop", service)
    link.unlink(missing_ok=True)
    link.symlink_to(root / "releases" / name)
try:
    run("systemctl", "start", service)
    check(next_slot)
    switch(config(next_slot, current))
    check(next_slot, proxy=True)
    workers(next_slot)
    run("systemctl", "enable", service)
except BaseException:
    switch(prior)
    if current:
        workers(current)
    if not previous or f'"{previous}"' not in prior:
        run("systemctl", "stop", service)
    if match:
        link.unlink()
        if previous:
            link.symlink_to(root / "releases" / previous)
    raise
if current:
    run("systemctl", "disable", f"ob-op@{current}")
    run("systemd-run", "--on-active=10m", "/usr/local/sbin/ob-release", "--drain", name)
print("Active", next_slot, name, flush=True)
keep = {slot_id(s) for s in ports}
for folder in ("releases", "static"):
    entries = sorted((root / folder).iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
    for entry in entries[3:]:
        if entry.name not in keep and re.fullmatch(version, entry.name) and time.time()-entry.stat().st_mtime > 604800:
            shutil.rmtree(entry)
