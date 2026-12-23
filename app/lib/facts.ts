/** Plain code writes every fact the note may use. M1 only turns them into sentences. */
import { flagsOf } from "./flags";
import { difficulty, results } from "./flow";
import { longDay } from "./format";
import { instrument, ITEM9, itemName, optionLabel, OPTIONS } from "./instruments";
import type { Fact, Screening } from "./types";
import { trends } from "./trend";
import { entriesOf } from "./typed";

/** Longer typed texts are named in the note and kept in full next to it. */
export const MAX_QUOTE = 300;
export const NOT_A_DIAGNOSIS = "These are screening questionnaires. They do not make a diagnosis.";

/** One line, straight quotes, so a quote can be compared word for word. */
export function quoteText(text: string): string {
  return text.replace(/\s+/g, " ").replace(/[\u201c\u201d"]/g, "'").replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, "-").trim();
}

export function buildFacts(s: Screening): Fact[] {
  const out: Array<Omit<Fact, "id">> = [];
  const all = results(s);
  out.push({ kind: "date", text: `Screening on ${longDay(s.date)}: ${all.map((r) => r.name).join(" and ")}, ${s.answers.length ? "answered by the patient on a screen" : "set up for the patient on a screen. No question was answered"}.`, must: [longDay(s.date), ...all.map((r) => r.name)] });

  for (const r of all) {
    const name = r.name;
    const add = (kind: Fact["kind"], text: string, must: string[]) => out.push({ kind, instrument: r.key, text, must });
    if (r.total !== null && r.form === "full") {
      add("total", `${name} total is ${r.total} of ${r.outOf}, in the published ${r.band!.label} band.`, [name, `${r.total} of ${r.outOf}`, r.band!.label]);
    } else if (r.total !== null) {
      add("short", `${name} score is ${r.total} of ${r.outOf}. The full ${instrument(r.key).name} was not asked.`, [name, `${r.total} of ${r.outOf}`, `The full ${instrument(r.key).name} was not asked`]);
      if (r.key === "phq9") add("not_asked", "PHQ-9 item 9 (thoughts of being better off dead or of self-harm) was not asked.", ["PHQ-9 item 9", "better off dead or of self-harm", "was not asked"]);
    } else {
      add("partial", `${name} is incomplete: ${r.answered} of ${r.items.length} questions have an answer. There is no final total. The total could be ${r.min} to ${r.max}.`, [name, "incomplete", `${r.answered} of ${r.items.length}`, "no final total", `${r.min} to ${r.max}`]);
    }
    for (const o of [...OPTIONS].reverse()) {
      const group = r.items.filter((x) => x.value === o.value && x.item.id !== ITEM9);
      if (!group.length) continue;
      const list = group.map((x) => `${x.item.n} (${x.item.short})`);
      add("items", `${name} answered "${o.label}": item${group.length > 1 ? "s" : ""} ${list.join(", ")}.`, [name, `"${o.label}"`, ...list]);
    }
    const nine = r.items.find((x) => x.item.id === ITEM9);
    if (nine && typeof nine.value === "number") {
      add("item9", `PHQ-9 item 9 (thoughts of being better off dead or of self-harm) answered "${optionLabel(ITEM9, nine.value)}".`, ["PHQ-9 item 9", "better off dead or of self-harm", `"${optionLabel(ITEM9, nine.value)}"`]);
    }
    if (nine) {
      const taps = s.answers.filter((a) => a.item === ITEM9);
      const highest = Math.max(0, ...taps.map((a) => a.value ?? 0));
      const now = optionLabel(ITEM9, nine.value);
      const at = (label: string) => add("item9_changed", `PHQ-9 item 9 was answered "${label}" at one point and later changed to "${now}".`, ["PHQ-9 item 9", `answered "${label}" at one point`, `later changed to "${now}"`]);
      if (highest > (nine.value ?? 0)) at(optionLabel(ITEM9, highest));
      if (typeof nine.value === "number" && taps.some((a) => a.value === null)) at(optionLabel(ITEM9, null));
    }
    if (r.declined.length) add("declined", `${name} "Prefer not to answer": item${r.declined.length > 1 ? "s" : ""} ${r.declined.map((i) => `${i.n} (${i.short})`).join(", ")}.`, [name, '"Prefer not to answer"', ...r.declined.map((i) => `${i.n} (${i.short})`)]);
    if (r.notReached.length) add("declined", `${name} not reached: item${r.notReached.length > 1 ? "s" : ""} ${r.notReached.map((i) => `${i.n} (${i.short})`).join(", ")}.`, [name, "not reached", ...r.notReached.map((i) => `${i.n} (${i.short})`)]);
    const t = trends(s).find((x) => x.key === r.key);
    if (t) add("trend", `${name} total was ${t.before} on ${longDay(t.beforeDate)} and is ${t.now} on ${longDay(t.nowDate)}, ${t.words}.`, [name, `${t.before} on ${longDay(t.beforeDate)}`, `${t.now} on ${longDay(t.nowDate)}`, t.words]);
  }

  const d = difficulty(s);
  if (d !== undefined) {
    out.push({ kind: "difficulty", text: `Difficulty with work, home or other people answered "${optionLabel("difficulty", d)}" (not scored).`, must: ["difficulty", `"${optionLabel("difficulty", d)}"`, "not scored"] });
  }

  // One line for each text box, with its latest words, and one for earlier words that raised an urgent flag.
  const urgent = new Set(flagsOf(s).filter((f) => f.kind === "text").map((f) => f.typed));
  for (const t of entriesOf(s.typed).flatMap((e) => [...e.earlier.filter((x) => urgent.has(x.id)), e.last])) {
    const on = itemName(t.item);
    const later = entriesOf(s.typed).some((e) => e.earlier.includes(t)) ? " The patient changed these words later." : "";
    const flag = `${later}${urgent.has(t.id) ? " This text raised an urgent safety flag." : ""}`;
    const unsent = t.draft ? " The patient typed this but did not send it." : "";
    const must = [on, ...(unsent ? ["typed this but did not send it"] : []), ...(later ? ["changed these words later"] : []), ...(urgent.has(t.id) ? ["urgent safety flag"] : [])];
    const quote = quoteText(t.text);
    if (quote.length > MAX_QUOTE) out.push({ kind: "words", text: `A long text typed on ${on} is kept in full with this screening.${unsent}${flag}`, must: [...must, "kept in full"] });
    else out.push({ kind: "words", text: `The patient typed on ${on}: "${quote}".${unsent}${flag}`, must: [...must, `"${quote}"`], quote });
  }

  for (const f of flagsOf(s)) {
    if (f.kind === "item9" && !out.some((x) => x.kind === "flag" && x.text.includes('above "Not at all"'))) {
      const counted = s.answers.some((a) => a.item === ITEM9 && a.value);
      if (!counted) {
        out.push({ kind: "flag", instrument: "phq9", text: 'Urgent safety flag: PHQ-9 item 9 was above "Not at all" in an answer that is not in the score.', must: ["urgent safety flag", "PHQ-9 item 9", 'was above "Not at all"', "not in the score"] });
        continue;
      }
      const is = f.title.includes(" is above ") ? "is" : "was";
      out.push({ kind: "flag", instrument: "phq9", text: `Urgent safety flag: PHQ-9 item 9 ${is} above "Not at all".`, must: ["urgent safety flag", "PHQ-9 item 9", `${is} above "Not at all"`] });
    }
    if (f.kind === "item9_unanswered" && !out.some((x) => x.kind === "flag" && x.text.includes("has no answer"))) {
      const open = !results(s).some((r) => r.items.some((x) => x.item.id === ITEM9 && typeof x.value === "number"));
      if (open) out.push({ kind: "flag", instrument: "phq9", text: s.uncounted?.length ? "PHQ-9 item 9 has no answer in the score, so a person has to ask it." : "PHQ-9 item 9 has no answer, so a person has to ask it.", must: ["PHQ-9 item 9 has no answer", "a person has to ask"] });
    }
  }
  return out.map((f, i) => ({ ...f, id: `F${i + 1}` }));
}

/** Changes when an answer, a typed text or a flag changes. Handling a flag does not change it. */
export function basisOf(s: Screening): string {
  return JSON.stringify([s.answers.length, s.typed.map((t) => [t.id, t.text.length, t.draft === true]), flagsOf(s, 0).map((f) => f.id).sort()]);
}

/** The facts a signed note must hold: item 9 (answered, changed, declined, not reached or not asked) and every urgent flag. */
export function isSafetyFact(f: Fact): boolean {
  if (["item9", "item9_changed", "not_asked", "flag"].includes(f.kind)) return true;
  if (f.kind === "declined") return f.instrument === "phq9" && f.must.some((m) => m.startsWith("9 ("));
  return f.kind === "words" && f.must.includes("urgent safety flag");
}

/** Plain code's own note: the facts as they are. */
export function codeSentences(facts: Fact[]) {
  return facts.map((f) => ({ text: f.text, facts: [f.id] }));
}
