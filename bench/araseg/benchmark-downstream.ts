/**
 * RDAT AraSeg benchmark — Phase 5 downstream (extrinsic) evaluation.
 *
 * Question: does segmentation quality change TM-retrieval behaviour in a
 * CAT tool? Protocol (as approved in plan §Phase 5, concretized):
 *
 * - Source: OPUS-100 ar-en sentence pairs (UNPC-derived; fetched at run
 *   time, checksum-pinned locally, NEVER redistributed). Pairs are
 *   grouped into synthetic paragraphs of `--group` consecutive pairs —
 *   gold segmentation is then known EXACTLY (the original sentence
 *   boundaries). This measures retrieval sensitivity to segmentation,
 *   not corpus coherence (disclosed).
 * - Fixed TM: every component AR sentence (gold segment) is a TM entry
 *   keyed on the Arabic source; the English translation is the stored
 *   value — the "retranslation with memory" scenario.
 * - Conditions: (a) gold segmentation (ceiling), (b) RDAT segmenter
 *   (unmodified src/lib/segmentation), (c) paragraph-only baseline.
 * - Per predicted segment: best TM match by token-Jaccard on the
 *   matching-only Arabic normalizer (src/lib/segmentation
 *   normalizeArabicForMatching). Metrics: exact-hit rate (normalized
 *   equality with a TM key), mean top-1 score, usable-suggestion rate
 *   (top-1 >= tau, default 0.8), and FRICTION = boundary-set edit
 *   distance to gold (|pred\\gold| + |gold\\pred| — the number of manual
 *   split/merge operations a translator would need).
 *
 * Usage:
 *   npx tsx bench/araseg/benchmark-downstream.ts --pairs 1200 --group 4
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { segment, normalizeArabicForMatching } from "../../src/lib/segmentation";
import { fetchRowsJson } from "./lib/hf";

const BENCH_DIR = path.resolve(import.meta.dirname);
const DATA_DIR = path.join(BENCH_DIR, "data");
const RESULTS_DIR = path.join(BENCH_DIR, "results");

const OPUS100_ROWS =
  "https://datasets-server.huggingface.co/rows?dataset=Helsinki-NLP%2Fopus-100&config=ar-en&split=train";

function sha256(s: string): string {
  return crypto.createHash("sha256").update(s).digest("hex");
}

function parseArgs() {
  const args = process.argv.slice(2);
  const get = (name: string, fallback: string): string => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
  };
  return {
    pairs: parseInt(get("--pairs", "1200"), 10),
    group: parseInt(get("--group", "4"), 10),
    tau: parseFloat(get("--tau", "0.8")),
    runId: get("--run-id", `downstream-${new Date().toISOString().slice(0, 10)}`),
  };
}

interface Pair { ar: string; en: string }

async function fetchPairs(n: number): Promise<Pair[]> {
  const all: Pair[] = [];
  const pageSize = 100;
  for (let offset = 0; offset < n; offset += pageSize) {
    const data = await fetchRowsJson(`${OPUS100_ROWS}&offset=${offset}&length=${pageSize}`);
    for (const r of data.rows ?? []) {
      const t = r.row.translation as { ar?: string; en?: string };
      if (typeof t?.ar === "string" && typeof t?.en === "string" && t.ar.trim() && t.en.trim()) {
        all.push({ ar: t.ar.trim(), en: t.en.trim() });
      }
    }
  }
  return all.slice(0, n);
}

interface Paragraph {
  text: string;
  /** Gold segments with spans into `text` (the component sentences). */
  gold: Array<{ text: string; start: number; end: number }>;
}

function buildParagraphs(pairs: Pair[], group: number): Paragraph[] {
  const out: Paragraph[] = [];
  for (let i = 0; i + group <= pairs.length; i += group) {
    const slice = pairs.slice(i, i + group);
    const parts: string[] = [];
    const gold: Paragraph["gold"] = [];
    let cursor = 0;
    for (const p of slice) {
      if (parts.length) {
        parts.push(" ");
        cursor += 1;
      }
      parts.push(p.ar);
      gold.push({ text: p.ar, start: cursor, end: cursor + p.ar.length });
      cursor += p.ar.length;
    }
    out.push({ text: parts.join(""), gold });
  }
  return out;
}

