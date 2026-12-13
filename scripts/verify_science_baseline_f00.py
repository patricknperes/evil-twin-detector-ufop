"""Read-only verification of the 461 original baseline files; extra files are ignored."""
from pathlib import Path
import hashlib
import json

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "docs/preparacao-cientifica/F00-manifesto.json"


def main():
    files = json.loads(MANIFEST.read_text(encoding="utf-8"))["source_files"]
    problems = []
    for relative, expected in sorted(files.items()):
        path = ROOT / relative
        if not path.is_file():
            problems.append(("MISSING", relative))
        else:
            with path.open("rb") as stream:
                actual = hashlib.file_digest(stream, "sha256").hexdigest()
            if actual != expected:
                problems.append(("CHANGED", relative))
    for kind, relative in problems:
        print(f"{kind}: {relative}")
    print(f"F00: {len(files)-len(problems)}/{len(files)} original files match; extra files not checked.")
    return int(bool(problems))


if __name__ == "__main__":
    raise SystemExit(main())
