/** What a typed text means for the flags, and whether a clinician has read it. */
import type { Screening, TypedText } from "./types";

/** M1 replies within 20 seconds or not at all. After this long, "not read yet" means a person has to read it. */
export const PENDING_MS = 30_000;

/** One text box: the latest words, and every earlier version that is kept under them. */
export type Entry = { last: TypedText; earlier: TypedText[] };

/** Everything typed, one entry per text box. A text without a box is an entry of its own. */
export function entriesOf(typed: TypedText[]): Entry[] {
  const boxes = new Map<string, TypedText[]>();
  for (const t of typed) {
    const key = t.box ? `${t.item} ${t.box}` : `id ${t.id}`;
    boxes.set(key, [...(boxes.get(key) ?? []), t]);
  }
  return [...boxes.values()].map((all) => {
    const versions = [...all].sort((a, b) => (a.n ?? 0) - (b.n ?? 0));
    return { last: versions[versions.length - 1], earlier: versions.slice(0, -1) };
  });
}

/** Every word and sign of `text` is also in `later`. The last word may have been cut short by a pause. */
export function holdsAll(later: string, text: string): boolean {
  const parts = (x: string) => x.toLowerCase().match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}.,!'"-]/gu) ?? [];
  const have = parts(later);
  return parts(text).every((w, i, all) => {
    const at = have.findIndex((h) => (i === all.length - 1 ? h.startsWith(w) : h === w));
    if (at >= 0) have.splice(at, 1);
    return at >= 0;
  });
}

/** Typed text that raises an urgent flag: the plain-code list or M1 found something. Either is enough. */
export function textUrgent(t: TypedText): boolean {
  return t.matched.length > 0 || t.reader === "concern";
}
/** Typed text no check could clear, apart from a reading that is still on its way. */
const unclear = (t: TypedText) => t.instruction || t.partly === true || t.reader === "failed" || t.reader === "skipped";

/** Typed text a person must read because no check could clear it. */
export function textUnread(t: TypedText, now = Date.now()): boolean {
  if (textUrgent(t)) return false;
  return unclear(t) || (t.reader === "pending" && now - Date.parse(t.at) > PENDING_MS);
}

/** M1 gave a reading of it. A plain no on item 9 is cleared by plain code, so `clear` alone does not say this. */
export const readByM1 = (t: TypedText) => Boolean(t.readAt) && (t.reader === "clear" || t.reader === "concern");

/** Why a person has to read it. Says only what happened. */
export function whyUnread(t: TypedText): string {
  const read = readByM1(t);
  const why = [
    ...(t.instruction ? [read ? "It gives instructions to an AI, so M1's reading of it is not trusted." : "It gives instructions to an AI."] : []),
    ...(t.partly && read ? ["It is long, and M1 read only the first part."] : []),
    ...(read ? [] : [t.reader === "pending" ? (t.draft ? "It was typed but not sent, so M1 did not read it." : "M1 has not read it.") : (t.readerNote ?? "M1 did not read it.")]),
  ];
  return why.join(" ");
}

/**
 * Saved in the last 30 seconds, not read yet and without a flag. After that it is a flag. No signing and no deleting
 * meanwhile. An urgent text has its flag at once, and that flag alone decides: open it blocks, handled it does not.
 */
export function textWaiting(t: TypedText, now = Date.now()): boolean {
  return t.reader === "pending" && !textUrgent(t) && !textUnread(t, now);
}
/** Text that asks for the full PHQ-9. A text that came after the end does not: the questions are over. */
export function asksFull(t: TypedText): boolean {
  return !t.late && (textUrgent(t) || unclear(t));
}

/** A clinician pressed "I have read all of this" while this text was on the page. A later text needs its own. */
export function textReviewed(s: Pick<Screening, "wordsRead">, t: TypedText): boolean {
  return s.wordsRead?.ids.includes(t.id) ?? false;
}
/** "reviewed by Elena Rivera, MD" or "not reviewed", and "typed, not sent" for a draft. Goes next to the words wherever they leave the app. */
export function reviewMark(s: Pick<Screening, "wordsRead">, t: TypedText): string {
  return `${t.draft ? "typed, not sent, " : ""}${textReviewed(s, t) ? `reviewed by ${s.wordsRead!.by}` : "not reviewed"}`;
}
