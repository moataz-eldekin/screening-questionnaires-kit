/** Scores, bands, incomplete forms and the difficulty question. No Sully call, no key. */
import { readFileSync } from "node:fs";
import { currentItem, difficulty, results, steps } from "../lib/flow";
import { DIFFICULTY, INSTRUMENTS, ITEM9, OPTIONS } from "../lib/instruments";
import { bandFor, scoreItems } from "../lib/score";
import type { InstrumentKey, Screening } from "../lib/types";
import { changeWords } from "../lib/trend";
import { done, ok, same } from "./util";

// Written by hand from the published manual, not read from the config.
const BANDS: Record<InstrumentKey, string[]> = {
  phq9: [...Array(5).fill("None-minimal"), ...Array(5).fill("Mild"), ...Array(5).fill("Moderate"), ...Array(5).fill("Moderately severe"), ...Array(8).fill("Severe")],
  gad7: [...Array(5).fill("Minimal"), ...Array(5).fill("Mild"), ...Array(5).fill("Moderate"), ...Array(7).fill("Severe")],
};
same(BANDS.phq9.length, 28, "PHQ-9 totals");
same(BANDS.gad7.length, 22, "GAD-7 totals");

/** Answers that add up to a total, spread in different ways. */
function spread(n: number, total: number, from: number): number[] {
  const v = Array(n).fill(0);
  for (let left = total, i = from; left > 0; i++) {
    if (v[i % n] < 3) {
      v[i % n]++;
      left--;
    }
  }
  return v;
}
for (const ins of INSTRUMENTS) {
  same(ins.items.length, ins.key === "phq9" ? 9 : 7, `${ins.name} items`);
  same(ins.max, ins.items.length * 3, `${ins.name} maximum`);
  BANDS[ins.key].forEach((band, total) => {
    same(bandFor(ins.key, total).label, band, `${ins.name} band for ${total}`);
    for (const from of [0, 3, 5]) {
      const v = spread(ins.items.length, total, from);
      const r = scoreItems(ins.key, "full", new Map(ins.items.map((x, i) => [x.id, v[i]])));
      same([r.total, r.band?.label, r.min, r.max], [total, band, total, total], `${ins.name} ${v.join("")}`);
      // Take any one answer away: no total, and the range holds the true total.
      for (let i = 0; i < ins.items.length; i++) {
        const m = new Map<string, number | null | undefined>(ins.items.map((x, j) => [x.id, v[j]]));
        for (const gone of [null, undefined]) {
          m.set(ins.items[i].id, gone);
          const part = scoreItems(ins.key, "full", m);
          ok(part.total === null && part.band === null && part.min === total - v[i] && part.max === part.min + 3 && part.possible.some((b) => b.label === band), `${ins.name} without item ${i + 1}`);
        }
      }
    }
  });
  let threw = 0;
  for (const bad of [-1, ins.max + 1, 2.5 + ins.max]) try { bandFor(ins.key, bad); } catch { threw++; }
  same(threw, 3, `${ins.name} refuses totals out of range`);
}
const none = scoreItems("phq9", "full", new Map());
same([none.total, none.min, none.max, none.possible.length], [null, 0, 27, 5], "nothing answered");
same(OPTIONS.map((o) => `${o.value} ${o.label}`), ["0 Not at all", "1 Several days", "2 More than half the days", "3 Nearly every day"], "published options");
same(INSTRUMENTS[0].items[8].id, ITEM9, "item 9");
ok(INSTRUMENTS[0].items[8].text === "Thoughts that you would be better off dead or of hurting yourself in some way", "item 9 wording");

// Flow
const s = (instruments: InstrumentKey[], shortFirst: boolean, taps: Array<number | null>, ids?: string[]): Screening => {
  const x = { plan: { instruments, shortFirst }, answers: [], typed: [], resolutions: {}, calmSeen: [], state: "open" } as unknown as Screening;
  taps.forEach((value, i) => x.answers.push({ id: String(i), item: ids?.[i] ?? currentItem(x)!, value, at: "2026-12-14T10:00:00Z" }));
  return x;
};
same(steps(s(["phq9"], false, [])).length, 9, "PHQ-9 has nine questions");
ok(steps(s(["phq9"], false, [1])).includes(DIFFICULTY.id), "difficulty is asked once a problem is checked off");
ok(!steps(s(["phq9"], false, Array(9).fill(0))).includes(DIFFICULTY.id), "difficulty is not asked when nothing is checked off");
ok(!steps(s(["gad7"], false, Array(7).fill(3))).includes(DIFFICULTY.id), "the published GAD-7 has no difficulty question");
for (let a = 0; a <= 3; a++)
  for (let b = 0; b <= 3; b++) {
    const x = s(["phq9"], true, [a, b]);
    same(results(x)[0].form, a + b >= 3 ? "full" : "short", `PHQ-2 ${a} and ${b}`);
    same(currentItem(x), a + b >= 3 ? "phq9-3" : null, `after PHQ-2 ${a} and ${b}`);
    same(results(s(["gad7"], true, [a, b]))[0].name, a + b >= 3 ? "GAD-7" : "GAD-2", `GAD-2 ${a} and ${b}`);
  }
same(currentItem(s(["phq9"], true, [0, null])), "phq9-3", "a declined short question asks the full form");
same(difficulty(s(["phq9"], false, [1, 0, 0, 0, 0, 0, 0, 0, 0, 2])), 2, "difficulty is kept");
same(results(s(["phq9"], false, [1, 0, 0, 0, 0, 0, 0, 0, 0, 3]))[0].total, 1, "difficulty is not scored");
same(results(s(["phq9"], false, [1, 1, 1, 3], ["phq9-1", "phq9-2", "phq9-3", "phq9-1"]))[0].min, 5, "the last tap counts");
same([changeWords(0), changeWords(1), changeWords(-4)], ["no change in points", "up 1 point", "down 4 points"], "change in points");

const cfg = readFileSync("config/instruments.json", "utf8");
ok(!/[\u2013\u2014]/.test(cfg), "no long dashes in the config");
done("scoring");
