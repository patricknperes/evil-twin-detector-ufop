"""Prepared isolated mathematical checks, not actual scientific outcomes."""
import math

import pytest
from research.evaluation.metrics import normal_metrics, wilson_interval


def test_strict_threshold_comparison_and_coverage():
    report = normal_metrics([0.1, 0.5, 0.51], 0.5, 4, ["g1", "g1", "g2"])
    assert report["normal_false_alerts"] == 1
    assert report["coverage"] == 0.75
    assert report["groups_with_alert"] == 1
    assert report["scope"] == "VERIFIED_NORMAL_ONLY"


def test_nominal_wilson_bounds():
    for n, k in [(100, 0), (100, 100), (20, 2)]:
        lower, upper = wilson_interval(k, n)
        assert 0 <= lower <= k / n <= upper <= 1


def test_invalid_inputs_rejected():
    with pytest.raises(ValueError):
        normal_metrics([float("nan")], 0.3, 1, ["g"])
    with pytest.raises(ValueError):
        normal_metrics([0.2], float("inf"), 1, ["g"])
