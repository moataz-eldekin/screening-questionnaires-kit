/**
 * Everything the patient can do, as plain functions on a screening. The API routes, the samples and the
 * eval all use these, so they behave the same.
 */
import { randomUUID } from "node:crypto";
import crisis from "../config/crisis.json";
import { MAX_M1_CHARS, MAX_READ_PER_ITEM, MAX_READ_PER_SCREENING, PATIENT_LINK_HOURS } from "./config";
import { calmDue, isClosed, isExpired } from "./flags";
import { currentItem, steps } from "./flow";
import { DIFFICULTY, instrumentOf, INSTRUMENTS, ITEM9, itemText, optionsFor } from "./instruments";
import { matchRequest, parseMatch, parseSafety, safetyRequest } from "./reader";
import { checkTyped, isPlainNo, looksLikeInstruction } from "./safety";
import { latest } from "./score";
import { SullyError, type ChatRequest, type ChatResult } from "./sully";
import { PENDING_MS, textReviewed, textUnread } from "./typed";
import type { ApiCall, CalmChoice, Screening, TypedText } from "./types";

export type Ask = (request: ChatRequest, label: string) => Promise<ChatResult>;
export class PatientError extends Error {}

/** A screening left open for more than 24 hours has ended. The store calls this on every read, so staff see it as ended. */
export function closeExpired(s: Screening, now = Date.now()): Screening {
  if (s.state !== "open" || !isExpired(s, now)) return s;
  const at = new Date(Date.parse(s.createdAt) + PATIENT_LINK_HOURS * 3_600_000).toISOString();
  return { ...s, state: currentItem(s) ? "stopped" : "finished", endedBy: "time", endedAt: at };
}

function needOpen(s: Screening): void {
  if (isClosed(s)) throw new PatientError("These questions are closed. Please ask a staff member.");
}

/** Only the question on the screen, or one the patient already answered and went back to. */
const onScreen = (s: Screening, item: string) => item === currentItem(s) || (steps(s).includes(item) && latest(s.answers).has(item));
function needShown(s: Screening, item: string): void {
  if (!onScreen(s, item)) throw new PatientError("That question is not on the screen. Reload the page.");
}

/**
 * One tap. value null means "Prefer not to answer". `sent`: the screen's own id for it. The screen sends an answer to
 * item 9 again until it is saved, so the same id twice is one answer.
 * Item 9 above "Not at all" is never refused. When the question is not open any more it does not count, but the flag is there.
 */
export function tap(s: Screening, item: string, value: number | null, at = new Date().toISOString(), sent?: string): void {
  if (sent && [...s.answers, ...(s.uncounted ?? [])].some((a) => a.sent === sent)) return;
  const valid = value === null || optionsFor(item).some((o) => o.value === value);
  if (item === ITEM9 && value && valid && s.plan.instruments.includes("phq9") && (isClosed(s) || !onScreen(s, item))) {
    s.uncounted = [...(s.uncounted ?? []), { id: randomUUID().slice(0, 8), item, value, at, sent }];
    return;
  }
  needOpen(s);
  needShown(s, item);
  if (!valid) throw new PatientError("That is not one of the answers.");
  const reply = s.typed.filter((t) => t.item === item).pop()?.reply;
  s.answers.push({ id: randomUUID().slice(0, 8), item, value, at, ...(sent ? { sent } : {}), ...(reply?.kind === "suggest" ? { suggested: reply.option } : {}) });
}

/** The question a text belongs to. An address that names no real question must not lose the words. */
function itemFor(s: Screening, item: string): string {
  if (item === DIFFICULTY.id || instrumentOf(item)) return item;
  return currentItem(s) ?? s.answers[s.answers.length - 1]?.item ?? steps(s)[0];
}

/** A clinician already acted on this entry or read it, so its words may not change any more. */
const handled = (s: Screening, t: TypedText) => Boolean(s.resolutions[`text-${t.id}`] || s.resolutions[`unread-${t.id}`] || textReviewed(s, t));

/**
 * Keeps the text word for word and runs the word list on all of it, before any request to M1.
 * Text is never refused, except when it is empty: not after the questions ended, not from a second tab,
 * and not for its length. What M1 will not read goes to a person.
 *
 * `draft` = still in the box, not sent. A later text from the same box that holds all of the draft takes its
 * place. Any other change is a new version of the entry, so no words get lost. `n` is the order of typing:
 * a request that arrives late, or twice, never becomes the latest version.
 */
