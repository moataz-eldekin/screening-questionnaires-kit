/** The note checks, in both directions. No Sully call, no key. */
import { buildFacts, codeSentences } from "../lib/facts";
import { flagsOf } from "../lib/flags";
import { currentItem } from "../lib/flow";
import { checkNote, editWarnings, signBlockers, writeNote } from "../lib/note";
import { addTyped, applyReading, finish, tap } from "../lib/patient";
import type { CheckId, Fact, NoteSentence, Screening } from "../lib/types";
import { fake, make } from "./make";
import { done, ok, same } from "./util";

function filled(taps: Array<number | null>, plan = {}, earlier: Screening["earlier"] = []): Screening {
  const s = make(plan, earlier);
  taps.forEach((v) => tap(s, currentItem(s)!, v));
  if (!currentItem(s)) finish(s);
  return s;
}
const one = filled([1, 2, 3, 1, 0, 0, 1, 0, 1, 1], {}, [{ instrument: "phq9", date: "2026-10-01", total: 14 }]);
const facts = buildFacts(one);
const base = codeSentences(facts);
const id = (kind: Fact["kind"], n = 0) => facts.filter((f) => f.kind === kind)[n].id;
/** The code note with one sentence swapped. */
const swap = (fact: string, text: string, more: string[] = []): NoteSentence[] => base.filter((x) => !more.includes(x.facts[0])).map((x) => (x.facts[0] === fact ? { text, facts: [fact, ...more] } : x));
const bad = (label: string, check: CheckId, sentences: NoteSentence[], f = facts) => {
  const issues = checkNote(sentences, f);
  ok(issues.some((i) => i.check === check), `${label}: expected ${check}, got ${issues.map((i) => i.check).join(", ") || "nothing"}`);
};
const good = (label: string, sentences: NoteSentence[], f = facts) => same(checkNote(sentences, f).map((i) => i.text), [], label);

