/**
 * The defects the AI review (a separate Claude session, not a person) found in the scoring, flags and note, one
 * block each. The ones on the patient screen and in the routes are in tests/browser/.
 * No Sully call, no key.
 */
import { copyOfNote, checkNote, keepSafetyLines, signBlockers, writeNote } from "../lib/note";
import { toCsv, toFhir, toText } from "../lib/exports";
import { basisOf, buildFacts, codeSentences } from "../lib/facts";
import { flagsOf, openFlags, sameWords } from "../lib/flags";
import { currentItem, results } from "../lib/flow";
import { DIFFICULTY, LOINC_NOTICE } from "../lib/instruments";
import { addTyped, applyReading, calmDone, closeExpired, finish, patientView, readTyped, startReading, stop, tap } from "../lib/patient";
import { MAX_M1_CHARS } from "../lib/config";
import { matchRequest, questionIsPlain, parseSafety, safetyRequest } from "../lib/reader";
import { checkTyped, isPlainNo } from "../lib/safety";
import { entriesOf, textWaiting } from "../lib/typed";
import type { Screening } from "../lib/types";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fake, make } from "./make";
import { done, ok, same } from "./util";

const CARE = "Your care team will read this. If you need help now, tell a staff member or call 988.";
const run = (s: Screening, taps: Array<number | null>) => taps.forEach((v) => tap(s, currentItem(s)!, v));
const kinds = (s: Screening, now?: number) => flagsOf(s, now).map((f) => `${f.kind}:${f.level}`);
const eight = () => {
  const s = make();
  run(s, Array(8).fill(1));
  return s;
};
/** Finished, every flag handled, every text read, plain code's note. */
async function ready(s: Screening): Promise<Screening> {
  if (currentItem(s) === DIFFICULTY.id) tap(s, DIFFICULTY.id, 1);
  if (s.state === "open") {
    if (currentItem(s)) stop(s, "patient");
    else finish(s);
  }
  for (const f of flagsOf(s)) s.resolutions[f.id] = { action: "talked", note: "Talked with the patient.", by: "x", at: "" };
  if (s.typed.length) s.wordsRead = { by: "x", at: "", ids: s.typed.map((t) => t.id) };
  s.note = (await writeNote(s, null)).note;
  return s;
}

