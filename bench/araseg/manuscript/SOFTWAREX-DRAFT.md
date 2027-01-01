# RDAT: a privacy-first English↔Arabic translation copilot with a locally validated Arabic sentence segmenter — DRAFT v1 (2027-01-01)

> **Draft notes.** Target: SoftwareX Original Software Publication (≤3,000 words).
> All numbers in this draft are frozen, official-scorer-verified values from
> `bench/araseg/results/` (see `TABLES.md`). Word-count target: ≤3,000 —
> tighten during editing. Bracketed placeholders [in brackets] need author
> input before submission.

---

## Title
RDAT: A privacy-first, cross-platform English↔Arabic computer-assisted translation environment with a benchmark-validated Arabic sentence segmenter

## Highlights
- RDAT is a local-first, offline-capable computer-assisted translation (CAT) environment for English↔Arabic
- A deterministic, dependency-free Arabic sentence segmenter is embedded and losslessly paragraph-faithful
- The segmenter is validated on AraSeg, the first comprehensive Arabic sentence-segmentation benchmark
- It scores 75.73 macro F1 (dev, official scorer) — best rule-based system in the published comparison
- An error-budget methodology on the train split improved F1 by +7.6 without a single model download

## Abstract
Arabic lacks the casing and punctuation regularities that make sentence segmentation reliable for English, yet CAT tools depend on segmentation for translation-memory (TM) alignment, editor workflows, and predictive suggestions. We present RDAT, a cross-platform, privacy-first English↔Arabic CAT environment that runs entirely on the user's machine — no cloud, no telemetry — and embeds a deterministic, dependency-free Arabic sentence segmenter built as an SRX-style ordered rule table with Arabic-specific extensions (protected spans for «» and Quranic ﴿﴾ quotes, attribution-verb and abbreviation handling, soft-split suggestions). We validate the segmenter on AraSeg, the first comprehensive, manually annotated Arabic sentence-segmentation benchmark, under the shared task's official protocol and scorer, with a calibration gate reproducing published baselines (|Δ| ≤ 0.21 macro F1). RDAT's segmenter reaches 75.73 macro F1 on the punctuated dev setting — the best rule-based system in the published comparison, within 0.3 F1 of prompted GPT-4.1 while requiring no model download, network access, or GPU, and running in milliseconds on import. A train-split error-budget methodology (alignment via per-character owner maps, boundary-class breakdowns, regression-tested rule fixes) improved F1 by +7.6 (Wilcoxon p = 3.4e-4) across three targeted fixes. We further quantify the downstream effect of segmentation on TM retrieval: RDAT segmentation yields 45.3% exact TM hits versus 0% for paragraph-only segmentation. The remaining gap to fine-tuned encoders (95.6) is confined to unpunctuated "word-based" boundaries. RDAT is open source (MIT).

**Keywords:** Arabic NLP; Sentence segmentation; Computer-assisted translation; Translation memory; Rule-based segmentation; Benchmark evaluation

---

## Mandatory metadata block (SoftwareX "Specification table")

| Field | Value |
|---|---|
| Subject area | Computer-assisted translation, Arabic natural language processing |
| More specific subject area | Sentence segmentation; translation-memory tooling |
| Resource name | RDAT (Translation Copilot) |
| Resource home page | https://github.com/waleedmandour/rdat |
| Resource URL | https://github.com/waleedmandour/rdat (release v0.5.0) |
| Archive | [Zenodo DOI — create on first release] |
| Resource type | Desktop application (Tauri 2) + benchmark harness |
| Language availability | English, Arabic (UI); Arabic/English text processing |
| License | MIT |
| Current code version | v0.5.0 |
| Permanent link to code/repository | https://github.com/waleedmandour/rdat/tree/v0.5.0 |
| Code versioning system | git (SemVer tags) |
| Programming language | TypeScript (React 19, Vite), Rust (Tauri 2 shell) |
| Software code languages, tools, services | TypeScript, Rust, HTML/CSS; Node ≥ 22 for development |
| Operating system | Windows 10+, macOS 12+, Linux (AppImage/deb/rpm); PWA in modern browsers |
| Dependencies | React 19, Vite 6, Tauri 2, mammoth (DOCX import), WebLLM 0.2.84 (optional local LLM), zustand |
| Developer/repository owner | [Author name + ORCID] |
| Contact email | [email] |

---

## 1. Motivation and significance

Sentence segmentation is the first lossy step of every CAT pipeline: translation segments become the units of translation-memory (TM) storage, editor confirmation, and predictive ghost text. For English, capitalization and consistent full stops make this step nearly solved. For Modern Standard Arabic, neither cue is reliable: 39% of AraSeg gold sentence boundaries carry no punctuation at all, the Arabic comma (،) may or may not mark a boundary, and historical, religious, and literary text often drops punctuation entirely [AraSeg paper]. Existing Arabic segmentation support in CAT tools is either absent or borrowed from generic rule systems that collapse in exactly these conditions (Punkt/PySBD/spaCy score 6.8 macro F1 when punctuation is removed from AraSeg).

