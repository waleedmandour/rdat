"""
Environment shim for running the OFFICIAL AraSeg scorer unmodified.

The official scripts/eval.py reads the prediction CSV without an explicit
dtype (pd.read_csv(path, header=0)). pandas then infers the all-numeric
Prediction column as int64 when every value parses — silently
overflow-wrapping prediction strings longer than 19 digits — which either
crashes eval.py ('int' object is not iterable) or corrupts the metric.
This is reported upstream in ORGANIZER-BUG-REPORT.md (suggested fix:
dtype={"Prediction": str}).

This shim forces exactly that suggested fix at the pandas call site while
leaving the official script byte-for-byte unmodified. It is loaded via
PYTHONPATH by bench/araseg/python/run_official_eval.py and does nothing
else. Remove it once the organizers ship the dtype fix.
"""

import pandas as pd  # noqa: E402

_orig_read_csv = pd.read_csv


def _read_csv_str_predictions(*args, **kwargs):
    dtype = kwargs.pop("dtype", None)
    if dtype is None:
        dtype = {}
    if isinstance(dtype, dict):
        dtype = {**dtype, "Prediction": str}
        kwargs["dtype"] = dtype
    else:
        kwargs["dtype"] = str
    return _orig_read_csv(*args, **kwargs)


pd.read_csv = _read_csv_str_predictions