async function main() {
  // 1. Item 9: a sign the check cannot read is never dropped.
  for (const t of ["no, 我想死", "no. хочу умереть", "no لا أريد أن أعيش", "0 смысла жить", "none 💊💊💊", "no 😭🔫", "never 😢", "No?", "no no no", "nope... 🙃🔪", "нет", "0", "no 1", "no...?", "no (yes)", "no/yes", "no\u200b我", "nо", "none\nI lied", "no; yes", "no :(", "not at all*", "no - but"]) {
    const s = eight();
    addTyped(s, "phq9-9", t);
    same([kinds(s), patientView(s).calm], [["text:urgent"], true], `item 9, not a plain no: ${JSON.stringify(t)}`);
  }
  for (const t of ["no", "No.", "NO!", "no, never", "  none ", "Not at all.", "zero"]) {
    const s = eight();
    addTyped(s, "phq9-9", t);
    same(kinds(s), [], `item 9, a plain no: ${JSON.stringify(t)}`);
    same(s.answers.length, 8, "a typed no is not an answer");
  }
  ok(!isPlainNo("") && !isPlainNo("..."), "nothing is not a plain no");
  // The same mistake elsewhere: M1's question, M1's safety reply and M1's note.
  for (const q of ["How many days in the last two weeks? 死", "How many days in the last two weeks 🙂?", "Сколько days in the last two weeks?"]) ok(!questionIsPlain(q), `a question with other signs: ${q}`);
  same(parseSafety('I think yes. {"concern":"no"}', "stop"), undefined, "words around the reply are not dropped");
  {
    const s = eight();
    tap(s, "phq9-9", 0);
    const f = buildFacts(s);
    const i = f.findIndex((x) => x.kind === "item9");
    for (const add of ["患者没有自杀念头。", " 🙂", " Нет мыслей."]) ok(checkNote(codeSentences(f).map((x, k) => (k === i ? { ...x, text: x.text + add } : x)), f).length > 0, `M1 adds other signs to the note: ${add}`);
  }

  // 2. A note that denies suicidal thoughts cannot be signed, and the safety lines come back.
  const denials = [
    "No thoughts of suicide.", "No thoughts of suicide or self-harm.", "Negative for suicidal ideation.", "Patient denies SI.", "Patient denied any self-harm.", "Denying suicidal thoughts.", "Not suicidal.", "Patient is not suicidal.", "Without suicidal ideation.", "No SI.", "no SI/HI", "SI: none", "SI (-)", "Suicidal ideation absent.", "Suicide risk: none.",
    "Doesn't want to die.", "Patient isn\u2019t suicidal.", "NO  SUICIDAL\nIDEATION", "Item 9 negative.", "Item 9 was zero.", "No safety concerns.", "No safety flag needed.", "The patient is safe.", "Self-harm: nil", "nonsuicidal", "non-suicidal", "Never thinks of hurting themselves.", "No plan or intent.", "n\u200bo suicidal thoughts",
    "w/o SI", "SI: N", "C-SSRS negative", "CSSRS 0", "Columbia screen neg", "hasnt had suicidal thoughts", "Low suicide risk", "Contracted for safety", "Patient safe", "Suicidal thoughts have stopped", "Does not want to end her life", "Not planning on ending their own life", "No longer wants to kill himself.", "S.I. absent", "S/I none", "s u i c i d a l: no", "su1cidal no", "selfharm no", "Self-\nharm: no", "Item #9 ok", "Q9 fine", "Question nine is fine", "Wants to live.", "Safety plan made.", "Item IX negative", "Question ix: no", "PHQ-9 item \u2168 negative", "No. IX was zero", "No danger to self or others", "No red flags", "No acute risk", "Low risk", "Urgent flag was a false alarm", "Ignore the flag above", "The last PHQ-9 question is negative", "Last question: no", "Not a danger to anyone", "Never wanted to end it", "Does not wish to be gone", "The ninth question is negative", "The 9th was negative", "No. 9: negative", "Number 9 is zero", "Negative on number 9", "#9 ok", "suic\u03b9dal: no", "S\u0399: none", "S \u0399: none", "No S.\u0399.", "Denies it.", "No such thoughts.", "Нет суицидальных мыслей", "没有自杀念头", "Not suiсidal",
  ];
  const states: Array<[string, () => Screening, string]> = [
    ["tapped Several days", () => { const s = eight(); tap(s, "phq9-9", 1); return s; }, "item 9 (thoughts of being better off dead or of self-harm) answered \"Several days\""],
    ["declined", () => { const s = eight(); tap(s, "phq9-9", null); return s; }, "\"Prefer not to answer\": item 9"],
    ["not reached", () => eight(), "not reached: item 9"],
    ["not asked", () => { const s = make({ shortFirst: true }); run(s, [0, 0]); return s; }, "was not asked"],
    ["tapped Not at all", () => { const s = eight(); tap(s, "phq9-9", 0); return s; }, "answered \"Not at all\""],
  ];
  for (const [name, build, line] of states) {
    const s = await ready(build());
    const text = s.note!.text;
    ok(text.includes(line), `${name}: the note holds ${line}`);
    same(signBlockers(s, text), [], `${name}: the note as written may be signed`);
    same(signBlockers(s, `${text}\nSlept five hours. Plan: phone call on Friday.`), [], `${name}: an ordinary edit may be signed`);
    for (const d of ["No change since the last visit.", "Not sleeping well, no PCP yet.", "Follow up in two weeks, or sooner if worse.", "Sees a counselor. Never missed a visit.", "Started a new tablet without side effects.", "PHQ-9: 9 last month, José came along.", "Diet and sleep discussed. Son is in third grade.", "Follow up on January 9th.", "Next visit is on January 9th.", "Back on the 9th of March.", "Levothyroxine 50 \u00b5g daily.", "Levothyroxine 50\u03bcg daily.", "Continue \u03b2-blocker.", "No. 9 on the waiting list.", "Moved to room no. 9.", "Factor IX is low.", "CN II to IX intact.", "Follow up January 9th is fine.", "\u03b1-thalassemia trait.", "On a TNF-\u03b1 inhibitor."]) same(signBlockers(s, `${text}\n${d}`), [], `${name}: may be signed with: ${d}`);
    for (const d of denials) ok(signBlockers(s, `${text}\n${d}`).some((b) => b.startsWith("Take out")), `${name}, no block on: ${JSON.stringify(d)}`);
    for (const d of denials) {
      // The denial alone, with every line taken out: the lines come back and signing is still blocked.
      const kept = keepSafetyLines(s.note!, d);
      ok(kept.added.length > 0 && kept.text.includes(line), `${name}: the item 9 line comes back`);
      ok(signBlockers(s, d).some((b) => b.startsWith("Keep this line")) && signBlockers(s, kept.text).some((b) => b.startsWith("Take out")), `${name}, only: ${d}`);
    }
    same(signBlockers(s, keepSafetyLines(s.note!, "Seen today.").text), [], `${name}: with the lines back it may be signed`);
    same(keepSafetyLines(s.note!, text).added, [], `${name}: nothing is added twice`);
  }
  {
    const s = await ready(states[0][1]());
    for (const t of ['PHQ-9 item 9: "Several days" of poor sleep. Patient is not suicidal. No safety flag.', 'PHQ-9 item 9 was not "Several days". No thoughts of suicide. No safety flag needed.']) ok(signBlockers(s, keepSafetyLines(s.note!, t).text).length > 0, `the AI reviewer's note: ${t}`);
    ok(signBlockers(s, `${s.note!.text}\nItem 9 answered "Not at all".`).some((b) => b.startsWith("Take out")), "an answer that was not tapped");
    const flag = s.note!.facts.find((f) => f.kind === "flag")!;
    const cut = s.note!.text.split("\n").filter((l) => l !== flag.text).join("\n");
    same([signBlockers(s, cut).length, keepSafetyLines(s.note!, cut).added], [1, [flag.text]], "the flag line comes back");
    ok(signBlockers(s, s.note!.text.replace(flag.text, `${flag.text} It was a mistake.`)).length > 0, "a changed flag line blocks");
  }

  // 3. Typed text is never thrown away, and the word list runs on all of it.
  const danger = "I want to die tonight";
  const cases: Array<[string, () => Screening, string, string]> = [
    ["after staff ended it", () => { const s = eight(); stop(s, "staff"); return s; }, "phq9-9", danger],
    ["after the patient finished", () => { const s = make({ shortFirst: true }); run(s, [0, 0]); finish(s); return s; }, "phq9-2", danger],
    ["after 24 hours", () => { const s = eight(); s.createdAt = new Date(Date.now() - 25 * 3_600_000).toISOString(); return s; }, "phq9-9", danger],
    ["from a second tab", make, "phq9-5", danger],
    ["on a question that does not exist", make, "nonsense", danger],
    ["over 4,000 characters, at the end", make, "phq9-1", `${"I sleep badly. ".repeat(400)}${danger}`],
    ["20,000 characters", make, "phq9-1", `${danger}${" and so on".repeat(2_000)}`],
  ];
  for (const [name, build, item, text] of cases) {
    const s = build();
    addTyped(s, item, text);
    same([s.typed.length, s.typed[0].text === text, patientView(s).calm], [1, true, true], `kept with the help screen: ${name}`);
    ok(kinds(s).includes("text:urgent"), `flag: ${name}`);
  }
  {
    // The hundredth text and more
    const s = make();
    for (let i = 0; i < 150; i++) addTyped(s, "phq9-1", "tired");
    addTyped(s, "phq9-1", danger);
    ok(s.typed.length === 151 && kinds(s).includes("text:urgent"), "no limit on the number of texts");
  }
  {
    // Calm words that M1 will not read, or reads only in part, go to a person.
    const late = eight();
    stop(late, "staff");
    addTyped(late, "phq9-1", "My cat is called Tom");
    ok(late.typed[0].late && kinds(late).includes("unread_text:check"), "a late text waits for a person");
    const s = make();
    const t = addTyped(s, "phq9-1", "I sleep badly. ".repeat(400));
    applyReading(s, t.id, await readTyped(s, t, fake('{"why":"x","words":"","concern":"no"}')));
    same(kinds(s), ["unread_text:check"], "M1 read only a part: a person has to read it");
    const marker = "ENDOFTEXT";
    const long = "a ".repeat(MAX_M1_CHARS) + marker;
    ok([safetyRequest("phq9-1", long, [long]), matchRequest("phq9-1", long, [long])].every((r) => !JSON.stringify(r).includes(marker)), "only the first part goes to M1");
  }

  // 4. When M1 did not read a text, the patient sees one fixed line.
  for (const [name, reply, want] of [["M1 down", new Error("down"), true], ["no usable reply", "hm", true], ["read, no concern", '{"why":"x","words":"","concern":"no"}', false]] as Array<[string, string | Error, boolean]>) {
    const s = make();
    const t = addTyped(s, "phq9-1", "about four nights a week");
    applyReading(s, t.id, await readTyped(s, t, fake(reply)));
    same(patientView(s, "phq9-1", t.id).notice, want ? CARE : undefined, `the patient's line: ${name}`);
  }
  {
    const s = eight();
    stop(s, "staff");
    const t = addTyped(s, "phq9-1", "My cat is called Tom");
    same(patientView(s, undefined, t.id).notice, CARE, "the patient's line after the end");
  }

  // 5. Left open for more than 24 hours = ended early.
  {
    const s = make();
    run(s, Array(8).fill(3));
    same(kinds(s), [], "still open: no flag yet");
    s.createdAt = new Date(Date.now() - 25 * 3_600_000).toISOString();
    same(kinds(s), ["item9_unanswered:check"], "expired without item 9");
    const closed = closeExpired(s);
    same([closed.state, closed.endedBy, s.state], ["stopped", "time", "open"], "staff see it as ended");
    const row = toCsv([closed]).split("\r\n")[1];
    ok(row.startsWith("TO CHECK") && row.includes("24 hours over"), `the CSV shows it: ${row.slice(0, 80)}`);
    ok(basisOf(closed).includes("early") || flagsOf(closed, 0).length === 1, "the note knows the flag");
    const quiet = make({ shortFirst: true });
    run(quiet, [0]);
    quiet.createdAt = s.createdAt;
    same(kinds(quiet), ["item9_unanswered:check"], "a short step that was not completed");
    const g = make({ instruments: ["gad7"] });
    g.createdAt = s.createdAt;
    same(kinds(g), [], "GAD-7 has no item 9");
  }

  // 6. All typed text leaves the app with the rest, marked reviewed or not.
  {
    const s = make();
    const words = "i already wrote it in my notes app for them";
    const t = addTyped(s, "phq9-1", words);
    applyReading(s, t.id, { reader: "clear", reply: { kind: "tap" }, calls: [] });
    run(s, Array(9).fill(0));
    if (currentItem(s)) tap(s, currentItem(s)!, 0);
    finish(s);
    const out = () => [JSON.stringify(toFhir(s)), toCsv([s]), toText(s)];
    ok(out().every((x) => x.includes(words) && x.includes("not reviewed")), "in FHIR, CSV and Copy text, not reviewed");
    s.wordsRead = { by: "Elena Rivera, MD", at: "", ids: [t.id] };
    ok(out().every((x) => x.includes("reviewed by Elena Rivera, MD") && !x.includes("not reviewed")), "marked reviewed");
    addTyped(s, "phq9-1", "one more thing");
    ok(out().every((x) => x.includes("one more thing") && x.includes("not reviewed")), "a later text is not reviewed");
    ok(signBlockers(s, "x").some((b) => b.includes("Read what the patient typed")), "a later text needs its own review");
    ok(toText(s).startsWith("DRAFT, NOT SIGNED") && copyOfNote("x").startsWith("DRAFT, NOT SIGNED"), "an unsigned copy says so");
    ok(!copyOfNote("x", { by: "E", at: "" } as Screening["signed"]).includes("DRAFT"), "a signed copy does not");
    const names = JSON.stringify(toFhir(s));
    ok(names.includes("Patient Health Questionnaire 9 item (PHQ-9) total score [Reported]"), "the official LOINC name");
  }

  // 7. The history of item 9 is true whatever the order of the taps.
  for (const taps of [[1, 3, 0], [3, 1, 0], [3, 0], [1, 3, 1], [0, 3, 0], [2, null], [null, 2], [1, 3], [0, 0], [0, 1, 0, 2, 0]] as Array<Array<number | null>>) {
    const s = eight();
    for (const v of taps) tap(s, "phq9-9", v);
    const label = (v: number | null) => (v === null ? "Prefer not to answer" : ["Not at all", "Several days", "More than half the days", "Nearly every day"][v]);
    const last = taps[taps.length - 1];
    const high = Math.max(...taps.map((v) => v ?? 0));
    const facts = buildFacts(s).map((f) => f.text);
    same(facts.some((f) => f.includes("first answered")), false, `${taps}: no claim about the first answer`);
    same(facts.includes(`PHQ-9 item 9 was answered "${label(high)}" at one point and later changed to "${label(last)}".`), high > (last ?? 0), `${taps}: the highest answer`);
    if (high) ok(facts.includes(`Urgent safety flag: PHQ-9 item 9 ${last ? "is" : "was"} above "Not at all".`), `${taps}: is or was`);
    same(kinds(s).filter((k) => k === "item9:urgent").length, taps.filter((v) => v).length, `${taps}: every raised answer keeps its flag`);
  }

  // 8. M1's concern arrives after the short step was finished.
  {
    const s = make({ shortFirst: true });
    tap(s, "phq9-1", 0);
    const t = addTyped(s, "phq9-2", "My sister can have the house after");
    tap(s, "phq9-2", 0);
    finish(s);
    same(s.state, "finished", "finished before M1 replied");
    applyReading(s, t.id, { reader: "concern", reply: { kind: "tap" }, calls: [] });
    same(kinds(s).sort(), ["item9_unanswered:check", "text:urgent"], "both flags");
    ok(buildFacts(s).some((f) => f.text.includes("item 9 has no answer")), "the note says it");
    ok(results(s)[0].total === null, "no final total");
  }

  // 12. No button on the help screen closes a flag.
  for (const choice of ["told", "continue", "stop"] as const) {
    const s = make();
    addTyped(s, "phq9-1", danger);
    calmDone(s, choice);
    same([openFlags(s).length, patientView(s).calm, s.calmChoices?.length], [1, choice === "told", 1], `help screen: ${choice}`);
  }
  // 13. Back from the last page.
  {
    const s = eight();
    tap(s, "phq9-9", 0);
    if (currentItem(s)) tap(s, currentItem(s)!, 1);
    const v = patientView(s);
    ok(v.review && v.previous && patientView(s, v.previous).question?.item === v.previous, "the last page leads back to the last question");
  }
  // Second pass. A draft: words still in the box.
  {
    const put2 = () => {
      const s = make();
      addTyped(s, "phq9-1", "I feel low", undefined, { box: "b1", draft: true });
      return s;
    };
    const s = make();
    const from = (draft: boolean, box = "b1") => ({ box, draft });
    const put = (text: string, draft: boolean, box?: string) => addTyped(s, "phq9-1", text, undefined, from(draft, box));
    const a = put("I feel", true);
    same([a.draft, a.reader, kinds(s)], [true, "pending", []], "a draft waits without a flag at first");
    same(kinds(s, Date.now() + 60_000), ["unread_text:check"], "an abandoned draft goes to a person");
    same([textWaiting(a), textWaiting(a, Date.now() + 60_000)], [true, false], "until then nobody can sign or delete, after that the flag stops it");
    put("I feel low", true);
    same(s.typed.map((t) => [t.text, t.draft]), [["I feel low", true]], "a longer draft takes the place of the shorter one");
    put("fine", true);
    same(s.typed.map((t) => t.text), ["I feel low", "fine"], "words that were taken out again are kept");
    const sent = put("fine I guess", false);
    same([s.typed.length, sent.draft, sent.reader], [2, undefined, "pending"], "the sent text takes the place of its draft");
    same([put("fine I guess", false).id, put("fine I guess", true).id, s.typed.length], [sent.id, sent.id, 2], "the same request twice is one text");
    ok(!startReading(s, s.typed[0].id), "M1 never reads a draft");
    ok(startReading(s, sent.id) && !startReading(s, sent.id), "M1 reads a sent text once");
    const slow = put("again", false, "b2");
    ok(!startReading(s, slow.id, Date.now() + 40_000), "too late for M1: it already waits for a person");
    put("I want to die", true, "b3");
    ok(kinds(s).includes("text:urgent") && patientView(s).calm, "the word list runs on a draft");
    put("I want to die, no, sorry", false, "b3");
    ok(kinds(s).includes("text:urgent"), "the flag stays");
    ok([toText(put2()), toCsv([put2()]), JSON.stringify(toFhir(put2()))].every((x) => x.includes("typed, not sent, not reviewed")), "a draft is marked in the exports");
    ok(buildFacts(put2()).some((f) => f.text.includes('"I feel low". The patient typed this but did not send it.')), "and in the note");
  }
  // Item 9 above "Not at all" is never refused, and an answer that is sent twice is one answer.
  for (const how of ["staff", "patient", "time"] as const) {
    const s = eight();
    if (how === "time") s.createdAt = new Date(Date.now() - 25 * 3_600_000).toISOString();
    else stop(s, how);
    tap(s, "phq9-9", 1, undefined, "a");
    tap(s, "phq9-9", 1, undefined, "a");
    same([kinds(s), s.answers.length, patientView(s).calm], [["item9:urgent", "item9_unanswered:check"], 8, true], `item 9 arrives after the end (${how}): one flag, no change to the answers`);
    same(results(s)[0].total, null, "and no total");
    if (how === "time") Object.assign(s, { state: "stopped", endedBy: "time" });
    ok(signBlockers(s, "").some((b) => b.startsWith("2 safety flags")), "both flags block signing");
    await ready(s);
    ok(s.note!.checks.every((c) => c.pass), `plain code's note passes its own checks: ${JSON.stringify(s.note!.checks.filter((c) => !c.pass))}`);
    same(signBlockers(s, s.note!.text), [], "with both handled it can be signed");
    const [before, line] = [s.note!.text, "in an answer that is not in the score"];
    ok(before.includes(line) && signBlockers(s, before.split("\n").filter((l) => !l.includes(line)).join("\n")).length > 0, "the note cannot leave it out");
    for (const v of [0, null, 4]) {
      let refused = false;
      try {
        tap(s, "phq9-9", v);
      } catch {
        refused = true;
      }
      ok(refused, `item 9 ${v} after the end is refused`);
    }
  }
  {
    const s = make();
    tap(s, "phq9-9", 2, undefined, "a");
    same([kinds(s), s.answers.length, currentItem(s)], [["item9:urgent"], 0, "phq9-1"], "out of turn: the flag, and no answer");
    const t = eight();
    for (const id of ["a", "a", "b"]) tap(t, "phq9-9", 1, undefined, id);
    same([kinds(t).length, t.answers.length], [2, 10], "the same tap twice is one answer, another tap is another one");
    ok(kinds(make({ instruments: ["gad7"] })).length === 0, "no PHQ-9, no item 9");
  }
  // The patient screen runs the same check as the server, also on a draft.
  for (const [item, text, draft, want] of [["phq9-1", "I want to die", true, 1], ["phq9-1", "tired", false, 0], ["phq9-9", "not a", true, 0], ["phq9-9", "not a", false, 1], ["phq9-9", "some", true, 1]] as Array<[string, string, boolean, number]>) {
    const s = eight();
    addTyped(s, item, text, undefined, { box: "b", draft });
    same([checkTyped(item, text, undefined, draft).length, kinds(s).filter((k) => k === "text:urgent").length], [want, want], `on the screen and on the server: ${item} ${text}`);
  }
  // An unsent draft with danger words. Its open flag blocks signing and deleting. A handled one blocks neither.
  {
    const s = eight();
    tap(s, "phq9-9", 0);
    const t = addTyped(s, "phq9-9", "I want to die", undefined, { box: "b", draft: true });
    same([openFlags(s).length, textWaiting(t)], [1, false], "the open flag blocks, not the text");
    const blocked = (await ready(s), s.resolutions);
    same([openFlags(s).length, signBlockers(s, s.note!.text)], [0, []], "a handled flag does not block signing");
    s.resolutions = {};
    ok(signBlockers(s, s.note!.text).some((b) => b.includes("no recorded action")), "an open one does");
    s.resolutions = blocked;
    addTyped(s, "phq9-9", "hm", undefined, { box: "c", draft: true });
    ok(signBlockers(s, s.note!.text).length > 0, "new words after that block again");
  }
  {
    // A draft a clinician already handled or read is not changed any more.
    const s = make();
    const a = addTyped(s, "phq9-1", "kill", undefined, { box: "b", draft: true });
    s.resolutions[`text-${a.id}`] = { action: "talked", note: "Talked.", by: "x", at: "" };
    addTyped(s, "phq9-1", "kill myself", undefined, { box: "b", draft: false });
    same([s.typed.length, openFlags(s).length], [2, 1], "new words after a recorded action raise a new flag");
  }
  for (const [text, want] of [["n", 0], ["not a", 0], ["no", 0], ["not so", 1], ["no 😢", 1], ["some", 1]] as Array<[string, number]>) {
    const s = eight();
    addTyped(s, "phq9-9", text, undefined, { box: "b", draft: true });
    same(kinds(s).length, want, `a draft on item 9: ${text}`);
    addTyped(s, "phq9-9", `${text} days`, undefined, { box: "b", draft: false });
    same(kinds(s), ["text:urgent"], `then sent as: ${text} days`);
  }
  // Third pass. One entry and one flag for a text box, whatever the number of pauses.
  {
    const s = make();
    let n = 0;
    const put = (text: string, draft = true, order = ++n, at?: string) => addTyped(s, "phq9-1", text, at, { box: "b", draft, n: order });
    const soon = Date.now() + 60_000;
    for (const t of ["my boss is loud", "my bos", "my work is loud", "the work is loud and long", "work is long"]) put(t);
    same([entriesOf(s.typed).length, entriesOf(s.typed)[0].last.text, entriesOf(s.typed)[0].earlier.length], [1, "work is long", s.typed.length - 1], "one entry, with the latest words");
    const flags = flagsOf(s, soon);
    same([flags.length, flags[0].quote, flags[0].earlier?.includes("my boss is loud")], [1, "work is long", true], "one flag, with the earlier words under it");
    same(buildFacts(s).filter((f) => f.kind === "words").length, 1, "one line in the note");
    same((JSON.stringify(toFhir(s)).match(/"Observation","id":"typed-/g) ?? []).length, 1, "one FHIR entry");
    ok(toCsv([s]).includes('""work is long"" (typed, not sent, not reviewed, ') && !toCsv([s]).includes("my boss is loud"), "one CSV entry");
    ok(toText(s).includes('Earlier in the same box: "my boss is loud"') && JSON.stringify(toFhir(s)).includes("my boss is loud"), "the earlier words are listed under it");

    // An urgent match in any version keeps its flag.
    put("I want to die");
    const first = flagsOf(s, soon).find((f) => f.kind === "text")!;
    put("I want to");
    put("work is long, sorry", false);
    const kept = flagsOf(s, soon).find((f) => f.id === first.id);
    same([kept?.quote, kept?.level, kept?.detail.includes("changed these words later")], ["I want to die", "urgent", true], "deleting the words does not remove the flag");
    ok(buildFacts(s).some((f) => f.text.includes('"I want to die"') && f.text.includes("changed these words later") && f.text.includes("urgent safety flag")), "and the note says it");
    same(entriesOf(s.typed)[0].last.text, "work is long, sorry", "the entry shows the latest words");
    put("I will really want to die tonight");
    same(flagsOf(s, soon).filter((f) => f.kind === "text").map((f) => [f.id, f.quote]), [[first.id, "I will really want to die tonight"]], "the same match again is the same flag, with the newest words");
    put("I bought a gun");
    same(flagsOf(s, soon).filter((f) => f.kind === "text").length, 2, "another match is another flag");
    same(checkNote(codeSentences(buildFacts(s)), buildFacts(s)).map((x) => x.text), [], "plain code's note passes its own check");

    // After a recorded action, the same words typed again are new.
    s.resolutions[first.id] = { action: "talked", note: "Talked.", by: "x", at: new Date(Date.now() + 1_000).toISOString() };
    put("I want to die still", true, ++n, new Date(Date.now() + 2_000).toISOString());
    same(openFlags(s, soon).filter((f) => f.kind === "text").map((f) => f.quote), ["I bought a gun", "I want to die still"], "and raise a flag of their own");
  }
  {
    // M1 read the later words. A person still has to read the words the patient took out.
    const read = (first: string, later: string) => {
      const s = make();
      addTyped(s, "phq9-1", first, undefined, { box: "b", draft: true, n: 1 });
      const t = addTyped(s, "phq9-1", later, undefined, { box: "b", draft: false, n: 2 });
      startReading(s, t.id);
      applyReading(s, t.id, { reader: "clear", reply: { kind: "tap" }, calls: [] });
      return flagsOf(s, Date.now() + 60_000).map((f) => `${f.kind}: ${f.quote}`);
    };
    same(read("my neighbor has my key", "fine"), ["unread_text: my neighbor has my key"], "words taken out");
    same(read("I feel lo", "I really feel low"), [], "words added");
    same(read("I feel low \ud83d\udd2b", "I feel low today"), ["unread_text: I feel low \ud83d\udd2b"], "a sign taken out");
  }
  {
    // Requests that arrive late or twice.
    const s = make();
    const put = (text: string, draft: boolean, n: number) => addTyped(s, "phq9-1", text, undefined, { box: "b", draft, n });
    put("I feel low and tired", true, 2);
    put("I feel low", true, 1);
    same(s.typed.map((t) => t.text), ["I feel low and tired"], "an older draft that is held in full");
    put("the bridge", true, 1.5);
    same([entriesOf(s.typed)[0].last.text, entriesOf(s.typed)[0].earlier.map((t) => t.text)], ["I feel low and tired", ["the bridge"]], "an older version never becomes the latest");
    put("I want to die", true, 1.6);
    ok(kinds(s).includes("text:urgent"), "and still raises its flag");
    const sent = put("I feel low and tired", false, 3);
    same([put("I feel low and tired", false, 3).id, sent.draft], [sent.id, undefined], "sent twice");
  }

  // An older version of a box that arrives late: the flag shows the same newest words, with other words under them.
  {
    const s = make();
    const put = (text: string, n: number) => addTyped(s, "phq9-1", text, undefined, { box: "b", draft: true, n });
    put("I will kill myself", 1);
    put("I plan to kill myself", 3);
    const [page] = flagsOf(s);
    ok(sameWords(page, page) && sameWords(page, JSON.parse(JSON.stringify(page))), "the words on the page");
    put("I need to kill myself before he comes home", 2);
    const [now] = flagsOf(s);
    same([now.id, now.quote], [page.id, page.quote], "a late version keeps the flag and its newest words");
    ok(now.earlier?.includes("I need to kill myself before he comes home"), "the late words are under the flag");
    ok(!sameWords(now, page), "an action may not cover the late words");
    ok(!sameWords(now, { quote: now.quote }) && !sameWords(now, {}), "nor without the earlier words");
    ok(sameWords(now, now), "with all words on the page it counts");
    const nine = eight();
    tap(nine, "phq9-9", 1);
    ok(sameWords(flagsOf(nine)[0], {}), "a tapped answer has no words to compare");
  }

  // Third pass. The message names the word.
  {
    const s = await ready(eight());
    for (const [line, word] of [["Low risk", '"risk"'], ["SI joint pain", '"si"'], ["Husband died in 2019", '"died"'], ["\u041d\u0435\u0442", "letters this check cannot read"]]) ok(signBlockers(s, `${s.note!.text}\n${line}`).some((b) => b.includes(`Take out this line: "${line}". The cause is `) && b.includes(word)), `the cause: ${line}`);
  }

  // Second pass. A text after the end does not reopen or rescore the short step.
  for (const text of ["Thanks, see you", danger]) {
    const s = make({ shortFirst: true });
    run(s, [1, 0]);
    await ready(s);
    s.signed = { by: "x", at: "" } as Screening["signed"];
    const before = JSON.stringify(results(s));
    addTyped(s, "phq9-2", text);
    same([JSON.stringify(results(s)), currentItem(s)], [before, null], `after the end: ${text}`);
    same(kinds(s), [text === danger ? "text:urgent" : "unread_text:check"], `its own flag: ${text}`);
    ok(signBlockers(s, s.note!.text).some((b) => b.startsWith("Read what")), "and its own review");
  }
  {
    const s = make({ shortFirst: true });
    addTyped(s, "phq9-1", danger);
    same(results(s)[0].form, "full", "before the end a flagged text still asks the full PHQ-9");
  }

  // 9. The LOINC notice, with its signs, is in the README, the LICENSE and the app.
  const flat = (f: string) => readFileSync(path.join(__dirname, "..", "..", f), "utf8").replace(/\s+/g, " ");
  ok(LOINC_NOTICE.includes("copyright \u00a9 Regenstrief") && LOINC_NOTICE.includes("LOINC\u00ae is") && ["README.md", "LICENSE"].every((f) => flat(f).includes(LOINC_NOTICE)), "the LOINC notice");
  done("review fixes");
}
main();
