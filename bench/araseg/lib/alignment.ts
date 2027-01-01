/**
 * AraSeg benchmark — char→token alignment via a per-character owner map.
 *
 * Why this module exists: the first CorpusMind AraSeg evaluation reported
 * a bogus micro-F1 of 0.107 because whitespace was re-counted against
 * AraSeg's thousands of bare-"\n" marker tokens, mis-crediting nearly
 * every predicted boundary. The fix (CorpusMind PR #28) was a
 * per-character owner map: every predicted boundary resolves to exactly
 * one gold token, deterministically. This module ports that discipline
 * to RDAT's harness, plus the document-terminal crediting rule the
 * original scripts/benchmark-segmentation.ts lacked (it skipped the
 * last segment's end — a boundary gold always counts — costing one FN
 * per document).
 *
 * RDAT offsets are UTF-16 code units; so are JS string indices, and the
 * gold `text` field is searched with indexOf in the same units — the
 * classic UTF-8/code-point mismatch does not arise here, but the fixture
 * tests include diacritics, bidi marks and astral chars to prove it.
 */

import type { Segment } from "../../../src/lib/segmentation";
import type { AraSegRow, BoundaryClass } from "./types";

export interface TokenSpan {
  /** Token index in the gold `tokens` array. */
  idx: number;
  /** Char offset of the token's first character in `text` (inclusive). */
  start: number;
  /** Char offset just past the token's last character (exclusive). */
  end: number;
  /** False if the token could not be located in `text`. */
  found: boolean;
}

export interface AlignmentResult {
  spans: TokenSpan[];
  /** Per-char owner token index, -1 for gaps/whitespace/unfound regions. */
  owner: Int32Array;
  /** Number of tokens that could not be located in `text`. */
  unfound: number;
}

/**
 * Locate every gold token in `text` with a monotonic indexOf walk, then
 * build the per-character owner map. Tokens are searched sequentially
 * from the previous token's end, which matches how `text` is composed
 * (tokens joined with spaces / literal "\n" markers).
 */
export function alignTokens(text: string, tokens: string[]): AlignmentResult {
  const spans: TokenSpan[] = [];
  const owner = new Int32Array(text.length).fill(-1);
  let searchFrom = 0;
  let unfound = 0;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.length === 0) {
      // Defensive: empty tokens cannot be located; skip without shifting.
      spans.push({ idx: i, start: -1, end: -1, found: false });
      unfound++;
      continue;
    }
    const found = text.indexOf(tok, searchFrom);
    if (found === -1) {
      spans.push({ idx: i, start: -1, end: -1, found: false });
      unfound++;
      continue;
    }
    const end = found + tok.length;
    spans.push({ idx: i, start: found, end, found: true });
    for (let c = found; c < end; c++) owner[c] = i;
    searchFrom = end;
  }
  return { spans, owner, unfound };
}

export interface PredictStats {
  /** Token indices credited as predicted boundaries. */
  predicted: Set<number>;
  /** Boundaries that fell strictly inside a gold token. */
  midToken: number;
  /** Segment ends that could not be resolved to any token. */
  unresolvable: number;
}

export interface PredictOptions {
  /**
   * Credit the document-terminal boundary (the last found token).
   * A complete segmentation of a document implies a sentence ends at
   * the end of the text, and AraSeg gold marks the final token with
   * label 1. Defaults to true. Disable only for protocol experiments.
   */
  creditTerminal?: boolean;
}

/**
 * Resolve RDAT segment boundaries to gold token indices.
 *
 * For each segment, the boundary sits at the segment's exclusive end
 * offset `p`. The credited token is:
 *   - the token that CONTAINS p (boundary strictly inside a gold token
 *     — counted in `midToken`, still credited), otherwise
 *   - the last found token that ENDS at or before p.
 *
 * The final segment is handled specially: with `creditTerminal: true`
 * (default) the document-terminal token is credited explicitly (gold
 * marks the final token 1; a complete segmentation implies it). With
 * `creditTerminal: false` the final segment is skipped entirely —
 * exactly the retired scripts/benchmark-segmentation.ts behavior
 * (`if (isLast) continue`), kept so the old harness's deflated numbers
 * can be reproduced for A/B comparison.
 */
export function predictBoundaries(
  segments: Segment[],
  alignment: AlignmentResult,
  text: string,
  opts: PredictOptions = {}
): PredictStats {
  const creditTerminal = opts.creditTerminal !== false;
  const predicted = new Set<number>();
  let midToken = 0;
  let unresolvable = 0;

  const resolve = (p: number): number | null => {
    // Token containing p (start < p < end).
    if (p > 0 && p < text.length && alignment.owner[p] !== -1) {
      const idx = alignment.owner[p];
      const span = alignment.spans[idx];
      if (span.found && p > span.start && p < span.end) {
        midToken++;
        return idx;
      }
    }
    // Last found token ending at or before p.
    let last = -1;
    for (const s of alignment.spans) {
      if (!s.found) continue;
      if (s.end <= p) last = s.idx;
      else if (s.start >= p) break;
    }
    return last >= 0 ? last : null;
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const isLast = i === segments.length - 1;
    if (isLast) {
      if (creditTerminal) {
        // Terminal boundary: credit the last found token in the document.
        let lastFound: number | null = null;
        for (const s of alignment.spans) {
          if (s.found) lastFound = s.idx;
        }
        if (lastFound !== null) predicted.add(lastFound);
        else unresolvable++;
      }
      // creditTerminal=false: skip the last segment's end entirely
      // (retired-harness behavior, for A/B comparisons only).
      continue;
    }
    const tok = resolve(seg.end);
    if (tok === null) unresolvable++;
    else predicted.add(tok);
  }

  return { predicted, midToken, unresolvable };
}

/** Gold boundary token indices: labels[i] === 1. */
export function goldBoundaries(labels: number[]): Set<number> {
  const gold = new Set<number>();
  for (let i = 0; i < labels.length; i++) {
    if (labels[i] === 1) gold.add(i);
  }
  return gold;
}

const TERMINATOR_CHARS = new Set([".", "!", "?", "؟", "…"]);
const CLOSING_CHARS = new Set(["»", "”", "’", ")", "]", "﴾"]);

/**
 * Classify a gold boundary (token index i) for breakdowns and the
 * Phase-4a ceiling analysis. Priority: terminal > paragraph > punctuation.
 *
 *   terminal    — the document-final token
 *   paragraph   — the next token is a literal "\n" paragraph marker
 *                 (or paragraph_ids change, when the metadata join is
 *                 available)
 *   punctuation — token i itself is/ends with a strong terminator or
 *                 attached closing quote
 *   word        — none of the above (the hard 39% case)
 */
export function classifyBoundary(
  row: AraSegRow,
  i: number,
  paragraphIds?: number[]
): BoundaryClass {
  if (i === row.tokens.length - 1) return "terminal";
  const next = row.tokens[i + 1];
  if (next === "\n") return "paragraph";
  if (
    paragraphIds &&
    i + 1 < paragraphIds.length &&
    paragraphIds[i] !== paragraphIds[i + 1]
  ) {
    return "paragraph";
  }
  const tok = row.tokens[i];
  if (tok.length > 0) {
    const last = tok[tok.length - 1];
    if (TERMINATOR_CHARS.has(last) || CLOSING_CHARS.has(last)) return "punctuation";
    if (TERMINATOR_CHARS.has(tok)) return "punctuation";
  }
  return "word";
}