export function addTyped(s: Screening, where: string, text: string, at = new Date().toISOString(), from: { box?: string; draft?: boolean; n?: number } = {}): TypedText {
  const kept = text.replace(/\r/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, " ").trim();
  if (!kept) throw new PatientError("Type a few words, or tap an answer.");
  const item = itemFor(s, where);
  const late = isClosed(s);
  const versions = from.box ? s.typed.filter((x) => x.box === from.box && x.item === item).sort((a, b) => (a.n ?? 0) - (b.n ?? 0)) : [];
  const old = versions[versions.length - 1];
  const behind = old?.n !== undefined && from.n !== undefined && from.n <= old.n;
  // The same words again, for example because the first reply never arrived.
  const had = behind ? versions.find((x) => x.text.includes(kept) && (from.draft || !x.draft)) : old && old.text === kept && (from.draft || !old.draft) ? old : undefined;
  if (had) {
    if (!behind && from.n !== undefined) had.n = from.n;
    return had;
  }
  const grows = !behind && old?.draft && kept.includes(old.text) && !handled(s, old) && Boolean(old.late) === late ? old : undefined;
  const others = s.typed.filter((x) => x !== grows);
  const before = others[others.length - 1]?.text;
  const matched = checkTyped(item, kept, before, from.draft);
  const t: TypedText = grows ?? { id: randomUUID().slice(0, 8), item, text: kept, at, matched: [], instruction: false, reader: "pending", ...(from.box ? { box: from.box } : {}) };
  // A match is never taken back.
  if (from.n !== undefined) t.n = from.n;
  Object.assign(t, { text: kept, at, matched: [...new Set([...t.matched, ...matched])], instruction: t.instruction || looksLikeInstruction(kept) });
  if (kept.length > MAX_M1_CHARS) t.partly = true;
  if (late) t.late = true;
  if (from.draft) t.draft = true;
  else delete t.draft;
  if (!grows) s.typed.push(t);
  if (t.draft) return t;

  const read = others.filter((x) => x.reader !== "skipped" && !x.draft);
  const skip = (reader: "clear" | "skipped", why: string) => Object.assign(t, { reader, readerNote: why, reply: { kind: "tap" } });
  if (t.matched.length) skip("skipped", "The word list had already raised the flag.");
  else if (item === ITEM9 && isPlainNo(kept)) skip("clear", "A plain no, read by plain code. Not an answer: the patient still has to tap.");
  else if (t.late) skip("skipped", "It came after the questions had ended, so M1 did not read it.");
  else if (read.length >= MAX_READ_PER_SCREENING || read.filter((x) => x.item === item).length >= MAX_READ_PER_ITEM) skip("skipped", "Over the reading limit, so M1 did not read it.");
  return t;
}

/**
 * True once for a sent text that M1 has to read. The page asks for the reading after the text is saved. If it asks
 * too late or never, the text is already waiting for a person.
 */
export function startReading(s: Screening, id: string, now = Date.now()): TypedText | undefined {
  const t = s.typed.find((x) => x.id === id);
  if (!t || t.draft || t.readAt || t.reader !== "pending" || now - Date.parse(t.at) > PENDING_MS) return undefined;
  t.readAt = new Date(now).toISOString();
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
    // Text that gives an AI instructions, or that M1 sees only a part of, gets no suggestion.
    t.instruction || t.partly ? undefined : run(matchRequest(t.item, t.text, earlier.filter((x) => x.item === t.item).map((x) => x.text)), "Match typed text to an answer"),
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
  t.readAt ??= new Date().toISOString();
  Object.assign(t, { reader: r.reader, readerWords: r.readerWords, readerNote: r.readerNote, reply: r.reply, instruction: t.instruction || r.instruction === true });
  // A signed screening keeps its form. The text has its own flag.
  if (s.signed) t.late = true;
}

/** The patient's screen showed this question. Only then may staff read that the patient was asked. */
export function wasAsked(s: Screening, item: string, question: string, at = new Date().toISOString()): void {
  const t = s.typed.filter((x) => x.item === item && x.reply?.kind === "clarify" && x.reply.question === question).pop();
  if (t) t.askedAt ??= at;
}

/** The buttons as the patient sees them, for staff. */
export const CALM_LABELS: Record<CalmChoice, string> = { told: crisis.calm.told, continue: crisis.calm.continue, stop: crisis.calm.stop };

/**
 * The patient pressed a button on the calm screen. No button handles the flag: staff still have to.
 * "told" is only written down, and the screen stays until the patient picks what comes next.
 */
export function calmDone(s: Screening, choice?: CalmChoice, at = new Date().toISOString()): void {
  if (choice) s.calmChoices = [...(s.calmChoices ?? []), { choice, at }];
  if (choice === "told") return;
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
export type PatientView = {
  state: "open" | "done" | "closed";
  calm: boolean;
  question?: PatientQuestion;
  /** All questions have an answer. `previous` is the last one, for the Back button. */
  review: boolean;
  previous?: string;
  /** Fixed app text, shown when M1 did not read what the patient typed. */
  notice?: string;
  crisis: typeof crisis;
};

/** No score, no flag, no name and no staff text ever goes to the patient screen. */
export function patientView(s: Screening, at?: string, justTyped?: string): PatientView {
  const calm = calmDue(s).length > 0;
  const sent = s.typed.find((t) => t.id === justTyped);
  const noticeFor = (t?: TypedText) => (t && textUnread(t) ? { notice: crisis.careTeam } : {});
  if (isClosed(s)) return { state: s.endedBy === "time" || s.state === "open" ? "closed" : "done", calm, review: false, ...noticeFor(sent), crisis };
  const list = steps(s);
  const last = latest(s.answers);
  const now = currentItem(s);
  const item = at && list.includes(at) && last.has(at) ? at : now;
  if (!item) return { state: "open", calm, review: true, previous: list[list.length - 1], ...noticeFor(sent), crisis };
  const i = list.indexOf(item);
  const typed = s.typed.filter((t) => t.item === item).pop();
  const ins = instrumentOf(item);
  return {
    state: "open",
    calm,
    review: false,
    ...noticeFor(sent ?? typed),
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

