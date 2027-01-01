/**
 * RDAT AraSeg benchmark — protocol-compliant harness.
 *
 * Replaces scripts/benchmark-segmentation.ts (micro-only, pooled,
 * terminal-boundary bug, approximate alignment). This harness:
 *   - feeds row.text to the UNMODIFIED app segmenter
 *     (src/lib/segmentation) — the segmenter users actually run;
 *   - resolves boundaries to gold tokens via the owner-map alignment
 *     (bench/araseg/lib/alignment.ts), crediting the document-terminal
 *     boundary (gold marks the final token with label 1);
 *   - reports macro P/R/F1 exactly as the official scorer computes it
 *     (per-document sklearn-binary values, mean over all documents),
 *     plus micro as a non-comparable secondary;
 *   - exports predictions CSVs in the official scorer format;
 *   - classifies gold boundaries (terminal / paragraph / punctuation /
 *     word) for the Phase-4a ceiling analysis;
 *   - dumps FN/FP with context for the Phase-4b error budget;
 *   - freezes every run under results/run-<id>/ with a SHA-256 manifest.
 *
 * Usage:
 *   npx tsx bench/araseg/benchmark-araseg.ts --task PA --split dev
 *   npx tsx bench/araseg/benchmark-araseg.ts --all --split dev
 *   npx tsx bench/araseg/benchmark-araseg.ts --task PA --split dev --local
 */

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { execSync } from "node:child_process";
import { segment } from "../../src/lib/segmentation";
import { VARIANTS, SHARED_TASK_DATASET, type Variant, type AraSegRow, type AraSegMetaRow } from "./lib/types";
import { fetchSplit } from "./lib/hf";
import { alignTokens, predictBoundaries, goldBoundaries, classifyBoundary } from "./lib/alignment";
import { aggregate, bootstrapMacroF1CI, perClassRecall, errorEntries, type Confusion } from "./lib/metrics";

const BENCH_DIR = path.resolve(import.meta.dirname);
const DATA_DIR = path.join(BENCH_DIR, "data");
const RESULTS_DIR = path.join(BENCH_DIR, "results");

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
    tasks: args.includes("--all") ? [...VARIANTS] : [get("--task", "PA") as Variant],
    split: get("--split", "dev"),
    local: args.includes("--local"),
    // Evaluate an arbitrary JSONL of rows (e.g. the consolidated repo's
    // FULL train split for the Phase-4 error budget) instead of
    // data/<variant>.<split>.jsonl.
    dataFile: args.includes("--data-file") ? get("--data-file", "") : undefined,
    runId: get("--run-id", `run-${new Date().toISOString().replace(/[:.]/g, "-")}`),
  };
}

async function loadRowsAsync(variant: Variant, split: string, local: boolean, dataFile?: string): Promise<AraSegRow[]> {
  if (dataFile) {
    const body = fs.readFileSync(dataFile, "utf8");
    return body.trim().split("\n").filter((l) => l.length > 0).map((l) => JSON.parse(l) as AraSegRow);
  }
  const file = path.join(DATA_DIR, `${variant}.${split}.jsonl`);
  if (fs.existsSync(file)) {
    const body = fs.readFileSync(file, "utf8");
    return body.trim().split("\n").filter((l) => l.length > 0).map((l) => JSON.parse(l) as AraSegRow);
  }
  if (local) {
    throw new Error(`--local set but ${file} is missing. Run: npx tsx bench/araseg/fetch-araseg.ts`);
  }
  console.log(`⇣ (no local snapshot; fetching ${SHARED_TASK_DATASET[variant]} [${split}])`);
  return fetchSplit(SHARED_TASK_DATASET[variant], "default", split);
}

interface MetaRow { doc_id: string; genre?: string; source?: string; paragraph_ids?: number[] }

function loadMeta(variant: Variant): Map<string, MetaRow> {
  const map = new Map<string, MetaRow>();
  const file = path.join(DATA_DIR, `consolidated-${variant}.dev.jsonl`);
  if (!fs.existsSync(file)) return map;
  const body = fs.readFileSync(file, "utf8");
  for (const line of body.trim().split("\n")) {
    if (!line) continue;
    const row = JSON.parse(line) as AraSegMetaRow;
    map.set(row.doc_id, { doc_id: row.doc_id, genre: row.genre, source: row.source, paragraph_ids: row.paragraph_ids });
  }
  return map;
}

