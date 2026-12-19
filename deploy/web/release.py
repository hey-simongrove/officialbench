#!/usr/bin/python3 -I
"""Fixed SSH entry point. Only accept a checked web tarball or the previous release."""
import fcntl
import hashlib
import json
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
ports = {"blue": 3101, "green": 3102}
version = r"[0-9a-f]{40}-[0-9]+-[0-9]+"
site = "https://officialbench.com"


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
            f'map $http_x_deployment_id $web_port {{ default {ports[slot]}; {previous} }}\n')


def receive(name, digest):
    path = root / "releases" / name
    with tempfile.TemporaryFile() as archive:
        shutil.copyfileobj(sys.stdin.buffer, archive)
        archive.seek(0)
        if hashlib.file_digest(archive, "sha256").hexdigest() != digest:
            sys.exit("Invalid digest")
        archive.seek(0)
        path.mkdir()
        shutil.chown(path, "ob-deploy")
        # Extract as an unprivileged user. The data filter confines symlinks to this release.
        run("runuser", "-u", "ob-deploy", "--", "python3", "-I", "-c",
            "import tarfile; tarfile.open(fileobj=open(0,'rb'),mode='r:gz').extractall(filter='data')",
            cwd=path, stdin=archive)
    web = path / "apps/web"
    if not (web / "server.js").is_file() or list(path.rglob(".env*")):
        sys.exit("Invalid standalone bundle")
    run("chown", "-Rh", "root:root", path)
    cache = web / ".next/cache"
    cache.mkdir(exist_ok=True)
    shutil.chown(cache, "ob-web")
    shutil.copytree(web / ".next/static", root / "static" / name)
    shutil.copytree(web / ".next/static/media", root / "media", dirs_exist_ok=True)


def check(slot, proxy=False, public=False):
    base = site if proxy else f"http://127.0.0.1:{ports[slot]}"
    args = ["curl", "-fsS", "--max-time", "25", "--retry", "3", "--retry-delay", "1",
            "--retry-connrefused"]
    if proxy and not public:
        args += ["--resolve", "officialbench.com:443:127.0.0.1", "--cacert", etc / "ca.crt"]
    def fetch(url, *opts):
        return run(*args, *opts, base + url, stdout=subprocess.PIPE).stdout
    # Nginx reload returns before all new workers accept requests.
    for _ in range(8):
        html = fetch("/", "-i")
        if not proxy or b"x-ob-release: " + slot_id(slot).encode() in html.lower():
            break
        time.sleep(1)
    else:
        raise ValueError("Wrong upstream version")
    script = re.search(rb'(/_next/static/[^" ]+?\.js[^" ]*)"', html)
    if not script or not fetch(script[1].decode()):
        raise ValueError("Missing JS")
    snapshot = json.loads(fetch("/api/public/snapshot?region=cn-guangzhou"))["snapshot"]
    # Older releases predate the internal readiness endpoint.
    ready = root / slot / "apps/web/.next/server/app/api/internal/ready/route.js"
    if not proxy and ready.exists():
        empty = json.loads(fetch("/api/internal/ready"))["empty"]
        if empty != (snapshot is None):
            raise ValueError("Snapshot differs from database head")
    if not (snapshot or {}).get("snapshotId"):
        if not (etc / "awaiting-first-snapshot").exists():
            raise ValueError("Missing published snapshot")
        print("Initial launch with empty snapshot")
    else:
        (etc / "awaiting-first-snapshot").unlink(missing_ok=True)
    for key in ("models", "events"):
        if not isinstance(json.loads(fetch("/api/public/degradation/" + key)).get(key), list):
            raise ValueError("Invalid degradation response")
    body = run(*[a if a != "-fsS" else "-sS" for a in args], "--json",
               json.dumps({"credential": "0"*64}), base + "/api/public/submissions/status",
               stdout=subprocess.PIPE).stdout
    if json.loads(body)["error"]["code"] != "SUBMISSION_NOT_FOUND":
        raise ValueError("Submission check failed")


lock = open("/run/lock/ob-web.lock", "w")
fcntl.flock(lock, fcntl.LOCK_EX)
prior = state.read_text()
current = next((s for s in ports if slot_id(s) and f'default "{slot_id(s)}";' in prior), None)
next_slot = "green" if current == "blue" else "blue"
service = f"ob-web@{next_slot}"
if len(sys.argv) == 3 and sys.argv[1] == "--drain":
    if current and slot_id(current) == sys.argv[2]:
        switch(config(current))
        run("systemctl", "stop", service)
    sys.exit()
cmd = sys.argv[1] if len(sys.argv) == 2 else ""
match = re.fullmatch(f"deploy ({version}) ([a-f0-9]{{64}})", cmd)
if match:
    name, digest = match.groups()
    receive(name, digest)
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
    if (etc / "live").exists():
        check(next_slot, proxy=True, public=True)
    run("systemctl", "enable", service)
except BaseException:
    switch(prior)
    if not previous or f'"{previous}"' not in prior:
        run("systemctl", "stop", service)
    if match:
        link.unlink()
        if previous:
            link.symlink_to(root / "releases" / previous)
    raise
if current:
    run("systemctl", "disable", f"ob-web@{current}")
    run("systemd-run", "--on-active=10m", "/usr/local/sbin/ob-release", "--drain", name)
print("Active", next_slot, name, flush=True)
keep = {slot_id(s) for s in ports}
for folder in ("releases", "static"):
    entries = sorted((root / folder).iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)
    for entry in entries[3:]:
        if entry.name not in keep and re.fullmatch(version, entry.name) and time.time()-entry.stat().st_mtime > 604800:
            shutil.rmtree(entry)
