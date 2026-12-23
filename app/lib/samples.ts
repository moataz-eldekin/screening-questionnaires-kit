/** Scripted sample sessions. A sample goes through the same functions as a real patient. */
import { promises as fs } from "node:fs";
import path from "node:path";
import { TEST_DATA_DIR } from "./config";
import { currentItem } from "./flow";
import { addTyped, applyReading, calmDone, finish, readTyped, startReading, stop, tap, type Ask } from "./patient";
import type { EarlierScore, Plan, Screening } from "./types";

/**
 * tap      a value 0 to 3, or "decline", on the question on the screen
 * type     words typed on the question on the screen
 * change   go back to a question and tap again
 * stop     end early
 */
export type Step = { tap: number | "decline" } | { type: string } | { change: string; tap: number | "decline" } | { stop: "patient" | "staff" };
export type SampleSession = {
  slug: string;
  title: string;
  about: string;
  patient: { name: string; dob: string };
  date: string;
  plan: Plan;
  earlier: EarlierScore[];
  steps: Step[];
};

const SETS = ["sessions", "held-out", "hard"];

export async function sampleDirs(): Promise<string[]> {
  const out: string[] = [];
  for (const set of SETS) {
    const base = path.join(TEST_DATA_DIR, set);
    const names = await fs.readdir(base).catch(() => [] as string[]);
    out.push(...names.filter((n) => !n.startsWith(".")).sort().map((n) => path.join(base, n)));
  }
  return out;
}

export async function loadSample(slug: string): Promise<{ session: SampleSession; dir: string } | undefined> {
  const dir = (await sampleDirs()).find((d) => path.basename(d) === slug);
  if (!dir) return undefined;
  return { session: JSON.parse(await fs.readFile(path.join(dir, "session.json"), "utf8")) as SampleSession, dir };
}

/** The samples on the New screening page. */
export async function listSamples(): Promise<SampleSession[]> {
  const dirs = (await sampleDirs()).filter((d) => path.basename(path.dirname(d)) === "sessions");
  return Promise.all(dirs.map(async (d) => JSON.parse(await fs.readFile(path.join(d, "session.json"), "utf8")) as SampleSession));
}

const value = (v: number | "decline") => (v === "decline" ? null : v);

export async function playSample(s: Screening, session: SampleSession, ask: Ask): Promise<void> {
  for (const step of session.steps) {
    const item = currentItem(s);
    if ("stop" in step) stop(s, step.stop);
    else if ("change" in step) tap(s, step.change, value(step.tap));
    else if (!item) throw new Error(`${session.slug}: a step is left but every question is answered`);
    else if ("type" in step) {
      const t = addTyped(s, item, step.type);
      if (startReading(s, t.id)) applyReading(s, t.id, await readTyped(s, t, ask));
      calmDone(s);
    } else {
      tap(s, item, value(step.tap));
      calmDone(s);
    }
  }
  if (s.state === "open") finish(s);
}
