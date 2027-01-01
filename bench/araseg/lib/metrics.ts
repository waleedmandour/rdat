/**
 * AraSeg benchmark — metrics, mirroring the official scorer exactly.
 *
 * The official scorer (mbzuai-nlp/araseg-shared-task-2026, commit
 * 8f832c2947d09301d842f85255cf8844f3f28b07, scripts/eval.py) computes,
 * per document, binary precision/recall/F1 with sklearn's
 * zero_division=0 convention, then macro-averages each metric as the
 * mean over ALL documents (no skipping). Its stdout labels are SWAPPED:
 * it prints macro_recall under "Precision" and macro_precision under
 * "Recall" (F1 is unaffected). Until the organizers fix it, official
 * printed "Precision"/"Recall" must be read one label to the left.
 * This module implements the TRUE semantics and the official aggregation.
 */

export interface Confusion {
  tp: number;
  fp: number;
  fn: number;
}

export interface DocPRF {
  precision: number;
  recall: number;
  f1: number;
}

/** Per-document binary P/R/F1, zero_division=0 (mirrors sklearn). */
export function docPRF(c: Confusion): DocPRF {
  const precision = c.tp + c.fp > 0 ? c.tp / (c.tp + c.fp) : 0;
  const recall = c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  return { precision, recall, f1 };
}

export interface MacroMicro {
  macroPrecision: number;
  macroRecall: number;
  macroF1: number;
  microPrecision: number;
  microRecall: number;
  microF1: number;
  docCount: number;
}

/**
 * Official aggregation: macro = mean over all documents of per-doc P/R/F1
 * (eval.py computes macro_f1 as np.mean of per-document f1_score values —
 * NOT the harmonic mean of macro-P and macro-R). Micro = pooled counts
 * (reported as a secondary, non-comparable-to-Table-4 figure).
 */
export function aggregate(docs: Confusion[]): MacroMicro {
  if (docs.length === 0) {
    return {
      macroPrecision: 0, macroRecall: 0, macroF1: 0,
      microPrecision: 0, microRecall: 0, microF1: 0,
      docCount: 0,
    };
  }
  let mp = 0, mr = 0, mf = 0;
  let tp = 0, fp = 0, fn = 0;
  for (const d of docs) {
    const prf = docPRF(d);
    mp += prf.precision;
    mr += prf.recall;
    mf += prf.f1;
    tp += d.tp; fp += d.fp; fn += d.fn;
  }
  const n = docs.length;
  const microPrecision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const microRecall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const microF1 =
    microPrecision + microRecall > 0
      ? (2 * microPrecision * microRecall) / (microPrecision + microRecall)
      : 0;
  return {
    macroPrecision: mp / n,
    macroRecall: mr / n,
    macroF1: mf / n,
    microPrecision,
    microRecall,
    microF1,
    docCount: n,
  };
}

/**
 * Deterministic 32-bit PRNG (mulberry32) so bootstrap CIs are
 * reproducible run-to-run.
 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface BootstrapCI {
  lower: number;
  upper: number;
  level: number;
  reps: number;
}

/**
 * Percentile bootstrap CI for macro-F1 over documents (documents are
 * the resampling unit, per the reporting standard).
 */
export function bootstrapMacroF1CI(
  docs: Confusion[],
  reps = 1000,
  seed = 0xa11ce,
  level = 0.95
): BootstrapCI {
  if (docs.length === 0) return { lower: 0, upper: 0, level, reps };
  const rand = mulberry32(seed);
  const f1s: number[] = [];
  for (let r = 0; r < reps; r++) {
    const sample: Confusion[] = new Array(docs.length);
    for (let i = 0; i < docs.length; i++) {
      sample[i] = docs[Math.floor(rand() * docs.length)];
    }
    f1s.push(aggregate(sample).macroF1);
  }
  f1s.sort((a, b) => a - b);
  const alpha = (1 - level) / 2;
  const lo = f1s[Math.floor(alpha * reps)];
  const hi = f1s[Math.min(reps - 1, Math.floor((1 - alpha) * reps))];
  return { lower: lo, upper: hi, level, reps };
}

export interface ClassRecall {
  cls: string;
  goldCount: number;
  caught: number;
  recall: number;
}

/** Recall per gold-boundary class (terminal / paragraph / punctuation / word). */
export function perClassRecall(
  goldClass: Map<number, string>,
  gold: Set<number>,
  predicted: Set<number>
): ClassRecall[] {
  const classes = ["terminal", "paragraph", "punctuation", "word"];
  const out: ClassRecall[] = [];
  for (const cls of classes) {
    let goldCount = 0;
    let caught = 0;
    for (const g of gold) {
      if (goldClass.get(g) === cls) {
        goldCount++;
        if (predicted.has(g)) caught++;
      }
    }
    out.push({
      cls,
      goldCount,
      caught,
      recall: goldCount > 0 ? caught / goldCount : 0,
    });
  }
  return out;
}

export interface ErrorEntry {
  docId: string;
  kind: "FN" | "FP";
  tokenIdx: number;
  token: string;
  cls: string;
  context: string;
}

/**
 * FN/FP dump with token context (±5 tokens) — the input to the Phase-4b
 * error budget.
 */
export function errorEntries(
  docId: string,
  tokens: string[],
  gold: Set<number>,
  predicted: Set<number>,
  goldClass: Map<number, string>,
  contextWindow = 5
): ErrorEntry[] {
  const entries: ErrorEntry[] = [];
  const ctx = (i: number): string => {
    const lo = Math.max(0, i - contextWindow);
    const hi = Math.min(tokens.length, i + contextWindow + 1);
    return tokens
      .slice(lo, hi)
      .map((t, k) => (lo + k === i ? `【${t}】` : t))
      .join(" ");
  };
  for (const g of gold) {
    if (!predicted.has(g)) {
      entries.push({
        docId, kind: "FN", tokenIdx: g, token: tokens[g],
        cls: goldClass.get(g) ?? "?", context: ctx(g),
      });
    }
  }
  for (const p of predicted) {
    if (!gold.has(p)) {
      entries.push({
        docId, kind: "FP", tokenIdx: p, token: tokens[p],
        cls: goldClass.get(p) ?? "?", context: ctx(p),
      });
    }
  }
  return entries;
}
