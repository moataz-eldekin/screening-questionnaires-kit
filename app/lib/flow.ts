/**
 * Which question comes next. Plain code only.
 *   - published order, one at a time; the next question is always the first one with no tap
 *   - the short step (PHQ-2 or GAD-2) moves on to the full form at 3 or more, when either answer was
 *     declined, or, for the PHQ, when anything the patient typed before the end raised a flag
 *   - the difficulty question follows a full PHQ-9 with any problem checked off
 */
import { DIFFICULTY, instrument } from "./instruments";
import { asksFull } from "./typed";
import { latest, scoreItems, type Result } from "./score";
import type { InstrumentKey, Screening } from "./types";

type Live = Pick<Screening, "plan" | "answers" | "typed">;

export function needsFull(s: Live, key: InstrumentKey): boolean {
  if (!s.plan.shortFirst) return true;
  const ins = instrument(key);
  const last = latest(s.answers);
  // Once a later question was answered, the full form stays, even if an early answer changes.
  if (ins.items.slice(ins.short.items).some((i) => last.has(i.id))) return true;
  if (key === "phq9" && s.typed.some(asksFull)) return true;
  const first = ins.items.slice(0, ins.short.items).map((i) => last.get(i.id));
  if (first.some((a) => a === undefined)) return false;
  if (first.some((a) => a!.value === null)) return true;
  return first.reduce((n, a) => n + a!.value!, 0) >= ins.short.cutoff;
}

/** Every question to ask, in order, as far as the answers so far decide it. */
export function steps(s: Live): string[] {
  const last = latest(s.answers);
  const out: string[] = [];
  for (const key of ["phq9", "gad7"] as InstrumentKey[]) {
    if (!s.plan.instruments.includes(key)) continue;
    const ins = instrument(key);
    const full = needsFull(s, key);
    out.push(...ins.items.slice(0, full ? undefined : ins.short.items).map((i) => i.id));
    if (full && ins.difficulty && ins.items.some((i) => (last.get(i.id)?.value ?? 0) > 0)) out.push(DIFFICULTY.id);
  }
  return out;
}

/** The question the patient is on, or null when all are answered or declined. */
export function currentItem(s: Live): string | null {
  const last = latest(s.answers);
  return steps(s).find((id) => !last.has(id)) ?? null;
}

export function results(s: Live): Result[] {
  const last = latest(s.answers);
  const values = new Map([...last].map(([k, a]) => [k, a.value]));
  return s.plan.instruments.map((key) => scoreItems(key, needsFull(s, key) ? "full" : "short", values));
}

/** The difficulty answer: a value, null (declined) or undefined (not asked or not reached). */
export function difficulty(s: Live): number | null | undefined {
  return steps(s).includes(DIFFICULTY.id) ? latest(s.answers).get(DIFFICULTY.id)?.value : undefined;
}

/** Questions where the patient tapped something other than the answer M1 suggested from their words. */
export function mismatches(s: Live) {
  return [...latest(s.answers).values()].filter((a) => a.suggested !== undefined && a.value !== null && a.value !== a.suggested);
}
