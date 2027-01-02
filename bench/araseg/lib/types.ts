/**
 * AraSeg benchmark — shared types and dataset configuration.
 *
 * Attribution: AraSeg is the benchmark corpus of the Arabic Sentence
 * Segmentation Shared Task 2026 (ArabicNLP @ EMNLP 2026), authored by
 * Elkholy, Elmadani, Habash & Alhafni — MBZUAI / NYU Abu Dhabi.
 *   Paper:  "Arabic Sentence Segmentation Across Genres and Punctuation
 *            Conditions" (Findings of EMNLP 2026, arXiv:2606.08025)
 *   Scorer: https://github.com/mbzuai-nlp/araseg-shared-task-2026 (MIT)
 *   Data:   HF MBZUAI/AraSeg-2026-Shared-Task-{PA,NP,NoPnx-PA,NoPnx-NP}
 *           (CC-BY-SA-4.0; BAREC-derived portions are CC BY-SA — data is
 *           fetched and checksum-pinned, NEVER redistributed from this
 *           repository.)
 *
 * NOTE: NAMAA-Community is a shared-task PARTICIPANT, not the dataset
 * source. Earlier versions of RDAT's benchmark misattributed the corpus
 * to NAMAA — do not repeat that error.
 */

export interface AraSegRow {
  doc_id: string;
  tokens: string[];
  /** Parallel to `tokens`; 1 = a sentence boundary follows this token. */
  labels: number[];
  /** Tokens joined for display; paragraph breaks appear as literal \n. */
  text: string;
  /** `labels` as a binary string. */
  label_str: string;
  /** Present only in consolidated-repo rows (used when provided). */
  genre?: string;
  paragraph_ids?: number[];
}

/** A row of the consolidated MBZUAI/AraSEG repo (metadata sidecar). */
export interface AraSegMetaRow {
  doc_id: string;
  genre?: string;
  source?: string;
  doc_name?: string;
  paragraph_ids?: number[];
}

export const VARIANTS = ["PA", "NP", "NoPnx-PA", "NoPnx-NP"] as const;
export type Variant = (typeof VARIANTS)[number];

export const SPLITS = ["train", "dev"] as const;
export type Split = (typeof SPLITS)[number];

/**
 * Per-variant shared-task dataset repos — the canonical fetch targets.
 * The official scorer (eval.py) loads gold from these exact repos, so
 * predictions exported against them are scorer-compatible by design.
 * (`MBZUAI/AraSEG` is a consolidated pointer repo used only as a
 * metadata sidecar for genre/paragraph joins.)
 */
export const SHARED_TASK_DATASET: Record<Variant, string> = {
  PA: "MBZUAI/AraSeg-2026-Shared-Task-PA",
  NP: "MBZUAI/AraSeg-2026-Shared-Task-NP",
  "NoPnx-PA": "MBZUAI/AraSeg-2026-Shared-Task-NoPnx-PA",
  "NoPnx-NP": "MBZUAI/AraSeg-2026-Shared-Task-NoPnx-NP",
};

export const CONSOLIDATED_DATASET = "MBZUAI/AraSEG";

export const HF_ROWS_ENDPOINT = "https://datasets-server.huggingface.co/rows";

/** Boundary classes used for breakdowns and the Phase-4a ceiling analysis. */
export type BoundaryClass = "terminal" | "paragraph" | "punctuation" | "word";
