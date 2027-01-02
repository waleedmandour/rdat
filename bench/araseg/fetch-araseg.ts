/**
 * Fetch AraSeg shared-task splits and checksum-pin them locally.
 *
 * Usage:
 *   npx tsx bench/araseg/fetch-araseg.ts                       # dev × 4 variants + consolidated dev metadata
 *   npx tsx bench/araseg/fetch-araseg.ts --splits train,dev    # full fetch (Phase 4 error budget)
 *   npx tsx bench/araseg/fetch-araseg.ts --variants PA --splits dev
 *   npx tsx bench/araseg/fetch-araseg.ts --force               # overwrite existing pinned files
 *
 * Output: bench/araseg/data/<variant>.<split>.jsonl (+ .meta.jsonl for
 * the consolidated repo) and bench/araseg/data/SHA256SUMS.txt.
 * Data is never committed — see .gitignore and README (CC-BY-SA-4.0,
 * BAREC-derived portions; no redistribution).
 */

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { VARIANTS, SHARED_TASK_DATASET, CONSOLIDATED_DATASET, type Variant } from "./lib/types";
import { fetchSplit, fetchSplitFull } from "./lib/hf";

const DATA_DIR = path.resolve(import.meta.dirname, "data");

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const getFlag = (name: string, fallback: string): string => {
    const i = args.indexOf(name);
    return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
  };
  const variants = getFlag("--variants", VARIANTS.join(",")).split(",") as Variant[];
  const splits = getFlag("--splits", "dev").split(",");
  const includeMeta = !args.includes("--no-meta");
  // Full rows (tokens/labels/text + genre/paragraph_ids) from the
  // consolidated repo — the shared-task repos ship only a 174-doc train
  // sample; the full train (~1.7k docs/variant) lives in MBZUAI/AraSEG.
  const consolidatedFull = args.includes("--consolidated-full");

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const sums: string[] = [];

  for (const variant of variants) {
    if (!VARIANTS.includes(variant)) throw new Error(`Unknown variant: ${variant}`);
    const dataset = SHARED_TASK_DATASET[variant];
    for (const split of splits) {
      const outFile = path.join(DATA_DIR, `${variant}.${split}.jsonl`);
      if (fs.existsSync(outFile) && !force) {
        console.log(`✓ exists, skipping (use --force to refetch): ${outFile}`);
        const existing = fs.readFileSync(outFile, "utf8");
        sums.push(`${createHash("sha256").update(existing).digest("hex")}  ${path.basename(outFile)}`);
        continue;
      }
      console.log(`⇣ fetching ${dataset} [${split}] ...`);
      const rows = await fetchSplit(dataset, "default", split);
      console.log(`  got ${rows.length} documents`);
      const body = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
      fs.writeFileSync(outFile, body, "utf8");
      sums.push(`${createHash("sha256").update(body).digest("hex")}  ${path.basename(outFile)}`);
    }

    if (consolidatedFull) {
      for (const split of splits) {
        const fullFile = path.join(DATA_DIR, `consolidated-full-${variant}.${split}.jsonl`);
        if (fs.existsSync(fullFile) && !force) {
          console.log(`✓ exists, skipping: ${fullFile}`);
          const existing = fs.readFileSync(fullFile, "utf8");
          sums.push(`${createHash("sha256").update(existing).digest("hex")}  ${path.basename(fullFile)}`);
          continue;
        }
        console.log(`⇣ fetching FULL consolidated rows ${CONSOLIDATED_DATASET} config=${variant} [${split}] ...`);
        const fullRows = await fetchSplitFull(CONSOLIDATED_DATASET, variant, split);
        console.log(`  got ${fullRows.length} documents`);
        const fullBody = fullRows.map((r) => JSON.stringify(r)).join("\n") + "\n";
        fs.writeFileSync(fullFile, fullBody, "utf8");
        sums.push(`${createHash("sha256").update(fullBody).digest("hex")}  ${path.basename(fullFile)}`);
      }
    }

    if (includeMeta) {
      for (const split of splits) {
        const metaFile = path.join(DATA_DIR, `consolidated-${variant}.${split}.jsonl`);
        if (fs.existsSync(metaFile) && !force) {
          console.log(`✓ exists, skipping: ${metaFile}`);
          const existing = fs.readFileSync(metaFile, "utf8");
          sums.push(`${createHash("sha256").update(existing).digest("hex")}  ${path.basename(metaFile)}`);
          continue;
        }
        console.log(`⇣ fetching consolidated ${CONSOLIDATED_DATASET} config=${variant} [${split}] (genre/paragraph metadata) ...`);
        const firstResp = await fetch(
          `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(CONSOLIDATED_DATASET)}&config=${encodeURIComponent(variant)}&split=${encodeURIComponent(split)}&offset=0&length=100`
        );
        if (!firstResp.ok) throw new Error(`HTTP ${firstResp.status} on consolidated ${variant}/${split}`);
        const first = (await firstResp.json()) as { num_rows_total?: number };
        const total = first.num_rows_total ?? 0;
        const metaRows: string[] = [];
        for (let offset = 0; offset < total; offset += 100) {
          const r2 = await fetch(
            `https://datasets-server.huggingface.co/rows?dataset=${encodeURIComponent(CONSOLIDATED_DATASET)}&config=${encodeURIComponent(variant)}&split=${encodeURIComponent(split)}&offset=${offset}&length=100`
          );
          if (!r2.ok) throw new Error(`HTTP ${r2.status} on consolidated ${variant}/${split} offset ${offset}`);
          const d2 = (await r2.json()) as { rows?: Array<{ row: Record<string, unknown> }> };
          for (const item of d2.rows ?? []) {
            const row = item.row;
            metaRows.push(JSON.stringify({
              doc_id: row.doc_id,
              genre: row.genre,
              source: row.source,
              doc_name: row.doc_name,
              paragraph_ids: row.paragraph_ids,
            }));
          }
        }
        const body = metaRows.join("\n") + "\n";
        fs.writeFileSync(metaFile, body, "utf8");
        sums.push(`${createHash("sha256").update(body).digest("hex")}  ${path.basename(metaFile)}`);
        console.log(`  got ${metaRows.length} metadata rows`);
      }
    }
  }

  fs.writeFileSync(path.join(DATA_DIR, "SHA256SUMS.txt"), sums.join("\n") + "\n", "utf8");
  console.log(`\nWrote ${sums.length} checksums to data/SHA256SUMS.txt`);
  console.log("NOTE: data files are local-only (never commit). Verify with:");
  console.log("  (cd bench/araseg/data && sha256sum -c SHA256SUMS.txt)");
}

main().catch((e) => {
  console.error("Fetch failed:", e);
  process.exit(1);
});