function gitShortSha(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

interface TaskResult {
  variant: Variant;
  rows: AraSegRow[];
  confusions: Confusion[];
  alignStats: { unfoundTokens: number; totalTokens: number; midToken: number; unresolvable: number };
}

async function runTask(variant: Variant, split: string, local: boolean, dataFile?: string): Promise<TaskResult> {
  const rows = await loadRowsAsync(variant, split, local, dataFile);
  const meta = !dataFile && split === "dev" ? loadMeta(variant) : new Map<string, MetaRow>();
  const confusions: Confusion[] = [];
  const alignStats = { unfoundTokens: 0, totalTokens: 0, midToken: 0, unresolvable: 0 };

  for (const row of rows) {
    alignStats.totalTokens += row.tokens.length;
    const alignment = alignTokens(row.text, row.tokens);
    alignStats.unfoundTokens += alignment.unfound;

    const { segments } = segment(row.text, { granularity: "sentence" });
    const stats = predictBoundaries(segments, alignment, row.text, { creditTerminal: true });
    alignStats.midToken += stats.midToken;
    alignStats.unresolvable += stats.unresolvable;

    const gold = goldBoundaries(row.labels);
    const goldClass = new Map<number, string>();
    const paragraphIds = row.paragraph_ids ?? meta.get(row.doc_id)?.paragraph_ids;
    for (const g of gold) {
      goldClass.set(g, classifyBoundary(row, g, paragraphIds));
    }

    let tp = 0;
    for (const p of stats.predicted) if (gold.has(p)) tp++;
    confusions.push({ tp, fp: stats.predicted.size - tp, fn: gold.size - tp });
  }
  return { variant, rows, confusions, alignStats };
}

function predictionString(row: AraSegRow, predicted: Set<number>): string {
  let s = "";
  for (let i = 0; i < row.tokens.length; i++) s += predicted.has(i) ? "1" : "0";
  return s;
}

async function main() {
  const opts = parseArgs();
  const runDir = path.join(RESULTS_DIR, opts.runId);
  fs.mkdirSync(runDir, { recursive: true });

  const summary: string[] = [];
  const dataChecksums: string[] = [];

  for (const variant of opts.tasks) {
    const { rows, confusions, alignStats } = await runTask(variant, opts.split, opts.local, opts.dataFile);

    // Recompute per-doc detail once more for exports (predicted sets, classes, errors).
    const meta = !opts.dataFile && opts.split === "dev" ? loadMeta(variant) : new Map<string, MetaRow>();
    const csvLines: string[] = ["Document ID,Prediction"];
    const errors: unknown[] = [];
    const perDocF1: number[] = [];
    const classRecallAgg = new Map<string, { gold: number; caught: number }>();
    const genreDocs = new Map<string, Confusion[]>();

    for (let d = 0; d < rows.length; d++) {
      const row = rows[d];
      const alignment = alignTokens(row.text, row.tokens);
      const { segments } = segment(row.text, { granularity: "sentence" });
      const stats = predictBoundaries(segments, alignment, row.text, { creditTerminal: true });
      const gold = goldBoundaries(row.labels);
      const paragraphIds = row.paragraph_ids ?? meta.get(row.doc_id)?.paragraph_ids;
      const goldClass = new Map<number, string>();
      for (const g of gold) goldClass.set(g, classifyBoundary(row, g, paragraphIds));

      csvLines.push(`${row.doc_id},${predictionString(row, stats.predicted)}`);

      let tp = 0;
      for (const p of stats.predicted) if (gold.has(p)) tp++;
      const c: Confusion = { tp, fp: stats.predicted.size - tp, fn: gold.size - tp };
      perDocF1.push(aggregate([c]).macroF1); // single-doc macro F1 == per-doc F1

      const rec = perClassRecall(goldClass, gold, stats.predicted);
      for (const r of rec) {
        const agg = classRecallAgg.get(r.cls) ?? { gold: 0, caught: 0 };
        agg.gold += r.goldCount;
        agg.caught += r.caught;
        classRecallAgg.set(r.cls, agg);
      }

      const genre = row.genre ?? meta.get(row.doc_id)?.genre;
      if (genre) {
        const arr = genreDocs.get(genre) ?? [];
        arr.push(c);
        genreDocs.set(genre, arr);
      }

      for (const e of errorEntries(row.doc_id, row.tokens, gold, stats.predicted, goldClass)) {
        errors.push(e);
      }
    }

    const agg = aggregate(confusions);
    const ci = bootstrapMacroF1CI(confusions);

    fs.writeFileSync(path.join(runDir, `predictions-${variant}.csv`), csvLines.join("\n") + "\n", "utf8");
    fs.writeFileSync(path.join(runDir, `seg_errors-${variant}.json`), JSON.stringify({ variant, errors }, null, 2), "utf8");

    const dataFile = opts.dataFile ?? path.join(DATA_DIR, `${variant}.${opts.split}.jsonl`);
    if (fs.existsSync(dataFile)) dataChecksums.push(`${sha256(fs.readFileSync(dataFile, "utf8"))}  ${path.basename(dataFile)}`);

    const intrinsic = {
      variant,
      split: opts.dataFile ? `${opts.split} (data-file: ${path.basename(opts.dataFile)})` : opts.split,
      protocol: {
        metric: "boundary P/R/F1 per document (sklearn binary, zero_division=0); macro = mean over all docs; official scorer: mbzuai-nlp/araseg-shared-task-2026@8f832c29",
        alignment: "char->token owner map (bench/araseg/lib/alignment.ts); document-terminal boundary credited",
        terminalBoundary: "credited (gold marks the final token 1); disable only for protocol experiments",
      },
      macro: {
        precision: agg.macroPrecision,
        recall: agg.macroRecall,
        f1: agg.macroF1,
        f1_bootstrap95: { lower: ci.lower, upper: ci.upper, reps: ci.reps },
      },
      micro: { precision: agg.microPrecision, recall: agg.microRecall, f1: agg.microF1, note: "pooled — NOT comparable to the paper's macro Table 4" },
      counts: { docs: agg.docCount, gold: confusions.reduce((a, c) => a + c.tp + c.fn, 0), predicted: confusions.reduce((a, c) => a + c.tp + c.fp, 0), tp: confusions.reduce((a, c) => a + c.tp, 0) },
      alignment: { ...alignStats, alignmentRate: alignStats.totalTokens > 0 ? 1 - alignStats.unfoundTokens / alignStats.totalTokens : 0 },
      boundaryClasses: Object.fromEntries([...classRecallAgg.entries()].map(([cls, v]) => [cls, { gold: v.gold, caught: v.caught, recall: v.gold > 0 ? v.caught / v.gold : 0 }])),
      perGenre: Object.fromEntries([...genreDocs.entries()].map(([g, docs]) => {
        const a = aggregate(docs);
        return [g, { docs: docs.length, macroF1: a.macroF1 }];
      })),
      perDocF1,
    };
    fs.writeFileSync(path.join(runDir, `seg_intrinsic-${variant}.json`), JSON.stringify(intrinsic, null, 2), "utf8");

    summary.push(
      `${variant.padEnd(9)} macro P=${(agg.macroPrecision * 100).toFixed(2)} R=${(agg.macroRecall * 100).toFixed(2)} F1=${(agg.macroF1 * 100).toFixed(2)} (95% CI ${(ci.lower * 100).toFixed(2)}–${(ci.upper * 100).toFixed(2)}) | micro F1=${(agg.microF1 * 100).toFixed(2)}`
    );
  }

  fs.writeFileSync(path.join(runDir, "data-checksums.txt"), dataChecksums.join("\n") + "\n", "utf8");
  fs.writeFileSync(path.join(runDir, "meta.json"), JSON.stringify({
    runId: opts.runId,
    gitSha: gitShortSha(),
    utcDate: new Date().toISOString(),
    command: `npx tsx bench/araseg/benchmark-araseg.ts ${process.argv.slice(2).join(" ")}`.trim(),
    dataFile: opts.dataFile ?? null,
    nodeVersion: process.version,
    ruleFiles: {
      "src/lib/segmentation/arabic-rules.ts": sha256(fs.readFileSync(path.join(BENCH_DIR, "../../src/lib/segmentation/arabic-rules.ts"), "utf8")),
      "src/lib/segmentation/orchestrator.ts": sha256(fs.readFileSync(path.join(BENCH_DIR, "../../src/lib/segmentation/orchestrator.ts"), "utf8")),
    },
  }, null, 2), "utf8");

  // Manifest: sha256 of every artifact in the run directory.
  const manifest: Record<string, string> = {};
  for (const f of fs.readdirSync(runDir)) {
    if (f === "manifest.json") continue;
    manifest[f] = sha256(fs.readFileSync(path.join(runDir, f), "utf8"));
  }
  fs.writeFileSync(path.join(runDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

  console.log("\n══ RDAT AraSeg benchmark (protocol-compliant) ══");
  for (const line of summary) console.log("  " + line);
  console.log(`\nRun frozen in: bench/araseg/results/${opts.runId}/ (manifest.json has per-file sha256)`);
  console.log("Next: score the exported predictions-*.csv with the official scorer:");
  console.log("  python3 bench/araseg/python/run_official_eval.py --run " + opts.runId + ` --split ${opts.split}`);
}

main().catch((e) => {
  console.error("Benchmark failed:", e);
  process.exit(1);
});
