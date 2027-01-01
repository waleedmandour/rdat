# RDAT: a privacy-first, cross-platform English↔Arabic computer-assisted translation environment with a benchmark-validated Arabic sentence segmenter — DRAFT v2 (2027-01-01, faithful to frozen artifacts)

> **Draft notes (author actions before submission):** fill author names/ORCID/contact;
> mint the Zenodo DOI and place it in the Specification table; verify the current
> SoftwareX author guide manually (word limit 3,000 per the official copy we
> retrieved; bot-walled for automated fetch); final venue decision point (SoftwareX
> vs *Language Resources and Evaluation* / *Natural Language Engineering*).
> Every number below is frozen and official-scorer-verified; provenance in
> `bench/araseg/results/` (`RESULTS-INDEX.md` lists all artifacts and manifests).

---

## Specification table

| Field | Value |
|---|---|
| Subject area | Computer-assisted translation; Arabic natural language processing |
| More specific subject area | Sentence segmentation; translation-memory tooling |
| Resource name | RDAT (Translation Copilot) |
| Resource home page | https://github.com/waleedmandour/rdat |
| Resource URL | https://github.com/waleedmandour/rdat/releases/tag/v0.4.4-rc1 |
| Archive | [Zenodo DOI — mint on first tagged release] |
| Resource type | Cross-platform desktop application (Tauri 2) + PWA; benchmark harness |
| Language availability | English, Arabic (UI); English↔Arabic text processing |
| License | MIT |
| Current code version | v0.4.4-rc1 (pre-release). The evaluated segmentation code is byte-identical to this release (segmentation `git diff` empty; rule-file SHA-256 `c9fac1ca…`, `8d2a7652…` recorded in every run manifest) |
| Permanent link to code/repository | https://github.com/waleedmandour/rdat |
| Code versioning system | git, SemVer tags |
| Programming language | TypeScript (React 19, Vite 6), Rust (Tauri 2 shell) |
| Operating system | Windows 10+, macOS 12+ (Apple Silicon; Intel build in CI queue), Linux (deb/rpm/AppImage); PWA in modern browsers |
| Dependencies | React 19, Vite 6, Tauri 2, mammoth (DOCX import), WebLLM 0.2.84 (optional), zustand; Node ≥ 22 for development |
| Developer/repository owner | [Author name, ORCID] |
| Contact email | [email] |

## Highlights

- Local-first, offline CAT environment for English↔Arabic; no cloud, no telemetry
- Deterministic, dependency-free Arabic sentence segmenter; lossless and idempotent
- Validated on AraSeg under the shared task's official scorer and protocol
- 75.73 macro F1 (dev) — best rule-based system, +11.0 over OmegaT's segmenter
- Train-split error-budget methodology; results reproducible from frozen artifacts

## Abstract

Sentence segmentation is the first processing step of every computer-assisted translation (CAT) pipeline and the unit on which translation memories (TM) are built, yet Arabic lacks the casing and punctuation regularities that make it reliable for English: 39% of gold sentence boundaries in the AraSeg benchmark carry no punctuation at all. We present RDAT, a privacy-first, offline-capable English↔Arabic CAT environment that embeds a deterministic, dependency-free Arabic sentence segmenter (SRX-style ordered rules; protected spans for guillemets and Quranic brackets; guarded attribution-verb, abbreviation, and year-suffix suppression; a Quranic verse-citation rule; paragraph faithfulness; lossless round-trip). We validate the segmenter on AraSeg — the first comprehensive, manually annotated Arabic sentence-segmentation benchmark — under the shared task's official protocol, with headline numbers produced exclusively by the official scorer. A calibration gate reproduces published baselines on all four benchmark variants (max |Δ| = 0.21 macro F1). The segmenter reaches 75.73 macro F1 on the punctuated dev setting — the best rule-based result in the published comparison, 11.0 points above OmegaT 6.1.1's default Arabic segmentation, and within 0.3 F1 of prompted GPT-4.1 — while running offline in milliseconds with no model download. A train-split error-budget methodology (owner-map alignment, boundary-class breakdowns, regression-tested fixes; dev scored once, frozen) improved F1 by +7.61 (Wilcoxon p = 3.4×10⁻⁴). Downstream, RDAT segmentation yields 45.3% exact TM hits versus 0% for paragraph-only segmentation. Results ship as frozen, checksum-manifested artifacts.