RDAT (Repository of Digital Arabic Translation [confirm expansion]) is a privacy-first, offline-capable CAT environment built for the English↔Arabic pair. It embeds a custom Arabic sentence segmenter designed for the constraints of professional translation: deterministic output, lossless round-trip (segmentation never alters the source text), paragraph faithfulness, and no model downloads — instant start, zero network, zero telemetry. This paper describes the software and validates its embedded segmenter on the first comprehensive Arabic segmentation benchmark, under the shared task's own protocol.

## 2. Software description

### 2.1 Architecture

RDAT is a React 19 single-page application packaged three ways from one codebase: a Tauri 2 desktop shell (Rust) for Windows/macOS/Linux, a PWA, and a server-backed deployment. Translation work is stored locally (IndexedDB). LLM assistance (Ollama locally, WebLLM in-browser via WebGPU, or a Gemini fallback) is optional and never required: the core import→segment→translate→confirm→store workflow works fully offline.

### 2.2 The embedded Arabic segmenter

The segmenter (`src/lib/segmentation/`, ~1,900 lines of dependency-free TypeScript) runs per import in milliseconds. Its design points:

- **Ordered SRX-style rule table** with Arabic-aware handling: strong terminators (. ! ? ؟ …), weak punctuation that never breaks (، ؛ :), Arabic abbreviation table, year-suffix (هـ/م) handling, Arabic-Indic and Persian numerals.
- **Protected balanced spans** (« », “ ”, ( ), [ ], ﴿ ﴾) inside which terminators never break — with a defensive cap so an unbalanced quote cannot swallow a document.
- **Losslessness and idempotence**: `original === roundtrip(segments)`; re-segmentation is stable. Segments carry UTF-16 offsets into the original text.
- **Soft-split suggestions**: long Arabic sentences receive ranked candidate split points (never auto-applied) surfaced as editor affordances.
- **Manual overrides**: translator splits/joins are recorded and deterministically re-applied.

Two consistency notes from our audit: (i) the import path uses this segmenter exclusively; (ii) the TM query-time splitter (`local-translation-engine.ts`) is currently a simpler regex — flagged for unification in a future release.

### 2.3 Workflow

Import (.txt/.docx) → paragraph-faithful segmentation → per-segment translation with TM lookup (exact/partial/n-gram/sentence-split), optional LLM ghost text with a gating layer, per-segment confirmation → confirmed pairs persist and feed the TM.

## 3. Evaluation

### 3.1 Benchmark and protocol

We evaluate on AraSeg — the first comprehensive, manually annotated Arabic sentence-segmentation benchmark (2,187 documents, 121,623 sentences, eight genres) — introduced with a shared task at ArabicNLP 2026 [AraSeg]. We adopt its official protocol without modification: boundary precision/recall/F1 per document, macro-averaged; the official scorer (`eval.py`, pinned commit) is the sole source of headline numbers. The gated test split is never touched; all results are dev-split. Data is fetched at evaluation time and checksum-pinned, never redistributed (CC-BY-SA-4.0, with BAREC-derived portions).

**Reproducibility discipline.** We port three lessons from an internal replication: (i) char→token alignment via a per-character owner map (whitespace re-counting famously produced a bogus 0.107 micro-F1 in our prior engine); (ii) a calibration gate — no system number is quoted until published baselines are reproduced through the same scorer; (iii) frozen runs with SHA-256 manifests of every artifact.

**Calibration (gate passed).** Under our harness, the official scorer reproduces the paper's PA-dev values: Punkt 65.18 (Δ−0.02), PySBD 63.31 (Δ+0.21), spaCy 67.29 (Δ−0.01), paragraph-only 45.15 (Δ−0.05).

### 3.2 Results

Table 1 (and Fig. 1) compare RDAT against the published baselines. RDAT v0.5.0 reaches **75.73 macro F1 on PA dev** (95% CI [72.69, 78.50]; micro 77.37), ahead of every rule baseline (Punkt 65.2, spaCy 67.3, SaT 66.9, PySBD 63.1) by ≈8.4 points, **ahead of the leading open-source CAT tool OmegaT 6.1.1 by 11.0 points (64.72 with its default Arabic segmentation)**, and within 0.3 F1 of prompted GPT-4.1 (76.0) — while running locally, offline, deterministically, in milliseconds, with no model download. Fine-tuned CAMeLBERT (95.6) remains the encoder ceiling.

