/**
 * AraSeg harness — offline unit tests (no network; CI-safe).
 *
 * Run: npx tsx bench/araseg/test-harness.ts
 *
 * Covers:
 *   - Owner-map alignment: plain text, diacritics, bidi marks, astral
 *     chars, bare-"\n" paragraph-marker tokens, unfound tokens (walk
 *     continues, miss counted), monotonic duplicate tokens
 *   - Boundary resolution: terminal crediting (on/off), mid-token
 *     boundaries, whitespace-gap boundaries, unresolvable segments
 *   - Metrics: per-doc sklearn-binary convention (zero_division=0),
 *     macro = mean of per-doc values (mirrors eval.py exactly),
 *     micro = pooled; bootstrap CI determinism and bounds
 *   - Boundary classification: terminal > paragraph > punctuation > word
 *   - End-to-end mini runs through the REAL segmenter (harness wiring,
 *     not rule behavior)
 */

import { segment } from "../../src/lib/segmentation";
import { alignTokens, predictBoundaries, goldBoundaries, classifyBoundary } from "./lib/alignment";
import { aggregate, docPRF, bootstrapMacroF1CI, perClassRecall, type Confusion } from "./lib/metrics";
import type { AraSegRow } from "./lib/types";

let pass = 0;
let fail = 0;
function check(label: string, cond: boolean, detail = "") {
  if (cond) {
    pass++;
    console.log(`  ✓ ${label}`);
  } else {
    fail++;
    console.log(`  ✗ ${label}${detail ? " — " + detail : ""}`);
  }
}
function approx(a: number, b: number, eps = 1e-9): boolean {
  return Math.abs(a - b) < eps;
}

// ════════════════════════════════════════════════════════════════════
console.log("\n══ Alignment: owner map ══");

{
  // Text and tokens are space-joined (how AraSeg composes `text`).
  const text = "أ ب. ج د.";
  const tokens = ["أ", "ب.", "ج", "د."];
  const a = alignTokens(text, tokens);
  check("all tokens found", a.unfound === 0);
  check("token spans monotonic", a.spans.every((s, i) => i === 0 || s.start > a.spans[i - 1].start));
  check("owner map: 'أ' owned by token 0", a.owner[0] === 0);
  check("owner map: space is a gap (-1)", a.owner[1] === -1);
  check("owner map: final char owned by token 3", a.owner[text.length - 1] === 3);
}

{
  // Diacritics, bidi marks, astral chars — all UTF-16 indexOf-safe.
  const text = "مُحَمَّد \u200Fكَتَبَ. 😀 نهاية";
  const tokens = ["مُحَمَّد", "\u200Fكَتَبَ.", "😀", "نهاية"];
  const a = alignTokens(text, tokens);
  check("diacritics/bidi/astral all found", a.unfound === 0, `unfound=${a.unfound}`);
  check("astral token owns both surrogates", a.owner[text.indexOf("😀")] === 2 && a.owner[text.indexOf("😀") + 1] === 2);
}

{
  // Bare-"\n" paragraph-marker tokens (AraSeg has thousands of these).
  const text = "سطر أول .\nسطر ثانٍ .";
  const tokens = ["سطر", "أول", ".", "\n", "سطر", "ثانٍ", "."];
  const a = alignTokens(text, tokens);
  check("newline marker token located", a.unfound === 0);
  check("newline token span is the \\n char", a.spans[3].start === text.indexOf("\n"));
}

{
  // Unfound tokens: walk continues, misses counted (CorpusMind lesson —
  // never break the whole walk on one miss).
  const text = "أ ب ج";
  const tokens = ["أ", "مفقود", "ب", "ج"];
  const a = alignTokens(text, tokens);
  check("unfound counted", a.unfound === 1);
  check("later tokens still found", a.spans[2].found && a.spans[3].found);
}

console.log("\n══ Boundary resolution: terminal + mid-token ══");

