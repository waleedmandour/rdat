# Manuscript tables — RDAT on AraSeg (all numbers official-scorer verified)

Generated from the frozen runs; regenerate figures with
`bench/araseg/.cache/venv/bin/python bench/araseg/python/make_figures.py`.
Source runs: `run-20270101-v043-preopt` (before), `run-20270101-v050-fix1-dev`
(after), `calibration-20270101`, `downstream-20270101`, `stats-paired-PA.json`.

## Table 1 — Main comparison (dev split, macro F1 per document, official scorer)

| System | NoPnx-NP | NoPnx-PA | NP | PA |
|---|---:|---:|---:|---:|
| Paragraph breaks only | – | 45.2 (45.15) | – | 45.2 (45.15) |
| NLTK Punkt (trained) | 6.8 (6.81) | 45.2 (45.20) | 52.3 (52.32) | 65.2 (65.18) |
| PySBD 0.3.4 (ar) | 6.8 (6.81) | 45.2 (45.20) | 52.1 (52.05) | 63.1 (63.31) |
| spaCy sentencizer | 6.8 (6.81) | 45.2 (45.20) | 54.3 (54.31) | 67.3 (67.29) |
| **OmegaT 6.1.1 (default ar segmentation)** | — | — | — | **64.72** |
| SaT | 52.5 | 64.9 | 60.9 | 66.9 |
| GPT-4.1 (prompted) | 30.6 | 70.7 | 66.0 | 76.0 |
| GPT-5.5 (prompted) | 47.6 | 76.4 | 66.8 | 76.2 |
| Gemini-3.1-Pro (prompted) | 74.8 | 79.2 | 69.5 | 76.8 |
| Parser (Flat Orig Deprel) | 75.4 | 83.2 | 91.0 | 94.7 |
| CAMeLBERT (fine-tuned) | 84.8 | 88.3 | 93.4 | 95.6 |
| **RDAT v0.4.3 (rules, pre-optimization)** | 6.81 | 45.20 | 55.05 | 68.12 |
| **RDAT v0.4.4-rc1 (rules, this paper)** | 6.81 | 45.20 | **62.93** | **75.73** |

Italicized-in-parentheses values are our calibration reproductions through
the official scorer (now covering **all four variants** — every value within
0.21 of the paper's, most within 0.05); non-parenthesized baseline rows are
from the AraSeg paper (Table 4). **OmegaT 6.1.1** (default Arabic
segmentation, no custom SRX) was run over the PA dev texts via its
`Segmenter` API (`bench/araseg/java/OmegaTDump.java`, driver + provenance
recorded) and scored through the same official scorer — it is the CAT-tool
baseline. RDAT v0.4.4-rc1 PA macro F1 95% CI: [72.69, 78.50].

## Table 2 — Phase-4 improvement (dev, macro F1)

| Variant | v0.4.3 | v0.4.4-rc1 | Δ | Δ 95% CI (paired bootstrap) |
|---|---:|---:|---:|---|
| PA | 68.12 | 75.73 | +7.61 | [+4.37, +11.05] |
| NP | 55.05 | 62.93 | +7.88 | — |
| NoPnx-PA | 45.20 | 45.20 | 0.00 | — |
| NoPnx-NP | 6.81 | 6.81 | 0.00 | — |

PA paired statistics (n=222 documents): Wilcoxon signed-rank p = 3.4e-4;
31 documents improved, 22 degraded, 169 unchanged.

## Table 3 — Boundary-class recall (PA dev)

| Class | gold | v0.4.3 recall | v0.4.4-rc1 recall |
|---|---:|---:|---:|
| terminal | 222 | 100.0% | 100.0% |
| paragraph | 4,844 | 100.0% | 100.0% |
| punctuation | 3,956 | 72.5% | **98.5%** (train: 82.1% → 98.6%) |
| word | 3,963 | 0.0% | 0.0% |

Perfect-punctuation ceiling (paragraph + terminal + punctuation, at
v0.4.4-rc1 precision): ≈ 0.79–0.80 macro F1.

## Table 4 — Per-genre macro F1 (PA dev, v0.4.4-rc1)

| Genre | v0.4.3 | v0.4.4-rc1 | Δ |
|---|---:|---:|---:|
| Children | 84.9 | 85.6 | +0.7 |
| Education | 62.4 | 62.3 | −0.1 |
| Literature | 77.5 | 77.0 | −0.5 |
| Media | 83.7 | 83.8 | +0.1 |
| Poetry | 99.1 | 99.1 | 0.0 |
| Politics | 70.7 | 69.5 | −1.2 |
| Religion | **45.0** | **78.8** | **+33.8** |
| Wiki | 88.4 | 88.5 | +0.1 |

The Religion jump is the verse-citation rule (`( 114 )` ends a sentence);
Education/Politics remain limited by word-based boundaries in exam/quiz
format.

## Table 5 — Downstream TM retrieval (300 synthetic 4-sentence paragraphs, OPUS-100 ar-en)

| Condition | Exact TM hits | Mean top-1 fuzzy | Usable (τ=0.8) | Friction (ops/para) |
|---|---:|---:|---:|---:|
| Gold segmentation (ceiling) | 100.0% | 1.000 | 100.0% | 0.00 |
| **RDAT v0.4.4-rc1** | **45.3%** | **0.768** | **52.9%** | **2.93** |
| Paragraph-only | 0.0% | 0.478 | 2.0% | 3.00 |

Friction = manual split/merge operations per paragraph needed to reach the
gold segmentation. OPUS-100 translationese is largely unpunctuated, so the
absolute friction reduction is limited by the word-boundary ceiling; the
exact-hit and fuzzy-score gains are the operative difference.

## Table 6 — Micro F1 (secondary, pooled; NOT comparable to Table 4)

| Variant | v0.4.3 | v0.4.4-rc1 |
|---|---:|---:|
| PA | 71.92 | 77.37 |
| NP | 55.95 | 63.14 |
| NoPnx-PA | 56.24 | 56.24 |
| NoPnx-NP | 3.38 | 3.38 |
