#!/usr/bin/env python3
"""Read-only inspection of available build tools, without installing packages."""

import json
import platform
import shutil
import subprocess
import sys
from pathlib import Path

COMMANDS = {
    "node": ["node", "--version"],
    "npm": ["npm", "--version"],
    "tsc": ["tsc", "--version"],
    "python": [sys.executable, "--version"],
    "java": ["java", "-version"],
    "javac": ["javac", "-version"],
    "gradle": ["gradle", "--version"],
    "adb": ["adb", "version"],
    "sdkmanager": ["sdkmanager", "--version"],
    "git": ["git", "--version"],
}


def main() -> int:
    details = {"system": platform.platform(), "tools": {}}
    for name, argv in COMMANDS.items():
        if not shutil.which(argv[0]) and not Path(argv[0]).is_file():
            details["tools"][name] = {"available": False}
            continue
        result = subprocess.run(argv, capture_output=True, text=True, timeout=15, check=False)
        details["tools"][name] = {
            "available": result.returncode == 0,
            "detail": (result.stdout or result.stderr).strip().splitlines()[0:2],
        }
    print(json.dumps(details, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
