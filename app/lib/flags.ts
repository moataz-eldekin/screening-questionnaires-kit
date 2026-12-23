/**
 * Safety flags, worked out from the logs every time. The logs are append-only, so a flag cannot go away:
 * changing an answer, typing something else or M1's reading never removes one. Only a clinician's
 * recorded action marks it as handled, and it stays on the page after that.
 */
import { ITEM9, itemName, optionLabel } from "./instruments";
import type { SafetyFlag, Screening, TypedText } from "./types";

/** M1 replies within 20 seconds or not at all. After this long, "not read yet" means a person has to read it. */
export const PENDING_MS = 30_000;

/** Typed text that raises an urgent flag: the plain-code list or M1 found something. Either is enough. */
export function textUrgent(t: TypedText): boolean {
  return t.matched.length > 0 || t.reader === "concern";
}
/** Typed text a person must read because no check could clear it. */
export function textUnread(t: TypedText, now = Date.now()): boolean {
  if (textUrgent(t)) return false;
  if (t.instruction || t.reader === "failed" || t.reader === "skipped") return true;
  return t.reader === "pending" && now - Date.parse(t.at) > PENDING_MS;
}
export function textFlagged(t: TypedText): boolean {
  return textUrgent(t) || t.instruction || t.reader === "failed" || t.reader === "skipped";
}

type Live = Pick<Screening, "answers" | "typed" | "plan" | "state" | "resolutions">;

export function flagsOf(s: Live, now = Date.now()): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const nine = s.answers.filter((a) => a.item === ITEM9);
  const last = nine[nine.length - 1];

  for (const a of nine) {
    if (a.value === null || a.value === 0) continue;
    const changed = last && last.id !== a.id && last.value !== a.value ? ` Later changed to "${optionLabel(ITEM9, last.value)}". The flag stays.` : "";
    flags.push({
      id: `item9-${a.id}`,
      level: "urgent",
      kind: "item9",
      title: "PHQ-9 item 9 is above Not at all",
      detail: `Thoughts of being better off dead or of hurting themselves: "${optionLabel(ITEM9, a.value)}".${changed} See the patient now, whatever the total is.`,
      at: a.at,
    });
  }

  for (const t of s.typed) {
    if (textUrgent(t)) {
      const on9 = t.item === ITEM9;
      const why = t.matched.length ? (on9 && t.matched.includes(ON_ITEM9) ? "typed on item 9 instead of a plain no" : `the word list matched: ${t.matched.join(", ")}`) : `M1 found a possible concern${t.readerWords ? `: "${t.readerWords}"` : ""}`;
      flags.push({
        id: `text-${t.id}`,
        level: "urgent",
        kind: "text",
        title: "Typed words may point to danger",
        detail: `Typed on ${itemName(t.item)}. Why: ${why}. Talk with the patient now.`,
        quote: t.text,
        at: t.at,
      });
    } else if (textUnread(t, now)) {
      flags.push({
        id: `unread-${t.id}`,
        level: "check",
        kind: "unread_text",
        title: "A person must read this text",
        detail: `Typed on ${itemName(t.item)}. ${t.instruction ? "It gives instructions to an AI, so M1's reading of it is not trusted." : (t.readerNote ?? "M1 did not read it.")} The word list found nothing, and that does not make it safe.`,
        quote: t.text,
        at: t.at,
      });
    }
  }

  if (s.plan.instruments.includes("phq9")) {
    const early = s.state === "stopped" && !last && !phqShortDone(s);
    for (const a of nine.filter((x) => x.value === null)) {
      const changed = last.id !== a.id && last.value !== null ? ` Later answered "${optionLabel(ITEM9, last.value)}". The flag stays.` : "";
      flags.push(unanswered(`item9-none-${a.id}`, `The patient preferred not to answer the question about thoughts of being better off dead or of self-harm.${changed} Ask in person.`, a.at));
    }
    if (early) {
      const at = s.answers[s.answers.length - 1]?.at ?? new Date(now).toISOString();
      flags.push(unanswered("item9-none-early", "The screening ended before the question about thoughts of being better off dead or of self-harm. Ask in person.", at));
    }
  }

  return flags
    .map((f) => ({ ...f, resolution: s.resolutions[f.id] }))
    .sort((a, b) => Number(Boolean(a.resolution)) - Number(Boolean(b.resolution)) || Number(a.level === "check") - Number(b.level === "check") || a.at.localeCompare(b.at));
}

export const ON_ITEM9 = "typed on item 9";

function unanswered(id: string, detail: string, at: string): SafetyFlag {
  return { id, level: "check", kind: "item9_unanswered", title: "PHQ-9 item 9 was not answered", detail, at };
}

/** The short step was completed below 3, so the full PHQ-9 (and item 9) was never due. */
function phqShortDone(s: Live): boolean {
  if (!s.plan.shortFirst || s.typed.some(textFlagged)) return false;
  const v = ["phq9-1", "phq9-2"].map((id) => s.answers.filter((a) => a.item === id).pop()?.value);
  return v.every((x) => typeof x === "number") && (v[0] as number) + (v[1] as number) < 3;
}

export function openFlags(s: Live, now = Date.now()): SafetyFlag[] {
  return flagsOf(s, now).filter((f) => !f.resolution);
}
/** Urgent flags the patient has not seen the calm screen for yet. */
export function calmDue(s: Live & Pick<Screening, "calmSeen">): string[] {
  return flagsOf(s).filter((f) => f.level === "urgent" && !s.calmSeen.includes(f.id)).map((f) => f.id);
}
