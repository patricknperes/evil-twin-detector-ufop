"""Predeclared proposed acceptance indicators; not an automatic scientific approval."""
from collections import Counter
from research.features.extraction import read_schema


def eligibility_counts(rows):
    return dict(Counter(row.eligibility for row in rows))


def _report(checks):
    return {"status": "PROPOSED_TARGETS_MET" if all(checks.values()) else "PROPOSED_TARGETS_NOT_MET",
            "checks": checks, "thresholds": read_schema()["local_campaign_protocol"]["proposed_acceptance_targets"],
            "scientific_approval": False,
            "note": "Proposed protocol targets; independent review required. Eligible-only rates do not describe excluded observations."}


def proposed_normal_acceptance(metrics):
    targets = read_schema()["local_campaign_protocol"]["proposed_acceptance_targets"]
    far = metrics["false_alert_rate_eligible"]
    return _report({"coverage": metrics["coverage"] >= targets["minimum_coverage"],
                    "normal_false_alert_rate": far is not None and far <= targets["maximum_normal_false_alert_rate"]})


def proposed_labeled_acceptance(result):
    targets = read_schema()["local_campaign_protocol"]["proposed_acceptance_targets"]
    metrics = result["metrics"]
    return _report({"coverage": result["coverage"] >= targets["minimum_coverage"],
                    "coverage_each_class": all(result["class_totals"][label] > 0 and
                        result["class_eligible"][label] / result["class_totals"][label] >= targets["minimum_coverage"]
                        for label in ("NORMAL", "EVIL_TWIN")),
                    "normal_false_alert_rate": metrics["normal_false_alert_rate"] <= targets["maximum_normal_false_alert_rate"],
                    "attack_recall_eligible": metrics["recall"] >= targets["minimum_attack_recall_eligible"]})
