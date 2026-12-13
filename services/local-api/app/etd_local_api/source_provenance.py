"""Record source checkout provenance at scanner initialization."""

from __future__ import annotations

import re
import subprocess
import sys

from datetime import datetime, timezone
from pathlib import Path


def capture_source_provenance(
    root: Path | None = None,
) -> dict:
    provenance = {
        'schema_version': 1,
        'git_commit': None,
        'working_tree_state': 'UNKNOWN',
        'captured_at_utc': datetime.now(
            timezone.utc
        ).isoformat(),
        'capture_scope': 'SCANNER_INITIALIZATION',
    }

    if getattr(sys, 'frozen', False):
        return provenance

    root = root or Path(__file__).resolve().parents[4]

    if not (root / '.git').exists():
        return provenance

    def git(*args):
        return subprocess.run(
            ['git', '--no-optional-locks', *args],
            cwd=root,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=5,
            check=True,
        ).stdout

    try:
        commit = git(
            'rev-parse', '--verify', 'HEAD'
        ).decode('ascii').strip()

        if not re.fullmatch(r'[0-9a-f]{40}', commit):
            return provenance

        status = git(
            'status',
            '--porcelain',
            '--untracked-files=normal',
        )

        confirmed_commit = git(
            'rev-parse', '--verify', 'HEAD'
        ).decode('ascii').strip()

        if commit != confirmed_commit:
            return provenance

        provenance['git_commit'] = commit

        provenance['working_tree_state'] = (
            'DIRTY' if status.strip() else 'CLEAN'
        )

    except (
        OSError,
        subprocess.SubprocessError,
        UnicodeError,
    ):
        pass

    return provenance