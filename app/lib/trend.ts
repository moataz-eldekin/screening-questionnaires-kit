/** Earlier totals of the same questionnaire, next to today's. The change is stated in points and nothing else. */
import { results } from "./flow";
import type { InstrumentKey, Screening } from "./types";

export type Trend = { key: InstrumentKey; before: number; beforeDate: string; now: number; nowDate: string; change: number; words: string };

export function changeWords(change: number): string {
  if (change === 0) return "no change in points";
  return `${change > 0 ? "up" : "down"} ${Math.abs(change)} ${Math.abs(change) === 1 ? "point" : "points"}`;
}

/** Only complete totals of the full form are compared, and only with the newest earlier one. */
export function trends(s: Screening): Trend[] {
  return results(s).flatMap((r) => {
    if (r.total === null || r.form !== "full") return [];
    const last = history(s, r.key).pop();
    if (!last) return [];
    const change = r.total - last.total;
    return [{ key: r.key, before: last.total, beforeDate: last.date, now: r.total, nowDate: s.date, change, words: changeWords(change) }];
  });
}

/** Earlier totals, oldest first. */
export function history(s: Screening, key: InstrumentKey) {
  return s.earlier.filter((e) => e.instrument === key && e.date < s.date).sort((a, b) => a.date.localeCompare(b.date));
}

/** Complete totals from this provider's earlier screenings of the same patient: same name and same date of birth. */
export function earlierFromStore(all: Screening[], who: { providerId: string; name: string; dob?: string; date: string }) {
  if (!who.dob) return [];
  const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
  return all
    .filter((s) => s.provider.id === who.providerId && s.state !== "open" && s.date < who.date && s.patient.dob === who.dob && same(s.patient.name, who.name))
    .flatMap((s) => results(s).flatMap((r) => (r.total !== null && r.form === "full" ? [{ instrument: r.key, date: s.date, total: r.total, from: "app" as const }] : [])));
}
