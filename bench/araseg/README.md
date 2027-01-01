# bench/araseg — RDAT Arabic sentence segmentation vs the AraSeg benchmark

Protocol-compliant evaluation harness for RDAT's embedded Arabic sentence
segmenter (`src/lib/segmentation/`) against **AraSeg** — the benchmark corpus
of the Arabic Sentence Segmentation Shared Task 2026 (ArabicNLP @ EMNLP 2026).

Supersedes `scripts/benchmark-segmentation.ts` (pooled micro-only metric,
approximate alignment, and a terminal-boundary crediting bug — see
*History* below).

## Attribution (get this right)

**AraSeg** is authored by **Elkholy, Elmadani, Habash & Alhafni (2026)** —
MBZUAI / NYU Abu Dhabi:

- Paper: *Arabic Sentence Segmentation Across Genres and Punctuation
  Conditions*, Findings of EMNLP 2026 — [arXiv:2606.08025](https://arxiv.org/abs/2606.08025)
- Shared task + official scorer: [mbzuai-nlp/araseg-shared-task-2026](https://github.com/mbzuai-nlp/araseg-shared-task-2026) (MIT)
- Data: HF [`MBZUAI/AraSeg-2026-Shared-Task-{PA,NP,NoPnx-PA,NoPnx-NP}`](https://huggingface.co/datasets/MBZUAI/AraSEG) (CC-BY-SA-4.0; BAREC-derived portions CC BY-SA)

**NAMAA-Community is a shared-task participant, not the dataset source.** An
earlier version of RDAT's benchmark misattributed the corpus to NAMAA — the
error is corrected here and in `scripts/benchmark-segmentation.ts`.

**License discipline:** data is fetched at benchmark time, written to
`bench/araseg/data/` (gitignored) and checksum-pinned in
`data/SHA256SUMS.txt`. **Never commit or redistribute the data.**

## Protocol (what makes a number quotable)

1. **Headline numbers come from the official scorer** (`python/run_official_eval.py`,
   pinned commit + sha256 in `python/pin.json`), never from our own TS
   implementation. The TS mirror exists for breakdowns and as a sanity gate.
2. **Metric:** boundary P/R/F1 per document (sklearn `binary`,
   `zero_division=0`), **macro = mean over all documents** (per-document F1
   averaged — *not* the harmonic mean of macro-P and macro-R). Micro
   (pooled) is reported only as a secondary, non-Table-4-comparable figure.
3. **Known scorer bug:** `eval.py` prints `macro_recall` under `Precision`
   and `macro_precision` under `Recall` (F1 unaffected). Confirmed at pin
   commit; empirical probe via `--label-check`; draft bug report in
   `python/ORGANIZER-BUG-REPORT.md`. Until fixed upstream, read printed
   P/R one label to the left.
4. **Alignment:** char→token **owner map** (`lib/alignment.ts`) — every
   predicted boundary resolves to exactly one gold token (the CorpusMind
   0.107-incident lesson). Document-terminal boundary is **credited**
   (gold marks the final token 1; a complete segmentation implies it).
5. **Tuning discipline:** rule optimization uses the **train** split only;
   dev is scored once on frozen rules. The gated blind test split is
   never touched (dev-only claims, or request access from the organizers).
6. **Reproducibility:** every run freezes `results/run-<id>/` with a
   `manifest.json` (sha256 of every artifact), `meta.json` (git SHA,
   rule-file hashes, command) and `data-checksums.txt`.

## Usage

```bash
npm ci                                   # once

# 1. Fetch + pin data (dev × 4 variants + consolidated metadata for genre joins)
npx tsx bench/araseg/fetch-araseg.ts --splits dev
#    Phase 4 will need the train splits too:
#    npx tsx bench/araseg/fetch-araseg.ts --splits train,dev
#    NOTE: the shared-task repos ship a reduced train sample (174 docs);
#    the full train (~1.7k docs/variant) lives in the consolidated
#    MBZUAI/AraSEG repo — fetch with --consolidated-train when needed.

# 2. Offline harness tests (CI-safe)
npx tsx bench/araseg/test-harness.ts

# 3. Run the benchmark (network on first use; --local after fetching)
npx tsx bench/araseg/benchmark-araseg.ts --all --split dev

# 4. Official scorer (needs a venv with python/requirements.txt)
python3 -m venv bench/araseg/.cache/venv
bench/araseg/.cache/venv/bin/pip install -r bench/araseg/python/requirements.txt
python3 bench/araseg/python/run_official_eval.py --run <run-id> --split dev
python3 bench/araseg/python/run_official_eval.py --label-check --task PA --split dev
```

## Call-path audit (2027-01-01, v0.4.3 @ 9188d81)

**Finding:** the app has TWO splitters.

- `src/lib/segmentation/index.ts::segment()` — the benchmarked segmenter.
  Called by `TranslationWorkspace.tsx` and `SourceEditor.tsx` on import;
  its output drives per-segment editing, confirmation workflow, and the
  TM entries persisted from confirmed pairs. **This is the code the
  benchmark measures, and it is what users get on document import.**
- `src/lib/local-translation-engine.ts::splitSentences()` (lines 38–44) —
  a separate naive regex splitter
  (`(?<=[\.!?\u061F])\s+(?=[A-Z"'\u0621-\u064A\u0660-\u066D])`) used only
  for *query-time* "sentence-split" TM matching when the user's source
  input contains multiple sentences. It does NOT call `segment()`.

**Impact:** TM *entries* come from segmenter-based segments; TM *query
matching* splits queries differently. This is a documented inconsistency,
not a benchmark validity problem (the benchmark measures the import path).
**Follow-up (post-freeze):** route `splitSentences()` through `segment()`
so TM matching and segmentation share one rule set, then re-run the
downstream TM evaluation.

## Run registry

### run-20270101-v043-preopt — pre-optimization freeze (Phase 3)

Rules: v0.4.3 (`9188d81`) as-is, unmodified. Split: **dev**, all 4 variants,
222 documents each, alignment rate 100% (0 unfound / 0 mid-token /
0 unresolvable). Terminal boundary credited. **Headline = official scorer
macro F1; TS mirror matched to 2 decimals on every variant (sanity gate
passed).**

| Variant | Official macro P | Official macro R | **Official macro F1** | Micro F1 (ref. only) |
|---|---:|---:|---:|---:|
| PA | 92.06 | 63.06 | **68.12** | 71.92 |
| NP | 88.53 | 48.67 | **55.05** | 55.95 |
| NoPnx-PA | 100.00 | 33.65 | **45.20** | 56.24 |
| NoPnx-NP | 100.00 | 3.67 | **6.81** | 3.38 |

Positioning (PA dev macro F1, vs the paper's Table 4): RDAT 68.12 > Punkt
65.2, PySBD 63.1, spaCy 67.3, SaT 66.9 — best rule-based system in that
comparison; still below prompted GPT-4.1/GPT-5.5/Gemini (76–77) and
fine-tuned CAMeLBERT (95.6). **Calibration gate (Phase 2: punkt/pysbd/
spaCy reproduction) still pending — numbers are NOT manuscript-quotable
until it passes.**

Boundary-class ceiling inputs (Phase 4a), PA dev gold = 12,985 boundaries:
terminal 222 (100% caught) · paragraph 4,844 (100% caught) · punctuation
3,956 (72.5% caught — the quote-guard/over-suppression bug class) · word
3,963 (0% caught). Perfect-punctuation ceiling ≈ macro F1 0.79–0.80.

Notes recorded in the run dir:
- `official-*.json` — scorer output, with both printed (swapped) and
  corrected P/R. **The label swap was empirically confirmed** via the
  all-ones probe (`official-labelcheck-PA.json`: printed "Precision"
  100.00 = true recall; printed "Recall" 8.95 = true precision).
- Scorer runs use `python/sitecustomize.py` (PYTHONPATH) to force
  `dtype={"Prediction": str}` — pandas otherwise coerces the all-numeric
  Prediction column to int64 and silently overflow-wraps strings > 19
  digits (crashed eval.py on NoPnx-NP under pandas 2.3.3 AND 3.1.2).
  Official script byte-for-byte unmodified; second item in
  `python/ORGANIZER-BUG-REPORT.md`.
- `seg_errors-*.json` are kept local (gitignored — they quote gold token
  context from the CC-BY-SA dataset).

## History — why the old numbers (70.62) were retired

`scripts/benchmark-segmentation.ts` (v0.4.1–v0.4.3) reported PA dev
P=87.07 / R=59.40 / F1=70.62. That figure is **micro** (pooled across
documents — not comparable to the paper's macro Table 4), used an
approximate alignment, and skipped the document-terminal boundary (line
`if (isLast) continue`), costing one FN per document. Recalculation with
the terminal boundary credited: ≈ P 87.4 / R 61.1 / F1 71.9 (micro) — to
be confirmed by the official scorer, not asserted. The file remains for
history with a superseded banner; do not quote its numbers.
