"""Group-isolated, deterministic experimental split planning, never row-random."""

from __future__ import annotations

import hashlib
import json
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path


class SplitBlocked(ValueError):
    """Independent experimental units are insufficient or data are not proven eligible."""


@dataclass
class UnionFind:
    parent: dict[int, int]

    def find(self, item: int) -> int:
        self.parent.setdefault(item, item)
        if self.parent[item] != item:
            self.parent[item] = self.find(self.parent[item])
        return self.parent[item]

    def join(self, x: int, y: int) -> None:
        a, b = self.find(x), self.find(y)
        if a != b:
            self.parent[max(a, b)] = min(a, b)


def plan_split(records_file: Path, *, fractions=(0.2, 0.5, 0.15, 0.15)) -> dict:
    names = ("reference", "train", "validation", "test_normal")
    if len(fractions) != 4 or abs(sum(fractions) - 1) > 1e-8 or any(x <= 0 for x in fractions):
        raise SplitBlocked("Four strictly positive proportions summing to one required")
    union = UnionFind({})
    first_seen: dict[str, int] = {}
    record_keys: list[tuple[str, int]] = []
    seen_ids: set[str] = set()
    with records_file.open("r", encoding="utf-8") as stream:
        for index, line in enumerate(stream):
            record = json.loads(line)
            for required in ("record_digest", "dataset_id", "environment_digest", "session_digest", "ap_digest"):
                if not isinstance(record.get(required), str) or not record[required]:
                    raise SplitBlocked(f"Record {index} is missing grouping key {required}")
            # Context/session leakage and repeated AP across folds are forbidden; component may
            # merge many sessions. Never silently weaken the rule to achieve a split.
            namespace = record["dataset_id"]
            keys = [f"env/{namespace}/{record['environment_digest']}",
                    f"session/{namespace}/{record['session_digest']}",
                    f"ap/{namespace}/{record['ap_digest']}"]
            if record["record_digest"] in seen_ids:
                raise SplitBlocked("Repeated record digest")
            seen_ids.add(record["record_digest"])
            bssid = record.get("bssid_digest")
            if bssid is not None:
                if not isinstance(bssid, str) or not bssid:
                    raise SplitBlocked("Invalid BSSID grouping key")
                keys.append(f"bssid/{namespace}/{bssid}")
            union.find(index)
            for key in keys:
                if key in first_seen:
                    union.join(index, first_seen[key])
                else:
                    first_seen[key] = index
            record_keys.append((record["record_digest"], index))
    if len(record_keys) < 4:
        raise SplitBlocked("Need at least four actual observations")
    groups: dict[int, list[str]] = defaultdict(list)
    for identifier, index in record_keys:
        groups[union.find(index)].append(identifier)
    if len(groups) < 4:
        raise SplitBlocked(
            f"Only {len(groups)} isolated component(s). Cannot create four folds without "
            "sharing environment, session or AP identifiers. Collect independent contexts."
        )
    sorted_groups = sorted(groups.values(), key=lambda group: (-len(group), min(group)))
    allocation: dict[str, list[str]] = {name: [] for name in names}
    allocated_groups: dict[str, int] = {name: 0 for name in names}
    total = len(record_keys)
    # Seed each fold with one independent component before balancing the remaining ones.
    for position, group in enumerate(sorted_groups):
        if position < 4:
            name = names[position]
        else:
            name = min(names, key=lambda item: (len(allocation[item]) / (fractions[names.index(item)] * total), item))
        allocation[name].extend(group)
        allocated_groups[name] += 1
    fingerprints = {name: hashlib.sha256("\n".join(sorted(vals)).encode()).hexdigest()
                    for name, vals in allocation.items()}
    source_hash = hashlib.sha256()
    with records_file.open("rb") as source:
        while chunk := source.read(1024 * 1024):
            source_hash.update(chunk)
    return {
        "split_plan_version": "1.0.0",
        "protocol": "CONNECTED_COMPONENT_STRICT_ENV_SESSION_AP",
        "source_sha256": source_hash.hexdigest(),
        "split_names": list(names),
        "counts": {name: len(allocation[name]) for name in names},
        "component_count": len(groups),
        "components_by_split": allocated_groups,
        "fold_sha256": fingerprints,
        "assignment": allocation,
        "test_normal_sealed": True,
        "training_approval": "BLOCKED: source normality evidence and record provenance require independent review",
        "limitations": ["Strict AP and available BSSID overlap prevention may require additional independent environments",
                        "Group split alone does not confirm normality or prevent domain shift"],
    }


def store_split(plan: dict, destination: Path) -> None:
    """Store test identifiers separately from development plan, without opening test content."""
    if destination.exists():
        raise SplitBlocked("Refusing to overwrite an existing scientific split")
    destination.mkdir(parents=True, exist_ok=False)
    assignment = dict(plan["assignment"])
    test_ids = assignment.pop("test_normal")
    main = {k: v for k, v in plan.items() if k != "assignment"}
    main["assignment"] = assignment
    (destination / "development_assignments.json").write_text(json.dumps(main, indent=2) + "\n")
    test_path = destination / "test_normal_SEALED.json"
    test_path.write_text(json.dumps({"sealed": True, "record_digests": test_ids}, indent=2) + "\n")
    test_path.chmod(0o600)
