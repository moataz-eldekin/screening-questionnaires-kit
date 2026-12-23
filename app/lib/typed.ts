/** What a typed text means for the flags, and whether a clinician has read it. */
import type { Screening, TypedText } from "./types";

/** M1 replies within 20 seconds or not at all. After this long, "not read yet" means a person has to read it. */
export const PENDING_MS = 30_000;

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
export function textFlagged(t: TypedText): boolean {
  return textUrgent(t) || unclear(t);
}

/** A clinician pressed "I have read all of this" while this text was on the page. A later text needs its own. */
export function textReviewed(s: Pick<Screening, "wordsRead">, t: TypedText): boolean {
  return s.wordsRead?.ids.includes(t.id) ?? false;
}
/** "reviewed by Elena Rivera, MD" or "not reviewed". Goes next to the words wherever they leave the app. */
export function reviewMark(s: Pick<Screening, "wordsRead">, t: TypedText): string {
  return textReviewed(s, t) ? `reviewed by ${s.wordsRead!.by}` : "not reviewed";
}