function tokens(text: string): Set<string> {
  const norm = normalizeArabicForMatching(text);
  return new Set(norm.split(/\s+/).filter((t) => t.length > 0));
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 1;
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return inter / (a.size + b.size - inter);
}

interface ConditionMetrics {
  condition: string;
  segments: number;
  exactHitRate: number;
  meanTop1: number;
  usableRate: number;
  meanFriction: number;
  /** mean manual split/merge operations per paragraph */
  totalFrictionOps: number;
}

function evaluate(
  condition: string,
  paras: Paragraph[],
  predictedPerPara: Array<Array<{ text: string; start: number; end: number }>>,
  tmKeys: Set<string>,
  tmTokens: Array<Set<string>>,
  tau: number
): { metrics: ConditionMetrics; perParaTop1: number[] } {
  let exact = 0;
  let total = 0;
  let sumTop1 = 0;
  let usable = 0;
  let frictionOps = 0;
  const perParaTop1: number[] = [];

  for (let p = 0; p < paras.length; p++) {
    const para = paras[p];
    const pred = predictedPerPara[p];

    // Friction: boundary-set edit distance vs gold, at midpoints.
    const midpoint = (s: { start: number; end: number }) => Math.floor((s.start + s.end) / 2);
    const goldMid = new Set(para.gold.slice(0, -1).map(midpoint));
    const predMid = new Set(pred.slice(0, -1).map(midpoint));
    let ops = 0;
    for (const g of goldMid) if (!predMid.has(g)) ops++;
    for (const q of predMid) if (!goldMid.has(q)) ops++;
    frictionOps += ops;

    let paraSum = 0;
    for (const s of pred) {
      const toks = tokens(s.text);
      let best = 0;
      for (const tt of tmTokens) {
        const score = jaccard(toks, tt);
        if (score > best) best = score;
      }
      const norm = normalizeArabicForMatching(s.text);
      const isExact = tmKeys.has(norm);
      if (isExact) exact++;
      if (best >= tau) usable++;
      sumTop1 += best;
      paraSum += best;
      total++;
    }
    perParaTop1.push(pred.length > 0 ? paraSum / pred.length : 0);
  }

  return {
    metrics: {
      condition,
      segments: total,
      exactHitRate: total > 0 ? exact / total : 0,
      meanTop1: total > 0 ? sumTop1 / total : 0,
      usableRate: total > 0 ? usable / total : 0,
      meanFriction: paras.length > 0 ? frictionOps / paras.length : 0,
      totalFrictionOps: frictionOps,
    },
    perParaTop1,
  };
}

