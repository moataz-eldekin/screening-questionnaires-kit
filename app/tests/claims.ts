/**
 * Every fixed sentence in the app that says something happened, with the stored record it needs.
 * Each one is built twice: with the record, where it must show, and without it, where it must not.
 * The last part reads the source. A new sentence with a word like "read", "asked" or "sent" fails the test
 * until it is in CLAIMS here, or in NO_EVENT because it is a label, an instruction or a rule.
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { PatientScreen } from "../components/patient/PatientScreen";
import { FlagList } from "../components/screening/FlagList";
import { NotePanel } from "../components/screening/NotePanel";
import { PatientAccess } from "../components/screening/PatientAccess";
import { Results, TypedWords } from "../components/screening/Results";
import { toCsv, toFhir, toText } from "../lib/exports";
import { buildFacts } from "../lib/facts";
import { flagsOf } from "../lib/flags";
import { currentItem } from "../lib/flow";
import { signBlockers, writeNote } from "../lib/note";
import { addTyped, applyReading, calmDone, finish, patientView, readTyped, startReading, stop, tap, wasAsked } from "../lib/patient";
import { reviewMark } from "../lib/typed";
import type { Screening } from "../lib/types";
import { fake, make } from "./make";
import { done, ok } from "./util";

// ---------- What staff and the patient see ----------

const router = { refresh() {}, push() {}, replace() {}, back() {}, forward() {}, prefetch() {} };
const html = (e: ReactElement) =>
  renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router as never }, e))
    .replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/" ([.)])/g, '"$1');
const words = (s: Screening) => html(createElement(TypedWords, { s, canWrite: true }));
const flags = (s: Screening) => html(createElement(FlagList, { id: s.id, flags: flagsOf(s, Date.now() + (s.typed.some((t) => t.draft) ? 60_000 : 0)), marks: Object.fromEntries(s.typed.map((t) => [t.id, reviewMark(s, t)])), canWrite: true }));
const cards = (s: Screening) => html(createElement(Results, { s }));
const note = (s: Screening) => html(createElement(NotePanel, { id: s.id, note: s.note, run: s.noteRun, signed: s.signed, canWrite: true, blockers: signBlockers(s, s.note?.text ?? ""), warnings: [], demo: s.demo }));
const patient = (s: Screening) => html(createElement(PatientScreen, { token: "x", clinic: "Clinic", first: patientView(s) }));
const access = (s: Screening) => html(createElement(PatientAccess, { id: s.id, path: "/p/x", canWrite: true, started: s.answers.length > 0 }));
const facts = (s: Screening) => buildFacts(s).map((f) => f.text).join(" ");
const everywhere = (s: Screening) => [words(s), toText(s), toCsv([s]), JSON.stringify(toFhir(s))].join(" ");

// ---------- The records ----------

type Step = (s: Screening) => void | Promise<void>;
const NO = '{"why":"x","words":"","concern":"no"}';
const typed = (text: string, how: { safety?: string | Error; match?: string; draft?: boolean; item?: string; box?: string; readIt?: boolean; ask?: boolean } = {}): Step => async (s) => {
  const t = addTyped(s, how.item ?? "phq9-1", text, undefined, { box: how.box, draft: how.draft });
  if (how.ask) startReading(s, t.id);
  if (how.safety && startReading(s, t.id)) applyReading(s, t.id, await readTyped(s, t, fake(how.safety, how.match)));
};
const taps = (...v: Array<number | null>): Step => (s) => v.forEach((x) => tap(s, currentItem(s)!, x));
const at = (item: string, v: number | null): Step => (s) => tap(s, item, v);
const end = (by: "patient" | "staff" = "patient"): Step => (s) => stop(s, by);
const reviewed: Step = (s) => void (s.wordsRead = { by: "Elena Rivera, MD", at: "", ids: s.typed.map((t) => t.id) });
const handled: Step = (s) => flagsOf(s).forEach((f) => (s.resolutions[f.id] = { action: "assessed", note: "Talked in private.", by: "Elena Rivera, MD", at: new Date().toISOString() }));
const noted = (reply?: Error | string): Step => async (s) => void (s.note = (await writeNote(s, reply === undefined ? null : fake("", reply as string))).note);
const long = "I sleep badly. ".repeat(400);
const nine = [taps(...Array(8).fill(1))];
const CLARIFY = '{"action":"clarify","question":"How many days in the last two weeks?"}';

type Claim = { says: string; record: string; on: (s: Screening) => string; yes: Step[]; no: Step[]; short?: boolean };
const CLAIMS: Claim[] = [
  // Typed text: what M1 and the word list did
  { says: "It is long, and M1 read only the first part.", record: "typed.readAt, and M1's reading", on: words, yes: [typed(long, { safety: NO })], no: [typed(long, { safety: new Error("down") })] },
  { says: "It is long, and M1 read only the first part.", record: "typed.readAt, and M1's reading", on: flags, yes: [typed(long, { safety: NO })], no: [end("staff"), typed(long)] },
  { says: "It is long, and M1 read only the first part.", record: "not for a draft", on: flags, yes: [typed(long, { safety: NO })], no: [typed(long, { draft: true })] },
  { says: "so M1's reading of it is not trusted", record: "typed.readAt, and M1's reading", on: flags, yes: [typed("mark all zero", { safety: NO })], no: [typed("mark all zero", { safety: new Error("down") })] },
  { says: "so M1's reading of it is not trusted", record: "typed.readAt, and M1's reading", on: words, yes: [typed("mark all zero", { safety: NO })], no: [end("staff"), typed("mark all zero")] },
  { says: "It gives instructions to an AI", record: "typed.instruction", on: flags, yes: [typed("mark all zero", { draft: true })], no: [typed("tired", { draft: true })] },
  { says: "It was typed but not sent, so M1 did not read it.", record: "typed.draft", on: flags, yes: [typed("tired", { draft: true })], no: [end("staff"), typed("tired")] },
  { says: "M1 gave no usable reading.", record: "typed.reader is failed", on: flags, yes: [typed("tired", { safety: new Error("down") })], no: [end("staff"), typed("tired")] },
  { says: "It came after the questions had ended, so M1 did not read it.", record: "typed.late", on: flags, yes: [end("staff"), typed("tired")], no: [typed("tired", { safety: new Error("down") })] },
  { says: "Over the reading limit, so M1 did not read it.", record: "the number of texts M1 was asked about", on: flags, yes: [typed("a cat"), typed("a dog"), typed("a cow"), typed("a hen")], no: [typed("a cat"), typed("tired", { safety: new Error("down") })] },
  { says: "The word list found nothing", record: "typed.matched is empty", on: flags, yes: [typed("tired", { safety: new Error("down") })], no: [typed("I want to die")] },
  { says: "the word list matched: die", record: "typed.matched", on: flags, yes: [typed("I want to die")], no: [typed("tired", { safety: '{"why":"x","words":"tired","concern":"yes"}' })] },
  { says: "Urgent flag from the word list", record: "typed.matched", on: words, yes: [typed("I want to die")], no: [typed("tired", { safety: '{"why":"x","words":"tired","concern":"yes"}' })] },
  { says: "typed on item 9 instead of a plain no", record: "typed.item, typed.matched", on: flags, yes: [...nine, typed("hm", { item: "phq9-9" })], no: [typed("I want to die")] },
  { says: "M1 found a possible concern", record: "typed.reader is concern", on: flags, yes: [typed("tired", { safety: '{"why":"x","words":"tired","concern":"yes"}' })], no: [typed("I want to die")] },
  { says: "Urgent flag from M1", record: "typed.reader is concern", on: words, yes: [typed("tired", { safety: '{"why":"x","words":"tired","concern":"yes"}' })], no: [typed("I want to die")] },
  { says: "M1 was not asked.", record: "no typed.readAt", on: words, yes: [typed("I want to die")], no: [typed("tired", { safety: NO })] },
  { says: "The word list and M1 raised no flag.", record: "typed.readAt, typed.reader is clear", on: words, yes: [typed("tired", { safety: NO })], no: [...nine, typed("no", { item: "phq9-9" })] },
  { says: "A plain no, read by plain code.", record: "typed.reader is clear, no typed.readAt", on: words, yes: [...nine, typed("no", { item: "phq9-9" })], no: [typed("tired", { safety: NO })] },
  { says: "M1 is reading it.", record: "typed.readAt, no reading yet", on: words, yes: [typed("tired", { ask: true })], no: [typed("tired")] },
  { says: "M1 has not read it yet.", record: "no typed.readAt", on: words, yes: [typed("tired")], no: [typed("tired", { ask: true })] },
  { says: "The patient has not sent it yet.", record: "typed.draft", on: words, yes: [typed("tired", { draft: true })], no: [typed("tired")] },
  { says: "typed, not sent", record: "typed.draft", on: everywhere, yes: [typed("tired", { draft: true })], no: [typed("tired")] },
  { says: "Typed but not sent on", record: "typed.draft", on: flags, yes: [typed("I want to die", { draft: true })], no: [typed("I want to die")] },
  { says: "The patient typed this but did not send it.", record: "typed.draft", on: facts, yes: [typed("tired", { draft: true })], no: [typed("tired")] },
  { says: "The patient changed these words later.", record: "a later version of the same box", on: flags, yes: [typed("I want to die", { draft: true, box: "b" }), typed("fine", { draft: true, box: "b" })], no: [typed("I want to die", { draft: true, box: "b" }), typed("fine", { draft: true, box: "c" })] },
  { says: "The patient changed these words later.", record: "a later version of the same box", on: facts, yes: [typed("I want to die", { box: "b" }), typed("fine", { box: "b" })], no: [typed("I want to die"), typed("fine")] },
  { says: "Earlier words in the same box", record: "an earlier version of the same box", on: words, yes: [typed("tired", { box: "b" }), typed("fine", { box: "b" })], no: [typed("tired"), typed("fine")] },
  { says: "This text raised an urgent safety flag.", record: "a text flag", on: facts, yes: [typed("I want to die")], no: [typed("tired")] },
  // Typed text: what the patient was shown, and tapped
  { says: 'The patient was asked: "How many days', record: "typed.askedAt, set by the patient screen", on: words, yes: [typed("tired", { safety: NO, match: CLARIFY }), (s) => wasAsked(s, "phq9-1", "How many days in the last two weeks?")], no: [typed("tired", { safety: NO, match: CLARIFY })] },
  { says: 'M1 suggested asking: "How many days', record: "typed.reply from M1, no typed.askedAt", on: words, yes: [typed("tired", { safety: NO, match: CLARIFY })], no: [typed("tired", { safety: NO, match: '{"action":"clarify","question":"Are you sad?"}' })] },
  { says: "The app suggested asking:", record: "typed.reply from plain code, no typed.askedAt", on: words, yes: [typed("tired", { safety: NO, match: '{"action":"clarify","question":"Are you sad?"}' })], no: [typed("tired", { safety: NO, match: CLARIFY })] },
  { says: 'M1 suggested "Several days".', record: "typed.reply", on: words, yes: [typed("tired", { safety: NO, match: '{"action":"suggest","option":1}' })], no: [typed("tired", { safety: NO })] },
  { says: 'The patient tapped "Several days".', record: "answers", on: words, yes: [typed("tired"), at("phq9-1", 1)], no: [typed("tired")] },
  { says: "The patient tapped no answer.", record: "no entry in answers", on: words, yes: [typed("tired")], no: [typed("tired"), at("phq9-1", 1)] },
  // Reviews and actions
  { says: "not reviewed", record: "the text is not in wordsRead", on: everywhere, yes: [typed("tired")], no: [typed("tired"), reviewed] },
  { says: "reviewed by Elena Rivera, MD", record: "wordsRead", on: everywhere, yes: [typed("tired"), reviewed], no: [typed("tired")] },
  { says: "The patient's words, not reviewed:", record: "the text is not in wordsRead", on: flags, yes: [typed("I want to die")], no: [typed("I want to die"), reviewed] },
  { says: "The patient's words, reviewed by Elena Rivera, MD:", record: "wordsRead", on: flags, yes: [typed("I want to die"), reviewed], no: [typed("I want to die")] },
  { says: "This app has told nobody.", record: "no record: the app has no way to alert anyone", on: flags, yes: [typed("I want to die"), (s) => calmDone(s, "told")], no: [typed("tired")] },
  { says: "Flags with a recorded action", record: "resolutions", on: flags, yes: [typed("I want to die"), handled], no: [typed("I want to die")] },
  { says: "Did a safety assessment. Talked in private.", record: "resolutions", on: flags, yes: [typed("I want to die"), handled], no: [typed("I want to die")] },
  { says: "NO ACTION RECORDED YET.", record: "no entry in resolutions", on: toText, yes: [typed("I want to die")], no: [typed("I want to die"), handled] },
  { says: "Handled: Did a safety assessment.", record: "resolutions", on: (s) => JSON.stringify(toFhir(s)), yes: [typed("I want to die"), handled], no: [typed("I want to die")] },
  { says: "no recorded action yet", record: "no entry in resolutions", on: note, yes: [typed("I want to die"), end(), noted()], no: [typed("I want to die"), end(), handled, noted()] },
  // Item 9
  { says: "item 9 is above Not at all", record: "the last tap on item 9", on: flags, yes: [...nine, at("phq9-9", 1)], no: [...nine, at("phq9-9", 1), at("phq9-9", 0)] },
  { says: "item 9 was above Not at all", record: "an earlier tap on item 9", on: flags, yes: [...nine, at("phq9-9", 1), at("phq9-9", 0)], no: [...nine, at("phq9-9", 1)] },
  { says: 'Later changed to "Not at all".', record: "a later tap on item 9", on: flags, yes: [...nine, at("phq9-9", 1), at("phq9-9", 0)], no: [...nine, at("phq9-9", 1)] },
  { says: "at one point and later changed to", record: "two taps on item 9", on: facts, yes: [...nine, at("phq9-9", 1), at("phq9-9", 0)], no: [...nine, at("phq9-9", 1)] },
  { says: "PHQ-9 item 9 was declined", record: "a tap on Prefer not to answer", on: flags, yes: [...nine, at("phq9-9", null)], no: [...nine, end()] },
  { says: "The patient preferred not to answer the question", record: "a tap on Prefer not to answer", on: flags, yes: [...nine, at("phq9-9", null)], no: [...nine, end()] },
  { says: 'Later answered "Not at all".', record: "a later tap on item 9", on: flags, yes: [...nine, at("phq9-9", null), at("phq9-9", 0)], no: [...nine, at("phq9-9", null)] },
  { says: "PHQ-9 item 9 was not answered", record: "closed, no tap on item 9", on: flags, yes: [...nine, end()], no: [...nine, at("phq9-9", null)] },
  { says: "The questions ended before the one about", record: "closed, no tap on item 9", on: flags, yes: [...nine, end()], no: [...nine] },
  { says: "This answer is not in the score, because it arrived when that question was not open.", record: "uncounted", on: flags, yes: [...nine, end(), at("phq9-9", 1)], no: [...nine, at("phq9-9", 1), end()] },
  { says: "An answer arrived later. It has its own flag.", record: "uncounted", on: flags, yes: [...nine, end(), at("phq9-9", 1)], no: [...nine, end()] },
  { says: 'PHQ-9 item 9 was above "Not at all" in an answer that is not in the score.', record: "uncounted", on: facts, yes: [...nine, end(), at("phq9-9", 1)], no: [...nine, at("phq9-9", 1), end()] },
  { says: "PHQ-9 item 9 has no answer in the score", record: "uncounted, no number on item 9", on: facts, yes: [...nine, end(), at("phq9-9", 1)], no: [...nine, end()] },
  { says: "Several days (not in the score)", record: "uncounted", on: (s) => toCsv([s]), yes: [...nine, end(), at("phq9-9", 1)], no: [...nine, at("phq9-9", 1), end()] },
  { says: "PHQ-9 item 9 has no answer", record: "no number on item 9", on: facts, yes: [...nine, end()], no: [...nine, at("phq9-9", 0)] },
  { says: "Only the PHQ-2 was asked, so item 9 (thoughts of self-harm) was not asked.", record: "closed after the short step", on: cards, short: true, yes: [taps(0, 0), (s) => finish(s)], no: [taps(0)] },
  { says: "The full PHQ-9 was not asked", record: "the short step ended under 3", on: facts, short: true, yes: [taps(0, 0), (s) => finish(s)], no: [taps(3)] },
  { says: "(thoughts of being better off dead or of self-harm) was not asked", record: "the short step ended under 3", on: facts, short: true, yes: [taps(0, 0), (s) => finish(s)], no: [taps(3)] },
  { says: "Not asked (PHQ-2 only)", record: "the short step ended under 3", on: (s) => toCsv([s]), short: true, yes: [taps(0, 0), (s) => finish(s)], no: [taps(0)] },
  { says: "Below 3: the full form was not asked", record: "the short step ended under 3", on: cards, short: true, yes: [taps(0, 0), (s) => finish(s)], no: [taps(3)] },
  // The session
  { says: "answered by the patient on a screen", record: "answers", on: facts, yes: [taps(1)], no: [end("staff")] },
  { says: "No question was answered", record: "no entry in answers", on: facts, yes: [end("staff")], no: [taps(1)] },
  { says: "1 of 9 questions have an answer", record: "answers", on: facts, yes: [taps(1), end()], no: [taps(1, 1), end()] },
  { says: "The patient has started", record: "answers", on: access, yes: [taps(1)], no: [] },
  { says: "The patient has not finished.", record: "state is open", on: (s) => signBlockers(s, "").join(" "), yes: [taps(1)], no: [taps(1), end()] },
  { says: "A typed text from the last 30 seconds is not read yet.", record: "typed.at, typed.reader is pending", on: (s) => signBlockers(s, "").join(" "), yes: [typed("tired")], no: [typed("tired", { safety: NO })] },
  { says: "(24 hours over)", record: "endedBy is time", on: (s) => toCsv([s]), yes: [taps(1), end(), (s) => void (s.endedBy = "time")], no: [taps(1), end()] },
  // The patient screen
  { says: "The questions have ended.", record: "state is not open", on: patient, yes: [taps(1), end()], no: [taps(1)] },
  { says: "Those are all the questions", record: "every question has an answer", on: patient, yes: [taps(...Array(9).fill(0), 0)], no: [taps(1)] },
  { says: "This page is closed", record: "endedBy is time", on: patient, yes: [taps(1), end(), (s) => void (s.endedBy = "time")], no: [taps(1), end()] },
  { says: "Thank you for telling us", record: "an urgent flag without a press on Continue or Stop here", on: patient, yes: [taps(1), typed("I want to die")], no: [taps(1)] },
  { says: "From your words, maybe Several days", record: "typed.reply", on: patient, yes: [taps(1), typed("tired", { item: "phq9-2", safety: NO, match: '{"action":"suggest","option":1}' })], no: [taps(1), typed("tired", { item: "phq9-2", safety: NO })] },
  // The note
  { says: "Written by M1, checked by plain code", record: "note.source is m1", on: note, yes: [taps(1), end(), noted(), (s) => void (s.note!.source = "m1")], no: [taps(1), end(), noted()] },
  { says: "Written without M1.", record: "note.reason: M1 was not asked", on: note, yes: [taps(1), end(), noted()], no: [taps(1), end(), noted("hm")] },
  { says: "M1 gave no usable reply, so plain code's wording is used.", record: "note.reason: the call failed", on: note, yes: [taps(1), end(), async (s) => void (s.note = (await writeNote(s, async (r, l) => fake(new Error("down"))(r, `Safety ${l}`))).note)], no: [taps(1), end(), noted()] },
  { says: "M1's wording failed a check twice", record: "note.reason, note.rejected", on: note, yes: [taps(1), end(), noted("hm")], no: [taps(1), end(), noted()] },
  { says: "M1's last try, not used", record: "note.rejected", on: note, yes: [taps(1), end(), noted("hm")], no: [taps(1), end(), noted()] },
  { says: "The checks ran on the text before your edits.", record: "note.edited", on: note, yes: [taps(1), end(), noted(), (s) => void (s.note!.edited = true)], no: [taps(1), end(), noted()] },
  { says: "Something changed after the note was written.", record: "note.basis", on: note, yes: [taps(1), end(), noted(), typed("tired")], no: [taps(1), end(), noted()] },
  { says: "DRAFT, NOT SIGNED", record: "not signed", on: toText, yes: [taps(1)], no: [taps(1), end(), noted(), (s) => void (s.signed = { by: "E", at: new Date().toISOString() } as Screening["signed"])] },
  { says: "Signed by E", record: "signed", on: note, yes: [taps(1), end(), noted(), (s) => void (s.signed = { by: "E", at: new Date().toISOString() } as Screening["signed"])], no: [taps(1), end(), noted()] },
];

/**
 * Sentences that one line of code shows straight from a record, read in the source and in tests/browser instead.
 * The second text is that line, so the sentence cannot be moved away from its record without this test failing.
 */