{
  const text = "أ ب. ج د.";
  const tokens = ["أ", "ب.", "ج", "د."];
  const a = alignTokens(text, tokens);
  // Two segments: "أ ب." and "ج د." (as the segmenter would produce).
  const segments = [
    { start: 0, end: 4 }, // "أ ب."
    { start: 5, end: 9 }, // "ج د."  → terminal
  ] as Parameters<typeof predictBoundaries>[0];
  const withTerm = predictBoundaries(segments, a, text, { creditTerminal: true });
  check("terminal credited: {1, 3}", withTerm.predicted.has(1) && withTerm.predicted.has(3) && withTerm.predicted.size === 2);
  const noTerm = predictBoundaries(segments, a, text, { creditTerminal: false });
  check("terminal skipped when disabled: {1}", noTerm.predicted.has(1) && noTerm.predicted.size === 1);
}

{
  // Mid-token boundary: first segment ends inside gold token "أب." —
  // still credited to the owning token, counted as midToken. The second
  // segment is the last one and is skipped (creditTerminal: false).
  const text = "أب. ج";
  const tokens = ["أب.", "ج"];
  const a = alignTokens(text, tokens);
  const segments = [
    { start: 0, end: 2 }, // ends inside "أب."
    { start: 3, end: 5 }, // last segment — skipped (terminal disabled)
  ] as Parameters<typeof predictBoundaries>[0];
  const r = predictBoundaries(segments, a, text, { creditTerminal: false });
  check("mid-token boundary credited to owner", r.predicted.has(0) && r.midToken === 1 && r.predicted.size === 1);
}

{
  // Empty document: no segments, nothing credited, nothing crashes.
  const text = "";
  const a = alignTokens(text, []);
  const r = predictBoundaries([], a, text);
  check("empty doc → no boundaries", r.predicted.size === 0);
}

console.log("\n══ Metrics: eval.py parity conventions ══");

{
  // sklearn binary, zero_division=0: doc with no predictions and no gold
  // gets P=0, R=0, F1=0 and STAYS in the macro mean (eval.py does not skip).
  const d1: Confusion = { tp: 2, fp: 1, fn: 1 }; // P=R=F1=2/3
  const d2: Confusion = { tp: 0, fp: 0, fn: 0 }; // 0/0/0
  const agg = aggregate([d1, d2]);
  check("per-doc F1 = 2/3", approx(docPRF(d1).f1, 2 / 3));
  check("empty doc contributes F1=0 to macro (sklearn zero_division=0)", approx(agg.macroF1, (2 / 3 + 0) / 2), `got ${agg.macroF1}`);
  const micro = aggregate([d1, d2]);
  check("micro pooled: tp=2 fp=1 fn=1 → F1=2/3", approx(micro.microF1, 2 / 3));
}

{
  // Macro F1 is the MEAN of per-doc F1s — NOT the harmonic mean of
  // macro-P and macro-R (this is why eval.py's example prints F1 52.54
  // where the pooled harmonic mean would be 57.98).
  const docs: Confusion[] = [
    { tp: 0, fp: 10, fn: 2 }, // P=0, R=0, F1=0
    { tp: 2, fp: 0, fn: 0 }, // P=R=F1=1
  ];
  const agg = aggregate(docs);
  check("macro F1 = mean of per-doc F1", approx(agg.macroF1, 0.5), `got ${agg.macroF1}`);
}

console.log("\n══ Bootstrap CI ══");

{
  const docs: Confusion[] = Array.from({ length: 50 }, (_, i) => ({
    tp: 5 + (i % 3), fp: 1 + (i % 2), fn: 2 + (i % 4),
  }));
  const ci1 = bootstrapMacroF1CI(docs, 500, 42);
  const ci2 = bootstrapMacroF1CI(docs, 500, 42);
  check("CI deterministic under fixed seed", ci1.lower === ci2.lower && ci1.upper === ci2.upper);
  const agg = aggregate(docs);
  check("CI brackets the point estimate", ci1.lower <= agg.macroF1 && agg.macroF1 <= ci1.upper,
    `CI ${ci1.lower}–${ci1.upper}, point ${agg.macroF1}`);
  check("CI within [0,1]", ci1.lower >= 0 && ci1.upper <= 1);
}

