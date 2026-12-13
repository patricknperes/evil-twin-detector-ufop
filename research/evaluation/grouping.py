"""Connected environmental/AP/session components, not individual scan counts."""
from research.datasets.pipeline.splits import UnionFind


def independent_groups(records):
    union = UnionFind({}); seen = {}
    for i, row in enumerate(records):
        union.find(i)
        for field in ('environment_digest','ap_digest','session_digest','bssid_digest'):
            if field == 'bssid_digest' and row.get(field) is None:
                continue
            key=(row['dataset_id'],field,row[field])
            if key in seen: union.join(i,seen[key])
            else: seen[key]=i
    return {r['record_digest']:str(union.find(i)) for i,r in enumerate(records)}
