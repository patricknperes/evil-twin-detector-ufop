"""Frozen score convention shared by calibration, holdout and desktop runtime."""
from __future__ import annotations

import math


def score_frozen_row(estimator, scaler, vector) -> float:
    import numpy as np
    matrix = np.asarray(vector, dtype=np.float64).reshape(1, -1)
    if not np.isfinite(matrix).all():
        raise ValueError("Non-finite input to frozen scorer")
    scaled = scaler.transform(matrix)
    values = np.asarray(estimator.decision_function(scaled), dtype=np.float64).reshape(-1)
    if values.size != 1 or not math.isfinite(float(values[0])):
        raise ValueError("Invalid frozen model score")
    return -float(values[0])


def score_frozen_rows(estimator, scaler, matrix):
    """Use the same single-observation computation as live inference.

    This avoids silently changing threshold decisions at floating-point ties
    through a different batch scoring implementation.
    """
    import numpy as np
    return np.asarray([score_frozen_row(estimator, scaler, row) for row in matrix], dtype=np.float64)
