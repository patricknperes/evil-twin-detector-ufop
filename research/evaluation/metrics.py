"""Scientific metrics applicable to *normal* Wi-Fi observations only.

Do not calculate precision/recall/F1/ROC-AUC of real attacks without verified attack labels.
"""
from __future__ import annotations

import math
from statistics import mean
from typing import Sequence


def wilson_interval(events: int, total: int, z: float = 1.959963984540054) -> list[float] | None:
    """Nominal binomial CI; independence may fail for correlated Wi-Fi samples."""
    if not total:
        return None
    if events < 0 or events > total:
        raise ValueError("Events outside range")
    p = events / total
    denominator = 1.0 + z * z / total
    center = (p + z * z / (2 * total)) / denominator
    radius = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total)) / denominator
    lower = min(p, max(0.0, center - radius))
    upper = max(p, min(1.0, center + radius))
    return [lower, upper]


def normal_metrics(scores: Sequence[float], threshold: float,
                   total_observations: int, groups: Sequence[str]) -> dict:
    if len(scores) != len(groups) or len(scores) > total_observations or not math.isfinite(threshold):
        raise ValueError("Invalid normal evaluation inputs")
    if any(not math.isfinite(x) for x in scores):
        raise ValueError("Non-finite model score")
    flagged = [float(value) > threshold for value in scores]  # strict >; ties are not anomalies
    fp = sum(flagged)
    group_flags: dict[str, bool] = {}
    for group, alarm in zip(groups, flagged):
        group_flags[group] = group_flags.get(group, False) or alarm
    group_with_alarm = sum(group_flags.values())
    return {
        "scope": "VERIFIED_NORMAL_ONLY",
        "total_observations": total_observations,
        "eligible": len(scores),
        "ineligible": total_observations - len(scores),
        "coverage": len(scores) / total_observations if total_observations else 0.0,
        "normal_false_alerts": fp,
        "false_alert_rate_eligible": fp / len(scores) if scores else None,
        "false_alert_wilson_95_nominal": wilson_interval(fp, len(scores)),
        "independent_group_count": len(group_flags),
        "groups_with_alert": group_with_alarm,
        "group_alert_rate": group_with_alarm / len(group_flags) if group_flags else None,
        "score_min": min(scores) if scores else None,
        "score_mean": mean(scores) if scores else None,
        "score_max": max(scores) if scores else None,
        "score_interpretation": "Higher score = more anomalous; a score is not proof of Evil Twin",
        "comparison_rule": "score > threshold; score == threshold means no alert",
        "confidence_interval_warning": "Wilson assumes independent observations; Wi-Fi time-series may be correlated",
    }
