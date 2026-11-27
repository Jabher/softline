#!/usr/bin/env python3
"""Convert decrypted SOPS JSON on stdin to a private Compose env file."""
import json
import os
from pathlib import Path
import re
import sys

values = json.load(sys.stdin)
lines = []
for key, value in values.items():
    if not re.fullmatch(r"[A-Z_][A-Z0-9_]*", key):
        raise ValueError("Invalid environment variable name")
    if not isinstance(value, str) or any(c in value for c in "\r\n\0"):
        raise ValueError(f"{key}: expected a single-line string")
    escaped = value.replace("\\", "\\\\").replace("'", "\\'")
    lines.append(f"{key}='{escaped}'\n")
target = Path(sys.argv[1])
temporary = target.with_suffix(".tmp")
with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as stream:
    stream.writelines(lines)
os.chmod(temporary, 0o600)
os.replace(temporary, target)

if len(sys.argv) > 2:
    template = Path(__file__).with_name("Caddyfile").read_text()
    hashed = values["BASIC_AUTH_HASH"]
    if not re.fullmatch(r"\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}", hashed):
        raise ValueError("Expected bcrypt BASIC_AUTH_HASH")
    Path(sys.argv[2]).write_text(template.replace("__BASIC_AUTH_HASH__", hashed))