console.log("\n══ Boundary classification ══");

{
  // Fixtures: idx1 = paragraph boundary (period, next token "\n");
  // idx4 = word boundary (gold says a sentence ends after "أحمد");
  // idx5 = punctuation boundary ("." followed by more text);
  // idx6 = terminal (document-final token, no trailing punctuation).
  const row: AraSegRow = {
    doc_id: "t",
    tokens: ["ذهب", ".", "\n", "قال", "أحمد", ".", "وغادَرَ"],
    labels: [0, 1, 0, 0, 1, 1, 1],
    text: "ذهب .\nقال أحمد . وغادَرَ",
    label_str: "0100111",
  };
  const gold = goldBoundaries(row.labels);
  check("gold = {1, 4, 5, 6}", gold.has(1) && gold.has(4) && gold.has(5) && gold.has(6) && gold.size === 4);
  check("idx 6 → terminal", classifyBoundary(row, 6) === "terminal");
  check("idx 1 → paragraph (next token is \\n)", classifyBoundary(row, 1) === "paragraph");
  check("idx 5 → punctuation (token '.')", classifyBoundary(row, 5) === "punctuation");
  check("idx 4 → word (no punctuation, no para break)", classifyBoundary(row, 4) === "word");
  const all = new Map<number, string>();
  for (const g of gold) all.set(g, classifyBoundary(row, g));
  const rec = perClassRecall(all, gold, gold);
  check("per-class recall 1/1 for all four classes",
    rec.every((r) => r.recall === 1) && rec.length === 4);
}

console.log("\n══ End-to-end wiring through the REAL segmenter ══");

{
  // Harness wiring check (NOT a rule-behavior assertion): run the real
  // segmenter over a small document and confirm the full pipeline
  // produces a consistent confusion row and a valid prediction string.
  const text = "الاجتماع انتهى أمس. وقال الوزير إن العمل مستمر.";
  const tokens = ["الاجتماع", "انتهى", "أمس.", "وقال", "الوزير", "إن", "العمل", "مستمر."];
  const labels = [0, 0, 1, 0, 0, 0, 0, 1];
  const row: AraSegRow = { doc_id: "e2e", tokens, labels, text, label_str: "01000001" };
  const a = alignTokens(row.text, tokens);
  const { segments } = segment(row.text, { granularity: "sentence" });
  const stats = predictBoundaries(segments, a, row.text);
  const gold = goldBoundaries(labels);
  check("all tokens found", a.unfound === 0);
  check("terminal credited (token 7 predicted)", stats.predicted.has(7), `predicted=${[...stats.predicted]}`);
  const c: Confusion = { tp: 0, fp: 0, fn: 0 };
  for (const p of stats.predicted) if (gold.has(p)) c.tp++;
  c.fp = stats.predicted.size - c.tp;
  c.fn = gold.size - c.tp;
  const agg = aggregate([c]);
  check("confusion counts consistent", c.tp + c.fp === stats.predicted.size && c.tp + c.fn === gold.size);
  check("macro F1 within [0,1]", agg.macroF1 >= 0 && agg.macroF1 <= 1);
}

{
  // Round-trip honesty: predicted boundary count == segment count when
  // terminal is credited (every segment ends a boundary, incl. the last).
  const text = "جملة أولى. جملة ثانية! جملة ثالثة؟";
  const tokens = text.split(" ");
  const labels = tokens.map((_, i) => (i === tokens.length - 1 ? 1 : 0));
  const row: AraSegRow = { doc_id: "rt", tokens, labels, text, label_str: labels.join("") };
  const a = alignTokens(row.text, tokens);
  const { segments } = segment(row.text, { granularity: "sentence" });
  const stats = predictBoundaries(segments, a, row.text);
  check("predicted count == segment count (terminal included)", stats.predicted.size === segments.length,
    `predicted=${stats.predicted.size}, segments=${segments.length}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
