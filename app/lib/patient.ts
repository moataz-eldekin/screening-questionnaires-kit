/**
 * Everything the patient can do, as plain functions on a screening. The API routes, the samples and the
 * eval all use these, so they behave the same.
 */
import { randomUUID } from "node:crypto";
import crisis from "../config/crisis.json";
import { MAX_READ_PER_ITEM, MAX_READ_PER_SCREENING, MAX_TYPED, MAX_TYPED_CHARS, PATIENT_LINK_HOURS } from "./config";
import { calmDue } from "./flags";
import { currentItem, steps } from "./flow";
import { DIFFICULTY, instrumentOf, INSTRUMENTS, ITEM9, itemText, optionsFor } from "./instruments";
import { matchRequest, parseMatch, parseSafety, safetyRequest } from "./reader";
import { checkTyped, isPlainNo, looksLikeInstruction } from "./safety";
import { latest } from "./score";
import { SullyError, type ChatRequest, type ChatResult } from "./sully";
import type { ApiCall, Screening, TypedText } from "./types";

export type Ask = (request: ChatRequest, label: string) => Promise<ChatResult>;
export class PatientError extends Error {}

export function isExpired(s: Screening, now = Date.now()): boolean {
  return now - Date.parse(s.createdAt) > PATIENT_LINK_HOURS * 3_600_000;
}

function needOpen(s: Screening): void {
  if (s.state !== "open" || isExpired(s)) throw new PatientError("These questions are closed. Please ask a staff member.");
}

/** Only the question on the screen, or one the patient already answered and went back to. */
function needShown(s: Screening, item: string): void {
  if (item !== currentItem(s) && !(steps(s).includes(item) && latest(s.answers).has(item))) throw new PatientError("That question is not on the screen. Reload the page.");
}

/** One tap. value null means "Prefer not to answer". */
export function tap(s: Screening, item: string, value: number | null, at = new Date().toISOString()): void {
  needOpen(s);
  needShown(s, item);
  if (value !== null && !optionsFor(item).some((o) => o.value === value)) throw new PatientError("That is not one of the answers.");
  const reply = s.typed.filter((t) => t.item === item).pop()?.reply;
  s.answers.push({ id: randomUUID().slice(0, 8), item, value, at, ...(reply?.kind === "suggest" ? { suggested: reply.option } : {}) });
}