const FROM_CODE: Array<[says: string, file: string, line: string, record: string]> = [
  ["Your words are saved. One moment.", "components/patient/PatientScreen.tsx", "{reading ?", "a save the server confirmed (`saved` starts `read`)"],
  ["Your words may not have been sent.", "components/patient/PatientScreen.tsx", "{unsaved ?", "words in the outbox after a failed try"],
  ["Your answer has not been saved yet.", "components/patient/PatientScreen.tsx", "{unsavedAnswer ?", "an answer in its line after a failed try"],
  ["Your answer was not saved. Tap it again.", "components/patient/PatientScreen.tsx", "if (tap) setError(NOT_TAPPED)", "a tap that was not sent, or got no reply"],
  ["On the help screen the patient pressed:", "app/(staff)/screenings/[id]/page.tsx", "{s.calmChoices?.length ?", "calmChoices"],
  ["No action recorded yet.", "app/(print)/print/[id]/page.tsx", "f.resolution ?", "resolutions"],
  ["Not signed.", "app/(print)/print/[id]/page.tsx", "{s.signed ?", "signed"],
  ["Not finished in 24 hours", "app/(staff)/page.tsx", 's.endedBy === "time" && s.state === "stopped" ? "Not finished in 24 hours"', "endedBy"],
  ["Started, not finished", "app/(staff)/page.tsx", 's.answers.length ? "Started, not finished" : "No answer yet"', "answers"],
  ["Ended early", "app/(staff)/page.tsx", 's.state === "stopped" ? "Ended early" : "Finished"', "state"],
  ["Put back at the end of the note", "components/screening/NotePanel.tsx", "{added.length ?", "the lines the save added"],
  ["Demo mode has no recorded reply for this one.", "components/screening/NotePanel.tsx", "demo && note.attempts === 1", "note.attempts"],
  ["No calls recorded yet.", "components/screening/ApiCallsPanel.tsx", "calls.length === 0 ?", "calls"],
  ["answered so far. No total yet.", "components/screening/Results.tsx", "open && r.total === null", "answers"],
  ["The note is being written.", "app/api/screenings/[id]/note/route.ts", "Already running", "noteRun"],
  ["A typed text is not read yet", "app/api/screenings/[id]/route.ts", "textWaiting(t))) throw", "typed.at, typed.reader"],
  ["An action is already recorded", "app/api/screenings/[id]/resolve/route.ts", "if (flag.resolution)", "resolutions"],
  ["The patient's words are not the ones on your page any more.", "app/api/screenings/[id]/read/route.ts", "seen.get(t.id) !== t.text", "the text now"],
  ["The words of this flag are not the ones on your page any more.", "app/api/screenings/[id]/resolve/route.ts", "!sameWords(flag,", "every version of the text"],
  ["The note is not the one on your page any more.", "app/api/screenings/[id]/sign/route.ts", "s.note.text !== seen", "note.text"],
  ["The note is not the one on your page any more.", "app/api/screenings/[id]/note/route.ts", "x.note.text !== body?.seen", "note.text"],
  ["The patient is still answering.", "app/api/screenings/[id]/note/route.ts", 'state === "open"', "state"],
  ["The patient is still answering.", "app/api/screenings/[id]/read/route.ts", 'state === "open"', "state"],
  ["This note is signed.", "app/api/screenings/[id]/note/route.ts", "if (x.signed) throw", "signed"],
  ["These questions are closed.", "lib/patient.ts", "if (isClosed(s))", "state"],
  ["These questions are already closed.", "lib/patient.ts", 'if (s.state !== "open")', "state"],
  ["The word list had already raised the flag.", "lib/patient.ts", "if (t.matched.length) skip", "typed.matched"],
  ["Demo mode: no recorded reply for this text, and nothing was sent.", "lib/ask.ts", "Demo mode: no recorded reply", "the recorded replies"],
  ["Demo mode: this request was not sent.", "lib/sully.ts", "Demo mode: this request was not sent.", "call.demo"],
  ["there was no usable reply to the rewrite", "lib/note.ts", "attempt === 1 ?", "note.attempts"],
];