**Keywords:** Arabic; sentence segmentation; computer-assisted translation; translation memory; SRX; benchmark evaluation

---

## 1. Motivation and significance

Every CAT pipeline segments the source document before anything else: the resulting segments are the units of TM storage, editor confirmation, match retrieval, and predictive suggestions. For English the step is nearly solved. For Modern Standard Arabic it is not: punctuation is sparse and inconsistently used, the Arabic comma (،) may mark a boundary or not, clause chaining with و/ف/ثم substitutes for sentence-final punctuation, and religious, literary, and historical registers drop punctuation almost entirely. In the AraSeg benchmark — 2,187 documents and 121,623 sentences across eight genres [1] — 39% of gold boundaries have no punctuation, and generic rule systems score 6.8 macro F1 when punctuation is removed.

Existing CAT support for Arabic segmentation is thin. The leading open-source CAT tool, OmegaT, ships default SRX rules whose Arabic behavior we measure here for the first time (64.72 macro F1 on the punctuated dev setting, Section 3.2). Commercial tools are closed. RDAT was built to close this gap inside a complete translation environment, under constraints that professional and privacy-sensitive users actually face: fully local operation (no cloud, no telemetry), instant start with no model downloads, deterministic and lossless segmentation (source text is never altered), and transparent, extendable rules.

## 2. Software description

### 2.1 Architecture

RDAT is a React 19 single-page application packaged three ways from one codebase: a Tauri 2 desktop shell (Rust) for Windows/macOS/Linux, a browser PWA, and a server-backed deployment. All translation work persists locally (IndexedDB). LLM assistance is optional and pluggable (Ollama locally, WebLLM in-browser via WebGPU, or a hosted fallback) and is never required: import → segment → translate → confirm → store works fully offline. Segment-level confirmation feeds a local translation memory; predictive ghost text is gated by match quality before display.

### 2.2 The embedded Arabic segmenter

The segmenter (`src/lib/segmentation/`, dependency-free TypeScript, ~1,900 lines) runs per document import in milliseconds. Design points:

- **Ordered SRX-style rule table** with Arabic-specific handling: strong terminators (. ! ? ؟ …), weak punctuation that never breaks (، ؛ :), an abbreviation table, year-suffix (هـ/م) handling, Arabic-Indic and Persian numerals, decimal/thousand separators.
- **Protected balanced spans** (« », “ ”, ( ), [ ], ﴿ ﴾) inside which terminators never break, with a defensive cap so an unbalanced quote cannot swallow a document.
- **Suppression rules with documented guards**: attribution-verb suppression only after closing quotes; abbreviation and year-suffix suppression only for the ambiguous period (a question mark after "778 م" ends the sentence).
- **A Quranic verse-citation rule**: "( 114 )" ends a sentence (89.2% of such citations on the full train split are gold boundaries; disclosed corpus-level trade-off), suppressed inside protected spans.
- **Losslessness and idempotence**: `original === roundtrip(segments)`; re-segmentation is stable; segments carry UTF-16 offsets into the original text.
- **Soft-split suggestions** for long sentences (ranked, never auto-applied) and **manual split/join overrides** that re-apply deterministically.

A call-path audit verified that the import path — the code the benchmark measures — is the segmenter users actually run; the TM query-time matcher currently uses a simpler splitter and is scheduled for unification (Section 4).

### 2.3 Workflow

Import (.txt/.docx) → paragraph-faithful segmentation → per-segment translation with TM lookup (exact/partial/n-gram/sentence-split), optional gated ghost text → per-segment confirmation → confirmed pairs persist and feed the TM.

## 3. Evaluation

### 3.1 Benchmark and protocol

We evaluate on AraSeg [1], the first comprehensive, manually annotated Arabic sentence-segmentation benchmark (eight genres; four variants: PA — punctuation and paragraphs given; NP — punctuation without paragraph breaks; NoPnx-PA; NoPnx-NP). The **gated blind test split is never used**; all results are dev split (222 documents per variant; 12,985 gold boundaries in PA). We adopt the shared task's official protocol exactly: boundary precision/recall/F1 per document (sklearn binary, zero-division = 0), macro-averaged over documents; the official scorer (`eval.py`, pinned commit and SHA-256) is the sole source of headline numbers. Data is fetched at evaluation time and checksum-pinned, never redistributed (CC-BY-SA-4.0 with BAREC-derived portions).

