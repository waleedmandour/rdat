#!/usr/bin/env python3
"""
Phase 2 calibration gate — AraSeg baseline reproduction (RDAT harness).

Ported from CorpusMind engine/eval/calibration_sentence.py (which
reproduced the paper's NP row exactly and PA within 0.21 F1), adapted to
the official scorer via run_official_eval.run_scorer (headline numbers
come from eval.py, not from local aggregation — plan §5).

Protocol (disclosed, chosen for paper parity — see CorpusMind):
- binary classification of "does a sentence boundary follow gold token t";
- gold tokens are located in the dataset `text` field via a monotonic
  indexOf-style walk (same owner-map construction as the TS harness);
- each baseline's sentence spans are credited to the gold token owning
  the span's last non-space character; the document end is a boundary
  (AraSeg convention);
- punkt and the spaCy sentencizer run WITHIN paragraphs with a forced
  boundary at every paragraph end (required to reproduce the paper's PA
  rows); pysbd(ar) already splits on newlines and runs on the full text;
- NLTK Punkt is TRAINED per condition on the AraSeg train split's
  detokenized text (paper: "an unsupervised NLTK Punkt segmenter trained
  on ARASEG"). The shared-task repos ship a 174-doc train sample —
  disclosed; CorpusMind reproduced the paper's numbers with it.

Gate (plan Phase 2): each tool's OFFICIAL macro F1 on PA dev must be
within 0.5 of the paper's Table 4 value:
  punkt 65.2 · pysbd 63.1 · spaCy 67.3 · paragraph-only 45.2
No RDAT number is manuscript-quotable until this gate passes.

Usage:
  venv/bin/python bench/araseg/python/calibrate_baselines.py \
      --task PA --dev bench/araseg/data/PA.dev.jsonl \
      --punkt-train bench/araseg/data/PA.train.jsonl \
      --tools punkt,pysbd,spacy,para --out <run-dir>/calibration-PA.json
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from run_official_eval import fetch_eval_py, run_scorer  # noqa: E402

# Paper Table 4, dev split, macro F1 (x100). Paragraph-only row = the
# paper's "Paragraph Breaks" baseline (exists only in the PA variants).
PAPER_TABLE4 = {
    "PA": {"punkt": 65.2, "pysbd": 63.1, "spacy": 67.3, "para": 45.2},
    "NP": {"punkt": 52.3, "pysbd": 52.1, "spacy": 54.3, "para": None},
    "NoPnx-PA": {"punkt": 45.2, "pysbd": 45.2, "spacy": 45.2, "para": 45.2},
    "NoPnx-NP": {"punkt": 6.8, "pysbd": 6.8, "spacy": 6.8, "para": None},
}
GATE_TOLERANCE = 0.5


def load_rows(path: Path) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def locate_tokens(text: str, tokens: list[str]) -> tuple[list[int | None], int]:
    """Owner map for the DATASET text: sequential indexOf walk (mirrors
    bench/araseg/lib/alignment.ts). Returns (owner, unfound_count)."""
    owner: list[int | None] = [None] * len(text)
    search_from = 0
    unfound = 0
    for idx, tok in enumerate(tokens):
        if not tok:
            unfound += 1
            continue
        i = text.find(tok, search_from)
        if i < 0:
            unfound += 1
            continue
        for c in range(i, i + len(tok)):
            owner[c] = idx
        search_from = i + len(tok)
    return owner, unfound


def bits_from_spans(
    spans: list[tuple[int, int]], text: str, owner: list[int | None], n_tokens: int
) -> list[int]:
    """Credit sentence spans to the gold token owning the span's last
    non-space character; the document end is a boundary (AraSeg convention)."""
    bits = [0] * n_tokens

    def credit(char_pos: int) -> None:
        j = min(char_pos, len(owner) - 1)
        while j >= 0 and (owner[j] is None or text[j].isspace()):
            j -= 1
        if j >= 0 and owner[j] is not None:
            bits[owner[j]] = 1  # type: ignore[index]

    for _start, end in spans:
        credit(end - 1)
    credit(len(text) - 1)
    return bits


def punkt_spans(text: str, tokenizer: Any) -> list[tuple[int, int]]:
    try:  # NLTK >= 3.9: PunktSentenceTokenizer.span_tokenize
        return list(tokenizer.span_tokenize(text))
    except AttributeError:
        out, cursor = [], 0
        for sent in tokenizer.tokenize(text):
            i = text.find(sent, cursor)
            i = cursor if i < 0 else i
            out.append((i, i + len(sent)))
            cursor = i + len(sent)
        return out


def pysbd_spans(text: str, segmenter: Any) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    cursor = 0
    for sent in segmenter.segment(text):
        s = sent.strip()
        if not s:
            continue
        i = text.find(s, cursor)
        if i < 0:
            i = text.find(s)
        if i < 0:
            continue
        out.append((i, i + len(s)))
        cursor = i + len(s)
    return out


def spacy_spans(text: str, nlp: Any) -> list[tuple[int, int]]:
    return [(s.start_char, s.end_char) for s in nlp(text).sents]


def paragraph_slices(text: str) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    start = 0
    for i, ch in enumerate(text):
        if ch == "\n":
            if i > start:
                out.append((start, i))
            start = i + 1
    if start < len(text):
        out.append((start, len(text)))
    return out


def spans_split_on_paragraphs(text: str, base: Any, kind: str) -> list[tuple[int, int]]:
    """Run `base` within each paragraph; force a boundary at every
    paragraph end (verified against Table 4 of arXiv:2606.08025 —
    punkt/sentencizer ignore bare newlines on their own; pysbd(ar)
    already splits on them and runs on the full text)."""
    spans: list[tuple[int, int]] = []
    for start, end in paragraph_slices(text):
        seg = text[start:end]
        if kind == "punkt":
            for s0, s1 in punkt_spans(seg, base):
                spans.append((start + s0, start + s1))
        else:
            for s0, s1 in spacy_spans(seg, base):
                spans.append((start + s0, start + s1))
        spans.append((start, end))
    return spans


def detokenize_for_punkt(tokens: list[str]) -> str:
    """Detokenized text for Punkt training: space-joined tokens, with
    whitespace-only ('\\n' marker) tokens rendered as real newlines
    (CorpusMind construction)."""
    parts: list[str] = []
    for idx, tok in enumerate(tokens):
        if idx:
            parts.append(" ")
        parts.append("\n" if not tok.strip() else tok)
    return "".join(parts)


def train_punkt(train_rows: list[dict[str, Any]]) -> Any:
    from nltk.tokenize.punkt import PunktSentenceTokenizer

    texts = [detokenize_for_punkt(r["tokens"]) for r in train_rows]
    tok = PunktSentenceTokenizer()
    tok.train("\n\n".join(texts))
    return tok


def write_predictions_csv(path: Path, rows: list[dict[str, Any]], bits_per_doc: dict[str, list[int]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["Document ID", "Prediction"])
        for r in rows:
            w.writerow([r["doc_id"], "".join(str(b) for b in bits_per_doc[r["doc_id"]])])


def main() -> None:
    ap = argparse.ArgumentParser(description="AraSeg Phase-2 calibration gate")
    ap.add_argument("--task", default="PA", choices=["PA", "NP", "NoPnx-PA", "NoPnx-NP"])
    ap.add_argument("--split", default="dev")
    ap.add_argument("--dev", required=True, help="dev JSONL (shared-task schema)")
    ap.add_argument("--punkt-train", required=True, help="train JSONL for Punkt fitting")
    ap.add_argument("--tools", default="punkt,pysbd,spacy,para")
    ap.add_argument("--out-dir", required=True, help="run directory for predictions + report")
    args = ap.parse_args()

    tools = [t.strip() for t in args.tools.split(",") if t.strip()]
    rows = load_rows(Path(args.dev))
    if not rows:
        raise SystemExit("no documents in dev file")
    print(f"loaded {len(rows)} dev documents")

    tokenizers: dict[str, Any] = {}
    if "punkt" in tools:
        tokenizers["punkt"] = train_punkt(load_rows(Path(args.punkt_train)))
        print("punkt: trained on train split")
    if "pysbd" in tools:
        import pysbd
        tokenizers["pysbd"] = pysbd.Segmenter(language="ar", clean=False)
    if "spacy" in tools:
        import spacy
        nlp = spacy.blank("ar")
        nlp.add_pipe("sentencizer")
        tokenizers["spacy"] = nlp

    eval_py = fetch_eval_py()
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    report: dict[str, Any] = {
        "task": args.task,
        "split": args.split,
        "documents": len(rows),
        "protocol": "owner-map credit on dataset text; punkt/spacy per-paragraph with forced paragraph-end boundary; pysbd(ar) full-text; punkt trained on train split (174-doc shared-task sample, disclosed); doc end forced as boundary; OFFICIAL scorer as the source of numbers",
        "gate_tolerance": GATE_TOLERANCE,
        "paper_values": PAPER_TABLE4[args.task],
        "results": {},
    }
    gate_ok = True
    for tool in tools:
        tk = tokenizers.get(tool)
        bits_per_doc: dict[str, list[int]] = {}
        total_unfound = 0
        for r in rows:
            text = r["text"]
            owner, unfound = locate_tokens(text, r["tokens"])
            total_unfound += unfound
            if tool == "punkt":
                spans = spans_split_on_paragraphs(text, tk, "punkt")
            elif tool == "pysbd":
                spans = pysbd_spans(text, tk)
            elif tool == "spacy":
                spans = spans_split_on_paragraphs(text, tk, "spacy")
            elif tool == "para":
                spans = paragraph_slices(text)
            else:
                raise SystemExit(f"unknown tool: {tool}")
            bits_per_doc[r["doc_id"]] = bits_from_spans(spans, text, owner, len(r["tokens"]))

        csv_path = out_dir / f"calibration-{tool}-{args.task}.csv"
        write_predictions_csv(csv_path, rows, bits_per_doc)
        scored = run_scorer(eval_py, args.task, csv_path, args.split)
        macro_f1 = scored["corrected"]["macro_f1"]  # already x100 from the printed format
        paper = PAPER_TABLE4[args.task].get(tool)
        delta = macro_f1 - paper if paper is not None else None
        ok = abs(delta) <= GATE_TOLERANCE if delta is not None else True
        gate_ok = gate_ok and ok
        report["results"][tool] = {
            "official": scored,
            "macro_f1": macro_f1,
            "paper_macro_f1": paper,
            "delta_vs_paper": delta,
            "gate": "PASS" if ok else "FAIL",
            "alignment_unfound_tokens": total_unfound,
        }
        d = f"{delta:+.2f}" if delta is not None else "n/a"
        print(f"  {tool:6s} official macro F1 = {macro_f1:.2f}  (paper {paper}, delta {d})  gate {'PASS' if ok else 'FAIL'}")

    report["gate"] = "PASS" if gate_ok else "FAIL"
    out_path = out_dir / f"calibration-{args.task}.json"
    out_path.write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\nGATE: {report['gate']}  (tolerance {GATE_TOLERANCE} macro-F1 vs paper Table 4)")
    print(f"report written: {out_path}")
    if not gate_ok:
        sys.exit(1)


if __name__ == "__main__":
    main()
