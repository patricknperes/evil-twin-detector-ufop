"""Validate that only the final source ZIP may include the one root README."""
from __future__ import annotations

import json
from pathlib import Path


def documentation_layout_valid(root: Path) -> bool:
    """Accept no README in intermediate phases; one root README in final Phase 14."""
    ignored_generated_dirs = {
        '.pytest_cache', '__pycache__', 'node_modules', '.venv', 'venv',
        'dist', 'build', 'release-out', 'release-staging', '.gradle',
    }
    docs = sorted(
        path.relative_to(root).as_posix()
        for path in root.rglob('*')
        if path.is_file() and path.name.casefold().startswith('readme')
        and path.suffix.casefold() == '.md'
        and not any(part in ignored_generated_dirs for part in path.relative_to(root).parts)
    )
    state_path = root / 'config/phase14-state.json'
    if not state_path.exists():
        return not docs
    try:
        state = json.loads(state_path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return False
    return (
        docs == ['README.md']
        and state.get('phase') == '14'
        and state.get('archive_kind') == 'final'
        and state.get('readme_count') == 1
    )
