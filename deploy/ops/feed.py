#!/usr/bin/python3 -I
"""Accept only two bounded public JSON feeds. Runs as ob-feed, without sudo."""
import gzip
import json
import os
from pathlib import Path
import sys
import tempfile

name = os.environ.get("SSH_ORIGINAL_COMMAND")
if name not in ("google", "litellm"):
    sys.exit("Unsupported feed")
with gzip.GzipFile(fileobj=sys.stdin.buffer) as stream:
    data = stream.read(32 << 20)
    if stream.read(1):
        sys.exit("Feed too large")
value = json.loads(data)
if name == "google":
    if not isinstance(value, list) or not all(isinstance(i, dict) and i.get("begin") for i in value):
        sys.exit("Invalid incidents")
elif not isinstance(value, dict) or len(value) < 100 or not all(isinstance(i, dict) for i in value.values()):
    sys.exit("Invalid pricing")
folder = Path("/var/lib/ob-feed")
with tempfile.NamedTemporaryFile(dir=folder, delete=False) as target:
    target.write(data)
os.chmod(target.name, 0o644)
os.replace(target.name, folder / (name + ".json"))
