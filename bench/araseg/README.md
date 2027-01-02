# bench/araseg — RDAT Arabic sentence segmentation vs the AraSeg benchmark

Protocol-compliant evaluation harness for RDAT's embedded Arabic sentence
segmenter (`src/lib/segmentation/`) against **AraSeg** — the benchmark corpus
of the Arabic Sentence Segmentation Shared Task 2026 (ArabicNLP @ EMNLP 2026).

The software evaluated here (RDAT v0.4.4-rc1) is archived on Zenodo:
**DOI [10.5281/zenodo.21256765](https://doi.org/10.5281/zenodo.21256765)** ·
source: https://github.com/waleedmandour/rdat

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

### Calibration gate (Phase 2) — PASSED 2027-01-01, extended to all four variants

`results/calibration-20270101/` — the baselines reproduce the paper's
Table 4 through the **official scorer** on **every variant**:

| Baseline | NoPnx-NP | NoPnx-PA | NP | PA |
|---|---:|---:|---:|---:|
| NLTK Punkt (trained per variant) | 6.81 / Δ+0.01 | 45.20 / Δ+0.00 | 52.32 / Δ+0.02 | 65.18 / Δ−0.02 |
| PySBD 0.3.4 (ar) | 6.81 / Δ+0.01 | 45.20 / Δ+0.00 | 52.05 / Δ−0.05 | 63.31 / Δ+0.21 |
| spaCy blank-ar sentencizer | 6.81 / Δ+0.01 | 45.20 / Δ+0.00 | 54.31 / Δ+0.01 | 67.29 / Δ−0.01 |
| Paragraph-only | 6.81 (n/a) | 45.20 / Δ+0.00 | 6.80 (n/a) | 45.15 / Δ−0.05 |

(Format: official macro F1 / delta vs paper Table 4; gate tolerance 0.5 —
all PASS. NoPnx-NP paragraph-only has no paper row; it equals the other
tools' floor as expected.)

Tool configurations ported from CorpusMind's verified calibration
(per-paragraph runs with forced paragraph-end boundaries for
punkt/sentencizer; `pysbd.Segmenter(language="ar", clean=False)` on full
text; Punkt trained on the train split's detokenized text — the shared-task
repos ship a 174-doc train sample, disclosed). **RDAT numbers are
manuscript-quotable.**

## Reproducibility verification (2027-01-01)

Clean-room re-run of the entire pipeline on the **released v0.4.4-rc1 tag**
(`/tmp/repro` clone; fresh `npm ci`; fresh harness tests 33/33; **freshly
fetched data — all four dev snapshots byte-identical to the frozen run's
checksums**; deterministic TS benchmark): macro F1 **PA 75.73 / NP 62.93 /
NoPnx-PA 45.20 / NoPnx-NP 6.81 — identical to the frozen run**, and the
official scorer confirmed it (`results/repro-20270101/official-*.json`;
PA 75.73). The release also contains **byte-identical segmentation code**
to the frozen runs (git diff empty; rule-file hashes in `meta.json` match:
`c9fac1ca…` / `8d2a7652…`).

## OmegaT baseline (2027-01-01)

**OmegaT 6.1.1** — the leading open-source CAT tool — run over the PA dev
texts via its own `Segmenter` API with the **default** segmentation
configuration (SRX defaults, language `ar`, no custom rules; per-paragraph
segmentation with forced paragraph-end boundaries, matching the tool's
project model). Driver: `java/OmegaTDump.java`; mapping + scoring:
`python/omegat_baseline.py`; provenance in
`results/omegat-baseline-20270101/`:

| Condition | Official macro P | R | **F1** |
|---|---:|---:|---:|
| OmegaT 6.1.1 (default ar) | 85.01 | 62.42 | **64.72** |
| RDAT v0.4.4-rc1 | 91.63 | 71.12 | **75.73** |

RDAT outperforms the CAT-tool baseline by **+11.0 macro F1** on the
benchmark's primary (PA) setting — a point claim for that condition only:
OmegaT was evaluated on PA alone, with its default segmentation, and **no
significance test against RDAT was run**.

### run-20270101-v043-preopt — pre-optimization freeze (Phase 3)

Rules: v0.4.3 (`9188d81`) as-is, unmodified. Split: **dev**, all 4 variants,
222 documents each, alignment rate 100%. Terminal boundary credited.
Official-scorer verified (TS mirror matches to 2 decimals on every variant).

| Variant | Official macro P | Official macro R | **Official macro F1** | Micro F1 (ref. only) |
|---|---:|---:|---:|---:|
| PA | 92.06 | 63.06 | **68.12** | 71.92 |
| NP | 88.53 | 48.67 | **55.05** | 55.95 |
| NoPnx-PA | 100.00 | 33.65 | **45.20** | 56.24 |
| NoPnx-NP | 100.00 | 3.67 | **6.81** | 3.38 |

Boundary-class ceiling inputs (Phase 4a), PA dev gold = 12,985 boundaries:
terminal 222 (100% caught) · paragraph 4,844 (100% caught) · punctuation
3,956 (72.5% caught — the quote-guard/over-suppression bug class) · word
3,963 (0% caught). Perfect-punctuation ceiling ≈ macro F1 0.79–0.80.

### run-20270101-v050-fix1 — Phase 4 iteration 1 (rules v0.4.4-rc1 — internally codenamed v050-fix1 during development)

Error budget on the **full train split** (1,703 docs, consolidated repo) →
three rule fixes, regression-tested (`scripts/test-segmentation.ts`, 6 new
cases), then a **single frozen dev scoring run**:

1. **Attribution-verb quote-guard restored** — the rule suppressed every
   break before قال/سأل/… without checking the closing-quote guard its
   comment promised (the reviewer's repro: "انتهى الاجتماع أمس. قال
   الوزير…" stayed one segment).
2. **Abbreviation + year-suffix suppression restricted to "."** — "م" (in
   the abbreviation table) and the year suffix previously ate every
   terminator, so "عام 778 م؟" (a question) never broke.
3. **Quranic verse citation rule** — "( 114 )" ends a sentence (89.2% of
   occurrences on full train are gold boundaries; disclosed corpus-level
   tradeoff). Suppressed inside protected spans.

Train impact: macro F1 69.08 → 74.67 (+5.59); punctuation-class recall
82.1% → 98.6%; precision held (93.90 → 93.41).

**Dev "after" row (official scorer; TS parity exact):**

| Variant | Before (v0.4.3) | **After (v0.4.4-rc1)** | Δ macro F1 |
|---|---:|---:|---:|
| PA | 68.12 | **75.73** (P 91.63 / R 71.12) | +7.61 |
| NP | 55.05 | **62.93** | +7.88 |
| NoPnx-PA | 45.20 | 45.20 | — (no punctuation in input) |
| NoPnx-NP | 6.81 | 6.81 | — |

Positioning (PA dev macro F1): RDAT 75.73 > all rule baselines (Punkt 65.2,
spaCy 67.3, SaT 66.9, PySBD 63.1) by ~8.4 points; within ~0.3 of prompted
GPT-4.1 (76.0) and below GPT-5.5 (76.2) / Gemini-3.1-Pro (76.8);
fine-tuned CAMeLBERT remains the encoder ceiling (95.6). The remaining gap
is the word-based boundary class (rules: 0% recall) — future work.

### downstream-20270101 — Phase 5, TM retrieval sensitivity (extrinsic)

Protocol: 300 synthetic 4-sentence paragraphs from OPUS-100 ar-en pairs
(UNPC-derived; fetched + pinned locally, never redistributed; construction
disclosed), fixed self-TM keyed by normalized gold Arabic segments,
token-Jaccard matching on the app's matching-only normalizer, τ=0.8.
Gold condition = pipeline ceiling (100% exact, friction 0 — validates the
harness).

| Condition | Exact TM hits | Mean top-1 | Usable (τ=0.8) | Friction (ops/para) |
|---|---:|---:|---:|---:|
| Gold (ceiling) | 100.0% | 1.000 | 100.0% | 0.00 |
| **RDAT v0.4.4-rc1** | **45.3%** | **0.768** | **52.9%** | **2.93** |
| Paragraph-only | 0.0% | 0.478 | 2.0% | 3.00 |

Friction is capped by OPUS-100's unpunctuated translationese (the
word-boundary ceiling again); the exact-hit and fuzzy gains are the
operative downstream difference. Run: `results/downstream-20270101/`.

### Paired statistics (before/after, PA dev)

Paired bootstrap over documents (n=222, 1,000 reps): Δ macro F1 = **+7.61**,
95% CI **[+4.37, +11.05]**; Wilcoxon signed-rank **p = 3.4e-4**; 31 docs
improved, 22 degraded, 169 unchanged. `results/stats-paired-PA.json`.

## Manuscript assets (Phase 6)

- `manuscript/TABLES.md` — Tables 1–6 for the paper (all frozen, scorer-verified)
- `manuscript/SOFTWAREX-DRAFT.md` — full Original Software Publication draft (≤3,000 words, metadata block included)
- `manuscript/RELEASE-CHECKLIST.md` — merge/tag, Zenodo DOI, organizer bug report, submission steps
- `manuscript/figures/` — fig-variants-before-after, fig-boundary-classes, fig-genre-heatmap, fig-downstream (regenerate via `python/make_figures.py`)

## Notes recorded in the run dirs:
- `official-*.json` — scorer output, with both printed (swapped) and
  corrected P/R. **The label swap was empirically confirmed** via the
  all-ones probe (`official-labelcheck-PA.json` in the preopt run: printed
  "Precision" 100.00 = true recall; printed "Recall" 8.95 = true precision).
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
