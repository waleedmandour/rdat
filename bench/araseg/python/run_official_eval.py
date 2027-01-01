#!/usr/bin/env python3
"""
Run the OFFICIAL AraSeg scorer (pinned) on RDAT benchmark predictions.

The official scorer is the only source of headline numbers (plan §5).
This script:
  1. downloads scripts/eval.py from the pinned commit and verifies its
     sha256 against bench/araseg/python/pin.json;
  2. runs it per task on bench/araseg/results/<run>/predictions-<TASK>.csv;
  3. parses its output and saves official-<TASK>.json, recording BOTH the
     scorer's printed labels and the corrected interpretation (the scorer
     prints macro_recall as "Precision" and macro_precision as "Recall";
     F1 is unaffected — see ORGANIZER-BUG-REPORT.md);
  4. --label-check runs an all-ones prediction probe (true recall = 100%,
     precision tiny) against the local gold snapshot to empirically
     demonstrate the label swap for the organizers' report.

Requirements (venv recommended):
    python3 -m venv bench/araseg/.cache/venv
    bench/araseg/.cache/venv/bin/pip install -r bench/araseg/python/requirements.txt

Usage:
    python3 bench/araseg/python/run_official_eval.py --run <run-id> --split dev --tasks PA,NP
    python3 bench/araseg/python/run_official_eval.py --label-check --task PA --split dev
"""

import argparse
import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
BENCH = HERE.parent
CACHE = BENCH / ".cache"
RESULTS = BENCH / "results"
DATA = BENCH / "data"
PIN = json.loads((HERE / "pin.json").read_text())

VALID_TASKS = ["PA", "NP", "NoPnx-PA", "NoPnx-NP"]


def fetch_eval_py() -> Path:
    CACHE.mkdir(parents=True, exist_ok=True)
    out = CACHE / f"eval-{PIN['commit'][:8]}.py"
    if out.exists():
        digest = hashlib.sha256(out.read_bytes()).hexdigest()
        if digest == PIN["sha256"]:
            return out
        print(f"WARNING: cached eval.py hash mismatch ({digest}); re-fetching")
    print(f"⇣ downloading official scorer @ {PIN['commit'][:8]} ...")
    urllib.request.urlretrieve(PIN["url"], out)
    digest = hashlib.sha256(out.read_bytes()).hexdigest()
    if digest != PIN["sha256"]:
        raise SystemExit(
            f"FATAL: downloaded eval.py sha256 {digest} != pinned {PIN['sha256']} — "
            "upstream changed; re-pin deliberately (commit + hash + reason) before proceeding."
        )
    return out


def run_scorer(eval_py: Path, task: str, predictions: Path, split: str) -> dict:
    # PYTHONPATH injects python/sitecustomize.py, which forces
    # dtype={"Prediction": str} in pandas.read_csv — the fix recommended
    # upstream in ORGANIZER-BUG-REPORT.md — while the official script
    # stays byte-for-byte unmodified.
    env = {**os.environ, "PYTHONPATH": str(HERE)}
    proc = subprocess.run(
        [sys.executable, str(eval_py), "--task", task, "--predictions", str(predictions), "--split", split],
        capture_output=True, text=True, env=env,
    )
    if proc.returncode != 0:
        raise SystemExit(f"Official scorer failed for {task}:\n{proc.stdout}\n{proc.stderr}")
    printed = {}
    for m in re.finditer(r"^(Precision|Recall|F1):\s*([0-9.]+)", proc.stdout, re.M):
        printed[m.group(1)] = float(m.group(2))
    if not {"Precision", "Recall", "F1"} <= printed.keys():
        raise SystemExit(f"Could not parse scorer output:\n{proc.stdout}")
    # The scorer's printed 'Precision' is macro_recall and its 'Recall' is
    # macro_precision (confirmed at pin.json commit). Record both views.
    return {
        "task": task,
        "split": split,
        "official_printed": printed,  # labels as printed by eval.py (SWAPPED P/R)
        "corrected": {
            "macro_precision": printed["Recall"],
            "macro_recall": printed["Precision"],
            "macro_f1": printed["F1"],
        },
        "note": "eval.py prints macro_recall under 'Precision' and macro_precision under 'Recall' (pin.json commit). F1 unaffected.",
    }


def label_check(task: str, split: str) -> dict:
    """All-ones probe: true recall = 100%, true precision = gold/tokens (small).

    If the scorer prints Precision≈100 it has the labels swapped; if it
    prints Recall≈100 the labels are correct (would falsify our finding).
    """
    gold_file = DATA / f"{task}.{split}.jsonl"
    if not gold_file.exists():
        raise SystemExit(f"label-check needs the gold snapshot {gold_file} — run fetch-araseg.ts first")
    out_csv = CACHE / f"labelcheck-{task}-allones.csv"
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    with open(gold_file, encoding="utf-8") as f, open(out_csv, "w", newline="", encoding="utf-8") as g:
        w = csv.writer(g)
        w.writerow(["Document ID", "Prediction"])
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            w.writerow([row["doc_id"], "1" * len(row["tokens"])])
    eval_py = fetch_eval_py()
    result = run_scorer(eval_py, task, out_csv, split)
    printed = result["official_printed"]
    verdict = (
        "LABELS SWAPPED (printed 'Precision'≈100 = true recall; printed 'Recall' = true precision)"
        if printed["Precision"] > printed["Recall"]
        else "labels appear correct (printed 'Recall'≈100 = true recall)"
    )
    report = {
        "probe": "all-ones predictions: true recall = 1.0, true precision = mean(gold_len/doc_len) — small",
        "verdict": verdict,
        **result,
    }
    out_json = CACHE / f"label-check-{task}-{split}.json"
    out_json.write_text(json.dumps(report, indent=2))
    print(f"\nLabel check for {task}/{split}: {verdict}")
    print(f"  printed Precision={printed['Precision']:.2f}  printed Recall={printed['Recall']:.2f}")
    print(f"  written to {out_json}")
    return report


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", help="run id (directory under bench/araseg/results/)")
    ap.add_argument("--split", default="dev", choices=["train", "dev"])
    ap.add_argument("--tasks", default="PA,NP,NoPnx-PA,NoPnx-NP")
    ap.add_argument("--label-check", action="store_true", help="run the all-ones label-swap probe instead of scoring a run")
    args = ap.parse_args()

    if args.label_check:
        for task in args.tasks.split(","):
            label_check(task, args.split)
        return

    if not args.run:
        ap.error("--run <run-id> is required (or use --label-check)")
    run_dir = RESULTS / args.run
    if not run_dir.exists():
        raise SystemExit(f"Run directory not found: {run_dir}")

    eval_py = fetch_eval_py()
    for task in args.tasks.split(","):
        pred = run_dir / f"predictions-{task}.csv"
        if not pred.exists():
            print(f"skip {task}: no predictions file")
            continue
        result = run_scorer(eval_py, task, pred, args.split)
        out = run_dir / f"official-{task}.json"
        out.write_text(json.dumps(result, indent=2))
        c = result["corrected"]
        print(f"{task:9s} OFFICIAL macro P={c['macro_precision']:.2f} R={c['macro_recall']:.2f} F1={c['macro_f1']:.2f}"
              f"  (scorer printed P={result['official_printed']['Precision']:.2f} R={result['official_printed']['Recall']:.2f} — swapped)")
        print(f"          written {out}")


if __name__ == "__main__":
    main()