**Calibration gate.** No system number is quoted until published baselines are reproduced through the same scorer. Our harness reproduces the paper's Table 4 on **all four variants**, every value within 0.21 (most within 0.05) of the published value: PA — Punkt 65.18 (Δ−0.02), PySBD 63.31 (Δ+0.21), spaCy 67.29 (Δ−0.01), paragraph-only 45.15 (Δ−0.05); NP — 52.32/52.05/54.31; NoPnx-PA — all 45.20; NoPnx-NP — all 6.81.

**Two scorer defects found and disclosed** [draft issue to organizers]: `eval.py` prints macro recall under the "Precision" label and macro precision under "Recall" (F1 unaffected; confirmed in code and by an all-ones probe), and its CSV loader omits `dtype=str`, letting pandas silently overflow-wrap long binary prediction strings under pandas ≥ 2.3. We run the official script byte-for-byte unmodified behind a two-line environment shim that forces the recommended `dtype`.

### 3.2 Results

**Table 1 — PA dev, macro F1 per document (official scorer).** Reproduced baselines in parentheses; other rows from the AraSeg paper.

| System | PA dev macro F1 |
|---|---:|
| Paragraph breaks only | 45.2 (45.15) |
| NLTK Punkt (trained per condition) | 65.2 (65.18) |
| PySBD 0.3.4 (ar) | 63.1 (63.31) |
| spaCy sentencizer | 67.3 (67.29) |
| **OmegaT 6.1.1 (default ar segmentation)** | **64.72** |
| SaT | 66.9 |
| GPT-4.1 (prompted) | 76.0 |
| GPT-5.5 (prompted) | 76.2 |
| Gemini-3.1-Pro (prompted) | 76.8 |
| Dependency-parser model | 94.7 |
| Fine-tuned CAMeLBERT | 95.6 |
| **RDAT (rules, this paper)** | **75.73** |

RDAT reaches **75.73 macro F1** (95% CI [72.69, 78.50]; micro 77.37; P 91.63, R 71.12) — the best rule-based result in the comparison, 11.0 points above OmegaT's default Arabic segmentation (the CAT-tool baseline), and within 0.3 F1 of prompted GPT-4.1 while running offline, deterministically, in milliseconds, with no model download. Fine-tuned CAMeLBERT (95.6) remains the encoder ceiling. Across variants, RDAT scores 62.93 (NP), 45.20 (NoPnx-PA — exactly the paragraph-breaks baseline, as its paragraph-faithful design predicts), and 6.81 (NoPnx-NP — the rule floor shared by all generic rule systems).

### 3.3 Error-budget methodology and improvement

The harness dumps every false negative/positive with token context and a boundary-class label (terminal / paragraph / punctuation / word-based), enabling an error budget. Rules were tuned **exclusively on the full train split** (1,703 documents; the dev split was scored once, frozen). Three targeted, regression-tested fixes emerged: (1) restoring the closing-quote guard on the attribution-verb rule, which previously suppressed *every* break before قال/سأل/…; (2) restricting abbreviation and year-suffix suppression to the ambiguous period ("عام 778 م؟" is a question); (3) the verse-citation rule of §2.2. Train macro F1 improved 69.08 → 74.67 with precision held (93.90 → 93.41). On dev, the improvement is **+7.61 macro F1** (95% paired-bootstrap CI [+4.37, +11.05]; Wilcoxon signed-rank p = 3.4×10⁻⁴; n = 222 documents; 31 improved, 22 degraded, 169 unchanged).

**Table 2 — PA dev recall by gold-boundary class.**

| Class | Gold count | Before | After |
|---|---:|---:|---:|
| Terminal | 222 | 100.0% | 100.0% |
| Paragraph | 4,844 | 100.0% | 100.0% |
| Punctuation-based | 3,956 | 72.5% | **98.5%** |
| Word-based | 3,963 | 0.0% | 0.0% |

The word-based class (39% of AraSeg gold boundaries; no punctuation) is the known ceiling of deterministic rules and the domain of trained models. Per-genre, the verse-citation rule lifts Religion from 45.0 to 78.8 macro F1; Poetry reaches 99.1 (verse markers act as paragraph boundaries); Education (62.3) remains hardest for rules because exam-style option lists create word-based boundaries.

