/**
 * AraSeg benchmark — HuggingFace datasets-server paging fetch.
 *
 * Data discipline (ported from CorpusMind):
 *   - Data is FETCHED at benchmark time and written to bench/araseg/data/
 *     as JSONL with SHA-256 checksums; it is NEVER committed to this
 *     repository (CC-BY-SA-4.0 with BAREC-derived portions — see
 *     bench/araseg/README.md for the license notes).
 *   - The `--local` mode reads only the pinned JSONL snapshots, so CI
 *     never touches the network.
 */

import { HF_ROWS_ENDPOINT } from "./types";
import type { AraSegRow } from "./types";

interface RowsResponse {
  rows?: Array<{ row: AraSegRow & Record<string, unknown> }>;
  num_rows_total?: number;
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

/** GET with 429/503 backoff — the datasets-server rate-limits aggressively. */
export async function fetchRowsJson(url: string): Promise<RowsResponse> {
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(url);
    if (resp.ok) return (await resp.json()) as RowsResponse;
    if ((resp.status === 429 || resp.status === 503) && attempt < 5) {
      const waitMs = 30000 * (attempt + 1);
      console.log(`  HTTP ${resp.status} — backing off ${waitMs / 1000}s (attempt ${attempt + 1}/5)`);
      await sleep(waitMs);
      continue;
    }
    throw new Error(`HTTP ${resp.status} fetching ${url}`);
  }
}

/** Fetch one dataset/config/split through the datasets-server /rows API. */
export async function fetchSplit(
  dataset: string,
  config: string,
  split: string
): Promise<AraSegRow[]> {
  const all: AraSegRow[] = [];
  const pageSize = 100;
  let offset = 0;
  for (;;) {
    const url = `${HF_ROWS_ENDPOINT}?dataset=${encodeURIComponent(dataset)}&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}&offset=${offset}&length=${pageSize}`;
    const data = await fetchRowsJson(url);
    const rows = data.rows ?? [];
    for (const r of rows) {
      all.push({
        doc_id: String(r.row.doc_id),
        tokens: r.row.tokens as string[],
        labels: r.row.labels as number[],
        text: String(r.row.text),
        label_str: String(r.row.label_str ?? ""),
      });
    }
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

/**
 * Fetch one dataset/config/split keeping ALL columns (genre,
 * paragraph_ids, ...) — used for the consolidated repo's full train
 * split (the shared-task repos ship only a 174-doc train sample).
 */
export async function fetchSplitFull(
  dataset: string,
  config: string,
  split: string
): Promise<AraSegRow[]> {
  const all: AraSegRow[] = [];
  const pageSize = 100;
  let offset = 0;
  for (;;) {
    const url = `${HF_ROWS_ENDPOINT}?dataset=${encodeURIComponent(dataset)}&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}&offset=${offset}&length=${pageSize}`;
    const data = await fetchRowsJson(url);
    const rows = data.rows ?? [];
    for (const r of rows) {
      const row = r.row as AraSegRow & Record<string, unknown>;
      all.push({
        doc_id: String(row.doc_id),
        tokens: row.tokens as string[],
        labels: row.labels as number[],
        text: String(row.text),
        label_str: String(row.label_str ?? ""),
        genre: row.genre !== undefined ? String(row.genre) : undefined,
        paragraph_ids: Array.isArray(row.paragraph_ids) ? (row.paragraph_ids as number[]) : undefined,
      });
    }
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}
