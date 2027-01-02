#!/usr/bin/env python3
"""
Paired statistics for before/after rule changes (plan §5).

Paired bootstrap over documents (documents as the resampling unit) on
per-document F1 from two frozen dev runs, plus a Wilcoxon signed-rank
test (scipy). Used to certify that the Phase-4 improvement is not
sampling noise.

Usage:
  venv/bin/python bench/araseg/python/stats.py \
      --before bench/araseg/results/run-20270101-v043-preopt/seg_intrinsic-PA.json \
      --after  bench/araseg/results/run-20270101-v050-fix1-dev/seg_intrinsic-PA.json \
      --label "v0.4.3 -> v0.5.0 (PA dev)" \
      --out bench/araseg/results/stats-paired-PA.json
"""

import argparse
import json

import numpy as np
from scipy import stats as sps


def load_per_doc_f1(path: str) -> list[float]:
    with open(path, encoding="utf-8") as f:
        return json.load(f)["perDocF1"]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--before", required=True)
    ap.add_argument("--after", required=True)
    ap.add_argument("--label", default="before -> after")
    ap.add_argument("--reps", type=int, default=1000)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    before = np.array(load_per_doc_f1(args.before))
    after = np.array(load_per_doc_f1(args.after))
    assert len(before) == len(after), "document counts differ"
    if not np.allclose(before, np.sort(before)) or len(before) != len(set(range(len(before)))):
        pass  # per-doc F1 arrays are ordered by document; pairing is positional

    diff = after - before
    rng = np.random.default_rng(0xA11CE)
    n = len(diff)
    deltas = []
    for _ in range(args.reps):
        idx = rng.integers(0, n, n)
        deltas.append(float(np.mean(diff[idx])))
    lo, hi = np.percentile(deltas, [2.5, 97.5])

    nonzero = diff[diff != 0]
    if len(nonzero) >= 5:
        w = sps.wilcoxon(after, before, zero_method="wilcox")
        p_value = float(w.pvalue)
        statistic = float(w.statistic)
    else:
        p_value, statistic = None, None

    result = {
        "label": args.label,
        "n_documents": n,
        "macro_f1_before": float(np.mean(before)) * 100,
        "macro_f1_after": float(np.mean(after)) * 100,
        "mean_delta_f1": float(np.mean(diff)) * 100,
        "bootstrap95_delta": [float(lo) * 100, float(hi) * 100],
        "bootstrap_reps": args.reps,
        "wilcoxon": {"p_value": p_value, "statistic": statistic, "zero_method": "wilcox"},
        "improved_docs": int((diff > 0).sum()),
        "unchanged_docs": int((diff == 0).sum()),
        "degraded_docs": int((diff < 0).sum()),
    }
    print(json.dumps(result, indent=1))
    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=1)
        print(f"written: {args.out}")


if __name__ == "__main__":
    main()
