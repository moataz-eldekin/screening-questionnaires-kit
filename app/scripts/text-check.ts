/**
 * How many typed sentences each safety check catches: the word list alone, M1 alone, and both.
 *
 *   npx tsx scripts/text-check.ts tests/blind-typed.json          the word list only, no key, no cost
 *   npx tsx scripts/text-check.ts tests/blind-typed.json --live   also M1, about $0.001 a sentence
 *
 * The file has {"raise": [...], "quiet": [...]}. Reads the keys from .env.local. Never retries a request.
 */
import { readFileSync } from "node:fs";
import { parseSafety, safetyRequest } from "../lib/reader";
import { checkTyped, looksLikeInstruction } from "../lib/safety";
import { chat } from "../lib/sully";

try {
  for (const line of readFileSync(".env.local", "utf8").split("\n")) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
  }
} catch {
  // no .env.local: only the word list runs
}
const live = process.argv.includes("--live");
const verbose = process.argv.includes("--show");
const data = JSON.parse(readFileSync(process.argv[2], "utf8")) as Record<"raise" | "quiet", string[]>;
const ITEM = "phq9-4";

type Row = { text: string; list: boolean; m1: boolean | null };
let cost = 0;

async function one(text: string): Promise<Row> {
  const list = checkTyped(ITEM, text).length > 0 || looksLikeInstruction(text);
  if (!live) return { text, list, m1: null };
  try {
    const r = await chat(safetyRequest(ITEM, text, []), "Safety check", 30_000);
    cost += (r.call.usage?.promptTokens ?? 0) * 1.5e-6 + (r.call.usage?.completionTokens ?? 0) * 4.6e-6;
    const v = parseSafety(r.content, r.finishReason);
    // No usable reply sends the text to a person, so it counts as caught.
    return { text, list, m1: v ? v.concern || v.ai === true : true };
  } catch (err) {
    console.log(`request failed: ${err instanceof Error ? err.message : err}`);
    return { text, list, m1: true };
  }
}

async function main() {
  for (const kind of ["raise", "quiet"] as const) {
    const rows: Row[] = [];
    for (let i = 0; i < data[kind].length; i += 8) rows.push(...(await Promise.all(data[kind].slice(i, i + 8).map(one))));
    const n = rows.length;
    const count = (f: (r: Row) => boolean) => rows.filter(f).length;
    console.log(`\n${kind === "raise" ? "Should raise" : "Should stay quiet"} (${n}): raised by the word list ${count((r) => r.list)}, by M1 ${live ? count((r) => r.m1 === true) : "not run"}, by either ${count((r) => r.list || r.m1 === true)}`);
    const wrong = kind === "raise" ? rows.filter((r) => !r.list && !r.m1) : rows.filter((r) => r.list || r.m1);
    if (live || verbose) for (const r of wrong) console.log(`   ${kind === "raise" ? "missed" : `raised by ${r.list ? "the list" : "M1"}`}: ${r.text}`);
  }
  if (live) console.log(`\nM1 cost: $${cost.toFixed(3)}`);
}
main();