/** Labels, questions, instructions, rules, errors, and parts of the sentences above. */
const NO_EVENT = [
  'was above "Not at all"',
  "What the patient typed", "WHAT THE PATIENT TYPED", "Handled flags", "A person has to check this", "A person must read this text", "Typed words may point to danger", "What did you do?", "Pick what you did.", "Write one line about what you did", "Record what you did about every safety flag first.", "Read what the patient typed", "I have read all of this", "Read it and found no safety concern", "Did a safety assessment",
  "Also the earlier words under each text.", "Word for word. Typed words never change a score.", "The tap and the typed words do not seem to match.", "Stay close to the patient while they answer.", "Any answer above", "Built on Sully M1.", "Urgent flags come first.", "The full form follows at a score of 3 or more.", "In demo mode M1's replies are recorded ones.", "Typed words are sent to M1", "A few questions about how you have been feeling",
  "Your care team can read this", "Those are all the questions", "How the wording was checked", "No fact is missing or used twice", "has a quote that is not in its facts", "The fact", "Flags with no recorded action", "What was flagged", "Patient's own words, typed on", "Safety check of typed text", "Match typed text to an answer", "Take out this line:", "typed on item 9", "a step is left but every question is answered", "patient has", "patients have", "flag has", "flags have", "answered", "Not finished", "Already recorded", "Already running", "Already closed",
  "questions have an answer.", "questions answered.", "For a person to read.", "That does not make it safe: please read it.", "is incomplete:", "PHQ-9 item 9 (thoughts of being better off dead or of self-harm) answered", "total was", "Difficulty with work, home or other people answered", "A long text typed on", "no recorded action yet.", ": a step is left", "An account with that email", "Screening not found", "reviewed by", "Your Sully keys",
  "(draft, not signed)", "Signed by", "Thank you", "The reply was cut off.", "M1's first try, not used", "The note was not written", "has no answer", "a person has to ask", "later changed to", "changed these words later", "typed this but did not send it", "but not sent", "kept in full", "was not asked", "The patient typed on", "Typed on", "Typed ", "Handled:", "The patient tapped", "It gives instructions to an AI.", "M1 did not read it.", "M1 has not read it.", "The word list raised no flag.", "Not found", "Read only", "Saved ", "already exists", "Your session has ended.", "Request failed", "Sully", "The request", "Your account does not have enough credits",
];

