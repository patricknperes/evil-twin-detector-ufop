"""Descriptive statistics and ablation diagnostics using development folds only."""
from __future__ import annotations

import math
from collections import Counter

import numpy as np

from research.features.extraction import FeatureRow


def feature_report(rows: list[FeatureRow], names: list[str]) -> dict:
    eligible = [row for row in rows if row.eligibility == "ELIGIBLE"]
    matrix = np.asarray([[row.values[name] for name in names] for row in eligible], dtype=np.float64)
    summaries: dict = {}
    for name in names:
        observed = [float(row.values[name]) for row in eligible if name in row.values]
        missing = [row for row in rows if name not in row.values]
        summaries[name] = {
            "observed": len(observed), "missing": len(missing),
            "statistics_scope": "ELIGIBLE_TRAIN_ROWS_ONLY",
            "unique_values": len(set(observed)),
            "variance": float(np.var(observed, ddof=1)) if len(observed) > 1 else None,
            "min": min(observed) if observed else None, "max": max(observed) if observed else None,
            "mean": float(np.mean(observed)) if observed else None,
        }
    correlations = {}
    for i, left in enumerate(names):
        for j in range(i + 1, len(names)):
            right = names[j]
            if len(eligible) > 2 and np.std(matrix[:, i]) > 1e-12 and np.std(matrix[:, j]) > 1e-12:
                correlations[f"{left}__{right}"] = float(np.corrcoef(matrix[:, i], matrix[:, j])[0, 1])
            else:
                correlations[f"{left}__{right}"] = None
    return {
        "source": "TRAIN_ONLY_STATISTICS_AND_ABLATION_SCREENING",
        "observations": len(rows), "eligible": len(eligible),
        "eligibility_counts": dict(Counter(row.eligibility for row in rows)),
        "features": summaries, "pearson_correlation_on_complete_training_rows": correlations,
        "variance_and_correlation_scope": "No validation or test data used in descriptive feature selection",
    }
