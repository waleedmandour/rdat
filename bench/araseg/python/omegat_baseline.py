#!/usr/bin/env python3
"""
Map OmegaT segmentation output onto AraSeg gold tokens, export predictions
CSV in the official scorer format, and score through the official scorer.

Input: OmegaTDump.java output — TSV "docId\tseg1<US>seg2<US>..." where <US>
is \\u001F and literal "\\n" segments mark paragraph breaks. Segments are
located in the dataset `text` field via ordered search (same convention as
the pysbd baseline in calibrate_baselines.py); each segment's last
non-space character credits the owning gold token; the document end is a
boundary.

Usage:
  venv/bin/python bench/araseg/python/omegat_baseline.py \
      --dev bench/araseg/data/PA.dev.jsonl \
      --omegat-out /tmp/repro/omegat-dist/omegat-pa.tsv \
      --task PA --out-dir bench/araseg/results/omegat-baseline-20270101
"""

import argparse
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from run_official_eval import fetch_eval_py, run_scorer  # noqa: E402
from calibrate_baselines import locate_tokens, bits_from_spans  # noqa: E402


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dev", required=True)
    ap.add_argument("--omegat-out", required=True)
    ap.add_argument("--task", default="PA")
    ap.add_argument("--split", default="dev")
    ap.add_argument("--out-dir", required=True)
    args = ap.parse_args()

    rows = [json.loads(l) for l in open(args.dev, encoding="utf-8") if l.strip()]
    texts = {r["doc_id"]: r["text"] for r in rows}
    tokens_by_doc = {r["doc_id"]: r["tokens"] for r in rows}
    labels_by_doc = {r["doc_id"]: r["labels"] for r in rows}

    seg_out = Path(args.omegat_out)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    csv_path = out_dir / f"calibration-omegat-{args.task}.csv"

    import csv as _csv
    covered = 0
    with open(seg_out, encoding="utf-8") as f, open(csv_path, "w", newline="", encoding="utf-8") as g:
        w = _csv.writer(g)
        w.writerow(["Document ID", "Prediction"])
        for line in f:
            line = line.rstrip("\n")
            if not line:
                continue
            doc_id, seg_blob = line.split("\t", 1)
            text = texts[doc_id]
            owner, unfound = locate_tokens(text, tokens_by_doc[doc_id])
            segs = seg_blob.split("\u001F")
            spans = []
            cursor = 0
            for s in segs:
                if s == "\x01":
                    # paragraph-break marker: span is the literal \n in text
                    i = text.find("\n", cursor)
                    if i >= 0:
                        spans.append((i, i + 1))
                        cursor = i + 1
                    continue
                s_stripped = s.strip()
                if not s_stripped:
                    cursor += len(s)  # keep paragraph structure advancing
                    continue
                i = text.find(s_stripped, cursor)
                if i < 0:
                    i = text.find(s_stripped)
                if i < 0:
                    continue
                spans.append((i, i + len(s_stripped)))
                cursor = i + len(s_stripped)
            bits = bits_from_spans(spans, text, owner, len(tokens_by_doc[doc_id]))
            covered += 1
            w.writerow([doc_id, "".join(str(b) for b in bits)])

    eval_py = fetch_eval_py()
    scored = run_scorer(eval_py, args.task, csv_path, args.split)
    c = scored["corrected"]
    result = {
        "tool": "OmegaT 6.1.1 (default segmentation, language ar)",
        "task": args.task,
        "split": args.split,
        "documents_mapped": covered,
        "official": scored,
        "macro_f1": c["macro_f1"],
    }
    out_json = out_dir / f"calibration-omegat-{args.task}.json"
    out_json.write_text(json.dumps(result, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"OmegaT {args.task}: official macro F1 = {c['macro_f1']:.2f} "
          f"(P {c['macro_precision']:.2f} / R {c['macro_recall']:.2f}, corrected labels)")
    print(f"report written: {out_json}")


if __name__ == "__main__":
    main()