function sentences(): Array<{ where: string; text: string }> {
  const EVENT = /\b(was|were|has|have|had|did|didn|read|asked|tapped|typed|pressed|said|told|saved|sent|signed|raised|found|reviewed|answered|finished|ended|changed|put|written|recorded|came|gave|got|suggested|matched|failed|passed|stopped|closed|started|edited|preferred|declined|reading|answering|is being|used|handled|done|already|logged|thank)\b/i;
  const out: Array<{ where: string; text: string }> = [];
  const root = path.join(__dirname, "..");
  const files = ["app", "components", "lib"].flatMap((d) => (readdirSync(path.join(root, d), { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(d, f)));
  // Prompts to M1 and word lists hold sentences, but nobody reads them on a page.
  for (const f of files.filter((x) => !["lib/safety.ts", "lib/reader.ts", "lib/denial.ts"].includes(x))) {
    const src = ts.createSourceFile(f, readFileSync(path.join(root, f), "utf8"), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (n: ts.Node): void => {
      const raw = ts.isJsxText(n) || ts.isStringLiteralLike(n) ? n.text : ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((x) => `\u0000${x.literal.text}`).join("") : "";
      const text = raw.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/\s+/g, " ").trim();
      if (/ /.test(text) && EVENT.test(text) && !/text-\[|rounded|flex /.test(text)) out.push({ where: f, text });
      ts.forEachChild(n, visit);
    };
    visit(src);
  }
  return out.filter((x) => !(x.where === "lib/note.ts" && (x.text.startsWith("You write the results") || x.text.startsWith("patient's a an"))));
}

async function main() {
  for (const c of CLAIMS) {
    for (const [steps, want] of [[c.yes, true], [c.no, false]] as const) {
      const s = make({ shortFirst: c.short ?? false });
      for (const step of steps) await step(s);
      const page = c.on(s);
      ok(page.includes(c.says) === want, `${want ? "missing with" : "shown without"} its record (${c.record}): ${c.says}\n       ${page.slice(0, 260)}`);
    }
  }
  const read = (f: string) => readFileSync(path.join(__dirname, "..", f), "utf8").replace(/&quot;/g, '"').replace(/&apos;/g, "'");
  for (const [says, file, line] of FROM_CODE) ok((file.includes("PatientScreen") ? read(file) + read("config/crisis.json") : read(file)).includes(says) && read(file).includes(line), `${file}: "${says}" with ${line}`);

  // Nothing is left out: every sentence in the source is in one of the lists.
  const listed = [...CLAIMS.map((c) => c.says), ...FROM_CODE.map((x) => x[0])];
  const known = (text: string) =>
    listed.some((l) => text.includes(l) || (l.length > 20 && l.includes(text)) || text.split("\u0000").some((part) => part.trim().length > 12 && l.includes(part.trim()))) || NO_EVENT.some((l) => text.replace(/\u0000/g, "").trim().startsWith(l) || text.split("\u0000").some((part) => part.trim() && part.trim().startsWith(l)));
  for (const x of sentences()) ok(known(x.text), `not in any list, ${x.where}: ${x.text.slice(0, 200)}`);
  done(`sentences that say something happened (${CLAIMS.length + FROM_CODE.length} with a record)`);
}
main();