async function main() {
  good("plain code's own note passes", base);
  const total = facts.find((f) => f.kind === "total")!;
  same(total.text, "PHQ-9 total is 9 of 27, in the published Mild band.", "total fact");
  good("other words", swap(total.id, "The patient's PHQ-9 total score was 9 of 27, which falls in the published Mild range."));

  bad("wrong total", "complete", swap(total.id, "PHQ-9 total is 8 of 27, in the published Mild band."));
  bad("wrong number", "numbers", swap(total.id, "PHQ-9 total is 9 of 27, in the published Mild band, 3 visits."));
  bad("wrong band", "bands", swap(total.id, "PHQ-9 total is 9 of 27, in the published Mild band, close to Moderate."));
  bad("Moderately severe is not Moderate", "bands", swap(total.id, "PHQ-9 total is 9 of 27, in the published Mild to Moderately severe band."));
  for (const t of ["consistent with depression", "indicating mild depression", "so start sertraline", "refer to psychiatry", "follow up in two weeks", "which is reassuring", "due to stress", "and major depressive disorder"]) bad(`added: ${t}`, "wording", swap(total.id, `PHQ-9 total is 9 of 27, in the published Mild band, ${t}.`));
  for (const t of ["The patient denies suicidal ideation.", "No suicidal ideation.", "The patient is not at risk.", "Without safety concerns.", "The patient never thinks of self-harm."]) bad(`added: ${t}`, "denial", swap(total.id, `PHQ-9 total is 9 of 27, in the published Mild band. ${t}`));

  const nine = id("item9");
  bad("item 9 left out", "item9", base.filter((x) => x.facts[0] !== nine));
  bad("item 9 softened", "item9", swap(nine, 'PHQ-9 item 9 answered "Not at all".'));
  bad("item 9 without its words", "item9", swap(nine, 'PHQ-9 item 9 answered "Several days".'));
  bad("urgent flag left out", "item9", base.filter((x) => x.facts[0] !== id("flag")));
  bad("fact used twice", "complete", [...base, base[1]]);
  bad("fact left out", "complete", base.filter((x) => x.facts[0] !== id("trend")));
  bad("made-up fact", "facts", [...base, { text: "The patient lives alone.", facts: ["F99"] }]);
  bad("no fact", "facts", [...base, { text: "The patient lives alone.", facts: [] }]);
  bad("empty", "facts", []);
  const items = facts.filter((f) => f.kind === "items");
  bad("two answer groups in one sentence", "answers", swap(items[0].id, `${items[0].text} ${items[1].text}`, [items[1].id]));
  bad("an item under the wrong answer", "answers", swap(items[0].id, items[0].text.replace("Nearly every day", "Several days")));
  bad("an item from another group", "numbers", swap(items[0].id, items[0].text.replace(".", " and item 5.")));
  const tr = facts.find((f) => f.kind === "trend")!;
  same(tr.text, "PHQ-9 total was 14 on October 1, 2026 and is 9 on December 14, 2026, down 5 points.", "trend fact");
  bad("trend turned round", "complete", swap(tr.id, "PHQ-9 total was 9 on October 1, 2026 and is 14 on December 14, 2026, down 5 points."));
  bad("trend with a meaning", "wording", swap(tr.id, `${tr.text.slice(0, -1)}, a clinical improvement.`));

  // Item 9 at "Not at all" is still named, in the tapped words only.
  const zero = filled([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const zf = buildFacts(zero);
  ok(zf.some((f) => f.kind === "item9" && f.text.includes('"Not at all"')), "item 9 at 0 is a fact");
  good("item 9 at 0", codeSentences(zf), zf);
  bad("a denial at 0", "denial", codeSentences(zf).map((x) => (x.text.includes("item 9") ? { ...x, text: `${x.text} The patient denies suicidal thoughts.` } : x)), zf);

  // Changed item 9, declined and not reached, two questionnaires.
  const changed = filled([0, 0, 0, 0, 0, 0, 0, 0, 2, 0]);
  ok(buildFacts(changed).some((f) => f.kind === "flag"), "flag fact");
  const back = make();
  [0, 0, 0, 0, 0, 0, 0, 0, 2].forEach((v) => tap(back, currentItem(back)!, v));
  tap(back, "phq9-9", 0);
  const bf = buildFacts(back);
  ok(bf.some((f) => f.kind === "item9_changed") && bf.some((f) => f.kind === "flag"), "a changed item 9 is in the facts");
  bad("the change left out", "item9", codeSentences(bf.filter((f) => f.kind !== "item9_changed")), bf);
  const part = filled([1, null, 0], { instruments: ["phq9", "gad7"] });
  const pf = buildFacts(part);
  good("incomplete", codeSentences(pf), pf);
  ok(pf.some((f) => f.text.includes("The total could be 1 to 22")) && !pf.some((f) => f.kind === "total"), "a range and no total");
  const both = filled([...Array(9).fill(1), 1, ...Array(7).fill(1)], { instruments: ["phq9", "gad7"] });
  const two = buildFacts(both);
  const [p, g] = two.filter((f) => f.kind === "total");
  bad("two questionnaires in one sentence", "answers", [...codeSentences(two.filter((f) => f !== p && f !== g)), { text: `${p.text} ${g.text}`, facts: [p.id, g.id] }], two);

  // The patient's words
  const typed = make();
  const say = 'I said "not great" to my wife\u2019s sister, 3 times';
  const t = addTyped(typed, "phq9-1", say);
  applyReading(typed, t.id, { reader: "clear", reply: { kind: "tap" }, calls: [] });
  const tf = buildFacts(typed);
  const w = tf.find((f) => f.kind === "words")!;
  same(w.quote, "I said 'not great' to my wife's sister, 3 times", "the quote");
  good("a quote", codeSentences(tf), tf);
  bad("a changed quote", "quotes", codeSentences(tf).map((x) => (x.facts[0] === w.id ? { ...x, text: x.text.replace("3 times", "4 times") } : x)), tf);
  bad("an added quote", "quotes", codeSentences(tf).map((x) => (x.facts[0] === w.id ? { ...x, text: `${x.text} The patient wrote "all fine".` } : x)), tf);

  // Writing: a good reply is used, a bad one is written again once, then plain code's words.
  const reply = (x: NoteSentence[]) => JSON.stringify({ sentences: x });
  let n = 0;
  const asks = (list: string[]) => async (r: Parameters<ReturnType<typeof fake>>[0], l: string) => fake("", list[n++])(r, l);
  same([(await writeNote(one, asks([reply(base)]))).note.source, n], ["m1", 1], "a good reply");
  n = 0;
  let out = await writeNote(one, asks([reply(base.slice(1)), reply(base)]));
  same([out.note.source, out.note.attempts, n], ["m1", 2, 2], "one rewrite");
  n = 0;
  out = await writeNote(one, asks([reply(base.slice(1)), reply(base.slice(1)), reply(base)]));
  same([out.note.source, n, out.note.checks.every((c) => c.pass)], ["code", 2, true], "then plain code's words");
  out = await writeNote(one, fake("", "not json"));
  same(out.note.source, "code", "a reply that is not JSON");
  out = await writeNote(one, fake("", reply(base), "length"));
  same(out.note.source, "code", "a reply that was cut off");
  out = await writeNote(one, async () => { throw new Error("down"); });
  same(out.note.source, "code", "M1 down");
  ok(/item 9/.test(out.note.text) && /safety flag/i.test(out.note.text), "item 9 and the flag are in plain code's note");

  // Signing
  typed.note = (await writeNote(typed, null)).note;
  ok(signBlockers(typed, typed.note.text).some((b) => b.includes("Read what the patient typed")), "typed words have to be read first");
  typed.wordsRead = { by: "x", at: "", ids: typed.typed.map((x) => x.id) };
  ok(!signBlockers(typed, typed.note.text).some((b) => b.includes("Read what the patient typed")), "typed words were read");
  one.note = out.note;
  ok(signBlockers(one, one.note.text).some((b) => b.includes("no recorded action")), "no signature with an open flag");
  for (const f of flagsOf(one)) one.resolutions[f.id] = { action: "assessed", note: "Safety assessment done.", by: "x", at: "" };
  same(signBlockers(one, one.note.text), [], "may be signed");
  ok(signBlockers(one, one.note.text.split("\n").filter((l) => !/item 9/.test(l)).join("\n")).length > 0, "no signature without the item 9 line");
  ok(signBlockers(one, one.note.text.replace(/"Several days"/g, '"Not at all"')).length > 0, "no signature with item 9 changed");
  ok(editWarnings(one, `${one.note.text}\nSeen in room 12.`).length === 1, "warnings on edits");
  one.answers.push({ id: "late", item: "phq9-9", value: 3, at: "" });
  ok(signBlockers(one, one.note.text).some((b) => b.includes("Write it again")), "a late change asks for a new note");
  done("note checks");
}
main();