### 3.4 Downstream effect on TM retrieval

To quantify why segmentation accuracy matters inside the tool, we construct 300 four-sentence paragraphs from OPUS-100 ar-en pairs (gold segmentation known exactly; construction disclosed), fix a TM keyed by gold Arabic segments, and measure retrieval under three segmentation conditions. RDAT segmentation yields **45.3% exact TM hits** (paragraph-only: 0%), mean top-1 fuzzy score 0.768 (vs 0.478), usable-suggestion rate 52.9% at τ = 0.8 (vs 2.0%), and reduces manual split/merge friction (2.93 vs 3.00 operations per paragraph — the absolute reduction is capped by OPUS-100's largely unpunctuated translationese, consistent with the word-boundary ceiling). The gold condition (100% exact, zero friction) validates the harness.

### 3.5 Reproducibility and results availability

All results ship as frozen artifacts with SHA-256 manifests (`bench/araseg/results/`; `RESULTS-INDEX.md` for reviewers): per-run metric JSONs, official-scorer outputs, prediction CSVs in the scorer's format, and per-run metadata (git SHA, rule-file hashes, commands; large error dumps stay local to avoid redistributing corpus text). A clean-room reproduction on the released v0.4.4-rc1 tag — fresh clone, freshly fetched data (byte-identical to the frozen snapshots' checksums), fresh dependency install — reproduced macro F1 **identically on all four variants**, confirmed by the official scorer. The harness includes 33 offline unit tests (owner-map alignment fixtures covering diacritics, bidi marks, astral characters, and paragraph-marker tokens) plus the suite's 95 segmentation regression cases; both run in CI.

## 4. Limitations

The word-based boundary class (0% recall for rules) is the fundamental gap to encoders; we publish it rather than tune against dev. The blind test split is gated and unused; dev-only results are stated as such (a final comparable test run is planned via the organizers). The TM-retrieval protocol is synthetic (constructed paragraphs); it measures retrieval sensitivity to segmentation, not corpus coherence. The TM query-time splitter is not yet unified with the benchmarked segmenter. Prompted LLM and fine-tuned encoder baselines require infrastructure RDAT deliberately forgoes; the comparison concerns accuracy under deployment constraints, not raw capability.

## 5. Conclusions and future work

RDAT demonstrates that a carefully engineered deterministic segmenter — validated under a shared-task protocol with a calibration gate, train-split error budgeting, and frozen reproducible artifacts — is competitive with prompted LLMs on punctuated Arabic while satisfying privacy-first, offline, instant-start constraints that model-based approaches cannot. Future work: unifying the TM query splitter with the segmenter; an optional high-accuracy mode backed by the MIT-licensed AraSeg CAMeLBERT checkpoints (0.9565 macro F1 on dev, reported by their authors); conservative word-boundary heuristics; a user study of the confirmation workflow; and a final comparable run on the gated test split.

## References

1. M. Elkholy, K. Elmadani, N. Habash, B. Alhafni. Arabic Sentence Segmentation Across Genres and Punctuation Conditions. Findings of EMNLP 2026. arXiv:2606.08025.
2. AraSeg Shared Task 2026 (scorer, MIT): github.com/mbzuai-nlp/araseg-shared-task-2026. Data: HF MBZUAI/AraSeg-2026-Shared-Task-* (CC-BY-SA-4.0).
3. T. Kiss, J. Strunk. Unsupervised multilingual sentence boundary detection. Computational Linguistics 32(4), 2006 (Punkt).
4. pysbd — S. Saini et al. github.com/nipunsadvilkar/pysbd (0.3.4).
5. spaCy. explosion.ai/spacy.
6. OmegaT — The Free Translation Memory Tool, v6.1.1. omegat.org (GPL; default segmentation rules).
7. B. Zhang et al. Improving Massively Multilingual NMT and Zero-Shot Translation. ACL 2020 (OPUS-100).
8. SRX — Segmentation Rules eXchange, LISA standard.
9. A. Abdelali et al. CAMeLBERT: A Suite of BERT Models for Arabic. LREC 2021.
10. Tauri. tauri.app (v2).