/** Keeps the text word for word and runs the word list. This happens before any request to M1. */
export function addTyped(s: Screening, item: string, text: string, at = new Date().toISOString()): TypedText {
  needOpen(s);
  needShown(s, item);
  const kept = text.replace(/\r/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();
  if (!kept) throw new PatientError("Type a few words, or tap an answer.");
  if (kept.length > MAX_TYPED_CHARS * 4) throw new PatientError("That is too long to save. Please shorten it, or tell a staff member.");
  if (s.typed.length >= MAX_TYPED) throw new PatientError("There is no room for more text here. Please tell a staff member.");
  const before = s.typed[s.typed.length - 1]?.text;
  const matched = checkTyped(item, kept, before);
  const t: TypedText = { id: randomUUID().slice(0, 8), item, text: kept, at, matched, instruction: looksLikeInstruction(kept), reader: "pending" };
  const read = s.typed.filter((x) => x.reader !== "skipped");
  if (matched.length) {
    t.reader = "skipped";
    t.readerNote = "The word list had already raised the flag.";
    t.reply = { kind: "tap" };
  } else if (item === ITEM9 && isPlainNo(kept)) {
    t.reader = "clear";
    t.readerNote = "A plain no, read by plain code. Not an answer: the patient still has to tap.";
    t.reply = { kind: "tap" };
  } else if (read.length >= MAX_READ_PER_SCREENING || read.filter((x) => x.item === item).length >= MAX_READ_PER_ITEM) {
    t.reader = "skipped";
    t.readerNote = "Over the reading limit, so M1 did not read it.";
    t.reply = { kind: "tap" };
  }
  s.typed.push(t);
  return t;
}

export type Reading = Partial<Pick<TypedText, "instruction">> & Pick<TypedText, "reader" | "readerWords" | "readerNote" | "reply"> & { calls: ApiCall[] };

/** M1 reads one saved text: the safety check and the answer match, at the same time. Never retried. */
export async function readTyped(s: Screening, t: TypedText, ask: Ask): Promise<Reading> {
  const index = s.typed.findIndex((x) => x.id === t.id);
  const earlier = s.typed.slice(0, index < 0 ? undefined : index);
  const calls: ApiCall[] = [];
  const run = async (request: ChatRequest, label: string): Promise<ChatResult | undefined> => {
    try {
      const r = await ask(request, label);
      calls.push(r.call);
      return r;
    } catch (err) {
      if (err instanceof SullyError) calls.push(err.call);
      return undefined;
    }
  };
  const [safety, match] = await Promise.all([
    run(safetyRequest(t.item, t.text, earlier.map((x) => x.text)), "Safety check of typed text"),
    // Text that gives an AI instructions gets no suggestion.
    t.instruction ? undefined : run(matchRequest(t.item, t.text, earlier.filter((x) => x.item === t.item).map((x) => x.text)), "Match typed text to an answer"),
  ]);
  const verdict = safety && parseSafety(safety.content, safety.finishReason);
  if (!verdict) return { reader: "failed", readerNote: "M1 gave no usable reading.", reply: { kind: "tap" }, calls };
  if (verdict.concern) return { reader: "concern", readerWords: verdict.words, readerNote: verdict.why, reply: { kind: "tap" }, calls };
  if (verdict.ai) return { instruction: true, reader: "clear", readerNote: verdict.why, reply: { kind: "tap" }, calls };
  return { reader: "clear", readerNote: verdict.why, reply: match ? parseMatch(match.content) : { kind: "tap" }, calls };
}

export function applyReading(s: Screening, id: string, r: Reading): void {
  const t = s.typed.find((x) => x.id === id);
  if (!t) return;
  s.calls.push(...r.calls);
  // A saved concern is never replaced by a later, calmer reading.
  if (t.reader !== "pending") return;
  Object.assign(t, { reader: r.reader, readerWords: r.readerWords, readerNote: r.readerNote, reply: r.reply, instruction: t.instruction || r.instruction === true });
}

/** The patient pressed the button on the calm screen. Staff still have to handle the flag. */
export function calmDone(s: Screening): void {
  s.calmSeen = [...new Set([...s.calmSeen, ...calmDue(s)])];
}

export function finish(s: Screening, at = new Date().toISOString()): void {
  needOpen(s);
  if (currentItem(s)) throw new PatientError("There is still a question to answer.");
  Object.assign(s, { state: "finished", endedBy: "patient", endedAt: at });
}

export function stop(s: Screening, by: "patient" | "staff", at = new Date().toISOString()): void {
  if (s.state !== "open") throw new PatientError("These questions are already closed.");
  Object.assign(s, { state: currentItem(s) ? "stopped" : "finished", endedBy: by, endedAt: at });
}

// ---------- What the patient screen gets ----------

export type PatientQuestion = {
  item: string;
  /** The published words above the question. */
  stem: string;
  form: string;
  text: string;
  options: Array<{ value: number; label: string }>;
  number: number;
  of: number;
  answer?: number | null;
  suggested?: number;
  ask?: string;
  hasPrevious: string | null;
};
export type PatientView = { state: "open" | "done" | "closed"; calm: boolean; question?: PatientQuestion; review: boolean; crisis: typeof crisis };

/** No score, no flag, no name and no staff text ever goes to the patient screen. */
export function patientView(s: Screening, at?: string): PatientView {
  const calm = calmDue(s).length > 0;
  if (s.state !== "open") return { state: "done", calm, review: false, crisis };
  if (isExpired(s)) return { state: "closed", calm, review: false, crisis };
  const list = steps(s);
  const last = latest(s.answers);
  const now = currentItem(s);
  const item = at && list.includes(at) && last.has(at) ? at : now;
  if (!item) return { state: "open", calm, review: true, crisis };
  const i = list.indexOf(item);
  const typed = s.typed.filter((t) => t.item === item).pop();
  const ins = instrumentOf(item);
  return {
    state: "open",
    calm,
    review: false,
    crisis,
    question: {
      item,
      stem: item === DIFFICULTY.id ? "" : (ins ?? INSTRUMENTS[0]).stem,
      form: ins ? ins.title : "One more question",
      text: itemText(item),
      options: optionsFor(item).map(({ value, label }) => ({ value, label })),
      number: i + 1,
      of: list.length,
      answer: last.get(item)?.value,
      suggested: typed?.reply?.kind === "suggest" ? typed.reply.option : undefined,
      ask: typed?.reply?.kind === "clarify" ? typed.reply.question : undefined,
      hasPrevious: i > 0 ? list[i - 1] : null,
    },
  };
}

