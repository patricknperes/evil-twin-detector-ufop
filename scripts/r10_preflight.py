#!/usr/bin/env python3
"""Read-only R10.01 preflight: verify pinned holdouts and report group conflicts.
No new split, model, approval, or test features are emitted. R09 is unchanged.
"""
from __future__ import annotations

import argparse
import hashlib
import hmac
import json
import re
import sys
from collections import Counter
from pathlib import Path

HEX = re.compile(r"[0-9a-f]{64}", re.I)
FOLDS = ("reference", "train", "validation", "test_normal")
KEYS = ("environment_digest", "session_digest", "ap_digest", "bssid_digest")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read_pinned(path, expected):
    require(isinstance(expected, str) and HEX.fullmatch(expected), "Hash esperado invalido")
    raw = path.read_bytes()
    require(hmac.compare_digest(hashlib.sha256(raw).hexdigest(), expected.lower()),
            f"SHA-256 divergente: {path.name}")
    return raw


def ids(values):
    require(isinstance(values, list) and values and all(isinstance(v, str) and HEX.fullmatch(v) for v in values), "Identificadores invalidos")
    result = set(values)
    require(len(result) == len(values), "Identificadores duplicados")
    return result


def sealed(raw):
    obj = json.loads(raw)
    require(obj.get("sealed") is True, "Lacre ausente")
    return ids(obj.get("record_digests"))


def fold_hash(values):
    return hashlib.sha256("\n".join(sorted(values)).encode()).hexdigest()


def audit(dataset: Path, old_test: Path, config: dict):
    paths = dataset / "splits"
    raw = read_pinned(dataset / "records.jsonl", config["records_sha256"])
    old = sealed(read_pinned(old_test, config["old_test_sha256"]))
    new = sealed(read_pinned(paths / "test_normal_SEALED.json", config["new_test_sha256"]))
    require(len(old) == config["old_test_count"] and len(new) == config["new_test_count"], "Contagem de lacres divergente")
    dev = json.loads((paths / "development_assignments.json").read_bytes())
    require(dev.get("test_normal_sealed") is True and dev.get("source_sha256") == hashlib.sha256(raw).hexdigest(), "Plano nao corresponde aos registros")
    require(set(dev["assignment"]) == set(FOLDS[:3]), "Conjuntos de desenvolvimento invalidos")
    folds = {k: ids(dev["assignment"][k]) for k in FOLDS[:3]}
    folds["test_normal"] = new
    lookup = {}
    for name, values in folds.items():
        require(dev["counts"][name] == len(values) and dev["fold_sha256"][name] == fold_hash(values), f"Plano inconsistente: {name}")
        for rid in values:
            require(rid not in lookup, "Registro presente em mais de um conjunto")
            lookup[rid] = name
    protected = old | new
    require(protected <= lookup.keys(), "Identificador protegido ausente na base consolidada")
    mapping = config["environment_groups"]
    require(isinstance(mapping, dict) and mapping and all(isinstance(k,str) and HEX.fullmatch(k) and isinstance(v,str) and v.strip() for k,v in mapping.items()), "Mapa fisico invalido")
    parent = {}
    def find(k):
        parent.setdefault(k, k)
        while parent[k] != k:
            parent[k] = parent[parent[k]]
            k = parent[k]
        return k
    def join(a,b):
        a,b = find(a),find(b)
        if a != b:
            parent[b] = a
    # Only membership metadata is retained; no RF features are used or output.
    rows = {}
    envs = set()
    for line in raw.splitlines():
        r = json.loads(line)
        rid = r["record_digest"]
        require(rid in lookup and rid not in rows, "Registro ausente ou repetido no plano")
        require(r.get("dataset_id") == config["dataset_id"], "Dataset misto ou inesperado")
        env = r["environment_digest"]
        require(env in mapping, "Ambiente sem grupo fisico declarado")
        envs.add(env)
        group = mapping[env]
        node = ("physical",group)
        find(node)
        for key in KEYS:
            value = r.get(key)
            if key == "bssid_digest" and value is None:
                continue
            require(isinstance(value,str) and HEX.fullmatch(value), f"Identificador invalido: {key}")
            join(node,(key,value))
        flags = r.get("quality_flags")
        require(isinstance(flags,list), "Ressalvas invalidas")
        rows[rid] = (group, not flags)
    require(set(rows) == set(lookup) and envs == set(mapping), "Cobertura de registros ou ambientes divergente")
    protected_components = {find(("physical",rows[rid][0])) for rid in protected}
    groups = {}
    for rid,(group,clean) in rows.items():
        g = groups.setdefault(group, {"records":0,"without_quality_flags":0,"reserved_ids":0,"physical_component_reserved":find(("physical",group)) in protected_components,"current_folds":Counter()})
        g["records"] += 1
        g["without_quality_flags"] += clean
        g["reserved_ids"] += rid in protected
        g["current_folds"][lookup[rid]] += 1
    cross = sorted(group for group,g in groups.items() if len(g["current_folds"])>1)
    unprotected = [g for g in groups.values() if not g["physical_component_reserved"]]
    free_components = {find(("physical",group)) for group,g in groups.items() if not g["physical_component_reserved"]}
    conflict = sum(len(values & protected) for name,values in folds.items() if name != "test_normal")
    return {"status":"DIAGNOSTIC_ONLY_NOT_APPROVED", "training_allowed":False,
            "records":len(rows),"old_reserved":len(old),"new_reserved":len(new),"intersection":len(old & new),"protected_union":len(protected),
            "old_reserved_by_fold":{k:len(v & old) for k,v in folds.items()},"protected_in_development":conflict,
            "physical_groups_crossing_current_folds":cross,"groups":groups,
            "strict_remaining_records":sum(g["records"] for g in unprotected),
            "strict_remaining_without_quality_flags":sum(g["without_quality_flags"] for g in unprotected),
            "strict_remaining_components":len(free_components),
            "strict_four_fold_partition_structurally_possible":len(free_components)>=3 and bool(protected_components),
            "note":"Group map is operator-declared, not independently reviewed. R09 training gates are unchanged."}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--dataset",required=True,type=Path)
    p.add_argument("--old-test",required=True,type=Path)
    p.add_argument("--config",required=True,type=Path)
    args=p.parse_args()
    try:
        report=audit(args.dataset,args.old_test,json.loads(args.config.read_bytes()))
    except (ValueError,KeyError,TypeError,OSError) as exc:
        print(f"BLOQUEADO: {exc}",file=sys.stderr)
        return 2
    print(json.dumps(report,indent=2,ensure_ascii=True))
    return 0

if __name__ == "__main__":
    raise SystemExit(main())
