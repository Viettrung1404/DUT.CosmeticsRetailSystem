import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { hash } from "./policy-source";
export const localRevision =
  "bge-m3@5617a9f61b028005a4858fdac845db406aefb181+reranker-base@2cfc18c9415c912f9d8155881c133215df768a70:v1";
type Cache = {
  revision: string;
  rows: Record<string, Record<string, number[]>>;
};
export function loadLocalScores(): Cache | undefined {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.AGENT_RAG_LOCAL !== "1"
  )
    return;
  try {
    return JSON.parse(
      readFileSync(
        resolve(process.cwd(), "../.tmp/agent-main/bge-local.json"),
        "utf8",
      ),
    );
  } catch {
    return;
  }
}
export function localScores(
  cache: Cache | undefined,
  q: string,
  keys: string[],
  slot: 0 | 1,
) {
  if (cache?.revision !== localRevision || !keys.length) return;
  const row = cache.rows?.[hash(q)];
  if (!row) return;
  const scores = keys.map((k) => row[k]?.[slot]);
  if (
    scores.every(
      (s) => Number.isFinite(s) && (slot !== 0 || Math.abs(s) <= 1.001),
    )
  )
    return scores;
}