async function main() {
  const opts = parseArgs();
  const dataFile = path.join(DATA_DIR, `downstream-opus100-ar-en-${opts.pairs}.jsonl`);
  let pairs: Pair[];
  if (fs.existsSync(dataFile)) {
    console.log(`✓ using pinned local snapshot ${dataFile}`);
    pairs = fs.readFileSync(dataFile, "utf8").trim().split("\n").filter(Boolean)
      .map((l) => JSON.parse(l) as Pair);
  } else {
    console.log(`⇣ fetching ${opts.pairs} ar-en pairs from OPUS-100 ...`);
    pairs = await fetchPairs(opts.pairs);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(dataFile, pairs.map((p) => JSON.stringify(p)).join("\n") + "\n", "utf8");
    console.log(`  pinned ${pairs.length} pairs (sha256 ${sha256(fs.readFileSync(dataFile, "utf8")).slice(0, 16)}…) — local only, never committed`);
  }

  const paras = buildParagraphs(pairs, opts.group);
  console.log(`${paras.length} synthetic paragraphs of ${opts.group} sentences each`);

  // Fixed TM: all gold segments (AR keys). The EN translations from the
  // pairs are the stored TM values in the scenario; retrieval itself is
  // measured on the Arabic source side (what a CAT tool matches on).
  const tmKeys = new Set<string>();
  const tmTokens: Array<Set<string>> = [];
  for (const para of paras) {
    for (const g of para.gold) {
      const norm = normalizeArabicForMatching(g.text);
      if (!tmKeys.has(norm)) {
        tmKeys.add(norm);
        tmTokens.push(tokens(g.text));
      }
    }
  }

  const goldPreds = paras.map((p) => p.gold.map((g) => ({ text: g.text, start: g.start, end: g.end })));
  const rdatPreds = paras.map((p) => {
    const { segments } = segment(p.text, { granularity: "sentence" });
    return segments.map((s) => ({ text: s.text, start: s.start, end: s.end }));
  });
  const paraPreds = paras.map((p) => {
    const trimmed = p.text.trim();
    const lead = p.text.length - p.text.trimStart().length;
    return [{ text: trimmed, start: lead, end: lead + trimmed.length }];
  });

  const goldRes = evaluate("gold", paras, goldPreds, tmKeys, tmTokens, opts.tau);
  const rdatRes = evaluate("rdat-v0.5.0", paras, rdatPreds, tmKeys, tmTokens, opts.tau);
  const paraRes = evaluate("paragraph-only", paras, paraPreds, tmKeys, tmTokens, opts.tau);

  const result = {
    protocol: {
      source: "OPUS-100 ar-en (Helsinki-NLP/opus-100, UNPC-derived; fetched + pinned locally, never redistributed)",
      construction: `synthetic paragraphs of ${opts.group} consecutive sentence pairs; gold segmentation = original sentence boundaries; disclosed as a retrieval-sensitivity protocol, not corpus coherence`,
      tm: "fixed self-TM keyed by normalized gold AR segments; EN translations stored as values",
      matching: "token-Jaccard on normalizeArabicForMatching; exact = normalized equality with a TM key",
      tau: opts.tau,
      friction: "boundary-set edit distance vs gold at segment midpoints (|pred\\gold| + |gold\\pred|) per paragraph",
    },
    pairs: pairs.length,
    paragraphs: paras.length,
    tmEntries: tmKeys.size,
    conditions: [goldRes.metrics, rdatRes.metrics, paraRes.metrics],
    pairedTop1PerPara: {
      gold: goldRes.perParaTop1,
      "rdat-v0.5.0": rdatRes.perParaTop1,
      "paragraph-only": paraRes.perParaTop1,
    },
  };

  const runDir = path.join(RESULTS_DIR, opts.runId);
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, "seg_downstream-PA.json"), JSON.stringify(result, null, 2), "utf8");
  fs.writeFileSync(path.join(runDir, "data-checksums.txt"), `${sha256(fs.readFileSync(dataFile, "utf8"))}  ${path.basename(dataFile)}\n`, "utf8");
  fs.writeFileSync(path.join(runDir, "meta.json"), JSON.stringify({
    runId: opts.runId, utcDate: new Date().toISOString(),
    command: `npx tsx bench/araseg/benchmark-downstream.ts ${process.argv.slice(2).join(" ")}`.trim(),
    nodeVersion: process.version,
  }, null, 2));

  console.log("\n══ Downstream TM retrieval (Phase 5) ══");
  for (const m of result.conditions) {
    console.log(`  ${m.condition.padEnd(16)} exact=${(m.exactHitRate * 100).toFixed(1)}%  meanTop1=${m.meanTop1.toFixed(3)}  usable(τ=${opts.tau})=${(m.usableRate * 100).toFixed(1)}%  friction=${m.meanFriction.toFixed(2)} ops/para`);
  }
  console.log(`\nWritten: bench/araseg/results/${opts.runId}/seg_downstream-PA.json`);
}

main().catch((e) => {
  console.error("Downstream benchmark failed:", e);
  process.exit(1);
});