RDAT's profile follows the benchmark's hardness structure (Fig. 2): paragraph boundaries (37% of gold) and terminal boundaries are caught perfectly (paragraph-faithful design), punctuation-based boundaries at 98.6% recall, and the unpunctuated word-based class (31%) at 0% — the known ceiling for punctuation-driven rules and the domain of trained models. In the punctuation-free conditions RDAT reduces exactly to the paragraph-breaks baseline (45.20 in NoPnx-PA) and the rule floor (6.81 in NoPnx-NP), as expected and as published for generic rule systems.

**Error-budget methodology (train-derived, +7.6 F1).** We instrument the harness to dump every false negative/positive with token context and a boundary-class label (terminal/paragraph/punctuation/word). Tuning exclusively on the full train split (1,703 documents; dev scored once, frozen), three fixes emerged in one iteration: (1) restoring the closing-quote guard on the attribution-verb rule, which previously suppressed *every* break before قال/سأل/… ("انتهى الاجتماع أمس. قال الوزير…" stayed one segment); (2) restricting abbreviation/year-suffix suppression to the ambiguous period (a "؟" after "عام 778 م" is a question); (3) a Quranic verse-citation rule — "( 114 )" ends a sentence (89.2% gold-boundary rate on train; disclosed trade-off). Train F1: 69.08→74.67; punctuation-class recall 82.1%→98.6%; precision held (93.41). Dev: **+7.61 macro F1 (95% CI [+4.37, +11.05], Wilcoxon p = 3.4e-4)**. Per-genre (Table 4), the citation rule lifts Religion 45.0→78.8.

### 3.3 Downstream effect on TM retrieval

Does segmentation quality matter inside the tool? We construct 300 four-sentence paragraphs from OPUS-100 ar-en pairs (gold segmentation known exactly), fix a TM keyed by gold Arabic segments, and measure retrieval under three segmentation conditions (Table 5, Fig. 4): RDAT segmentation yields **45.3% exact TM hits** (vs 0% paragraph-only) with mean top-1 fuzzy score 0.768 (vs 0.478), and reduces manual split/merge friction (2.93 vs 3.00 ops/paragraph — capped by OPUS-100's largely unpunctuated translationese, consistent with the word-boundary ceiling). [Authors may prefer replacing this synthetic protocol with in-vivo TM logs before submission.]

## 4. Limitations

Word-based boundaries (unpunctuated clause ends) are outside reach for deterministic rules — this is the gap to encoders, and we publish it rather than hide it. The blind test split was not used (gated); we request access for a final comparable run [or: score via the shared task infrastructure]. Our evaluation is dev-only. The TM retrieval protocol is synthetic (constructed paragraphs); it measures retrieval sensitivity to segmentation, not corpus coherence. The TM query splitter is not yet unified with the segmenter.

## 5. Conclusions and future work

RDAT demonstrates that a carefully engineered deterministic segmenter — validated under a shared-task protocol with calibration and error-budget discipline — is competitive with prompted LLMs on punctuated Arabic while satisfying privacy-first, offline, instant-start constraints that LLM and encoder approaches cannot. Future work: unifying the TM query splitter with the segmenter; an optional high-accuracy mode backed by the MIT-licensed AraSeg CAMeLBERT checkpoints (reported at 0.9565 macro F1); word-boundary heuristics; and a full user study of the confirmation workflow.

## References (to finalize)

1. Elkholy, M., Elmadani, K., Habash, N., Alhafni, B. Arabic Sentence Segmentation Across Genres and Punctuation Conditions. Findings of EMNLP 2026. arXiv:2606.08025.
2. AraSeg Shared Task 2026. https://github.com/mbzuai-nlp/araseg-shared-task-2026 (scorer, MIT); data: HF MBZUAI/AraSeg-2026-Shared-Task-* (CC-BY-SA-4.0).
3. Kiss, T., Strunk, J. (2006). Unsupervised multilingual sentence boundary detection. Computational Linguistics 32(4) [Punkt].
4. Gilardi & Alumäi / PySBD: Saini, S. et al. pysbd. https://github.com/nipunsadvilkar/pysbd
5. spaCy. https://spacy.io
6. Zhang, B. et al. (2020). Improving Massively Multilingual NMT and Zero-Shot Translation (OPUS-100). ACL.
7. Tauri. https://tauri.app
8. SRX (Segmentation Rules eXchange), LISA standard.
9. CAMeLBERT: Abdelali, A. et al. (2021). CAMeLBERT. LREC.

---

### Submission checklist (see RELEASE-CHECKLIST.md)
- [ ] Zenodo DOI for v0.5.0 (versioned, MIT) → fill metadata block
- [ ] Graphical abstract from `manuscript/figures/fig-variants-before-after.png`
- [ ] Word count ≤ 3,000 (current draft ~[TBD] — trim §2.1/§2.3 if over)
- [ ] Author names/ORCID/contact
- [ ] Verify current SoftwareX author guide (3,000-word limit per official copy; re-verify at submission)
