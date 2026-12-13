#!/usr/bin/env python3
"""Install the current repository's declared dependencies without starting services."""

import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--skip-python", action="store_true")
    parser.add_argument("--skip-node", action="store_true")
    args = parser.parse_args()
    commands = []
    if not args.skip_node:
        commands.append(["npm", "install", "--no-audit", "--no-fund"])
    if not args.skip_python:
        commands.append([sys.executable, "-m", "pip", "install", "-e", "."])
    for command in commands:
        print("Installing declared dependencies for:", command[0], flush=True)
        result = subprocess.run(command, cwd=ROOT, check=False)
        if result.returncode != 0:
            return result.returncode
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
