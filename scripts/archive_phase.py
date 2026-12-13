#!/usr/bin/env python3
"""Create a safe full-repository phase archive, never a differential patch."""

import argparse
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
EXCLUDED_DIRS = {
    ".git", ".venv", "venv", "node_modules", "__pycache__", "dist", "dist-electron", "dist-renderer", "build",
    ".pytest_cache", ".mypy_cache", ".ruff_cache", ".gradle", ".idea", ".vscode",
    "coverage", ".playwright", "release-staging", "release-out",
}
EXCLUDED_SUFFIXES = {".pyc", ".db", ".sqlite", ".sqlite3", ".pem", ".key", ".p12", ".jks", ".joblib", ".pkl", ".pickle", ".npz", ".npy", ".pfx", ".keystore", ".apk", ".aab", ".AppImage", ".deb", ".exe"}
EXCLUDED_NAMES = {".env", ".DS_Store", "Thumbs.db"}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--phase", required=True, help="00..14 or final")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    if not (re.fullmatch(r"0[0-9]|1[0-4]", args.phase) or args.phase == "final"):
        parser.error("phase must be 00..14 or final")
    files = []
    for path in ROOT.rglob("*"):
        if not path.is_file() or path.is_symlink():
            continue
        relative = path.relative_to(ROOT)
        if any(part in EXCLUDED_DIRS for part in relative.parts):
            continue
        # Raw/derived research data are private and never belong to distributable ZIPs.
        if relative.parts[:3] in (("research", "datasets", "raw"),
                                  ("research", "datasets", "processed")):
            continue
        # Scientific approvals, sealed split assignments and trained releases are private
        # even when generated within the repository. Only definitions/scripts are shipped.
        private_roots = (
            ("research", "artifacts"),
            ("research", "runs"),
            ("research", "results"),
            ("research", "datasets", "approvals"),
            ("research", "datasets", "splits"),
            ("apps", "android", "android", "app", "src", "main", "assets", "model_release"),
        )
        if any(relative.parts[:len(prefix)] == prefix for prefix in private_roots):
            continue
        if path.suffix in EXCLUDED_SUFFIXES or path.name in EXCLUDED_NAMES:
            continue
        if path.name.startswith(".env") and path.name != ".env.example":
            continue
        if path.suffix in {".pcap", ".pcapng", ".cap"}:
            continue
        files.append(path)
    readmes = [f for f in files if f.name.casefold().startswith("readme") and f.suffix.casefold() == ".md"]
    if args.phase == "final" and [f.relative_to(ROOT).as_posix() for f in readmes] != ["README.md"]:
        raise SystemExit("Final phase must contain exactly one README.md")
    if args.phase != "final" and readmes:
        raise SystemExit("Intermediate phase must not contain README.md")
    if not files:
        raise SystemExit("No files to archive")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(args.output, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(files):
            arcname = f"evil-twin-detector-2.0/{path.relative_to(ROOT).as_posix()}"
            archive.write(path, arcname)
    with zipfile.ZipFile(args.output) as archive:
        assert archive.testzip() is None
        names = archive.namelist()
        assert len(names) == len(files)
        assert len(set(names)) == len(names)
        assert all(name.startswith("evil-twin-detector-2.0/") for name in names)
        assert not any(name.lower().endswith("/readme.md") for name in names) if args.phase != "final" else True
        json.loads(archive.read("evil-twin-detector-2.0/config/requirements.json"))
    print(f"Archive OK: {args.output} ({len(files)} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
