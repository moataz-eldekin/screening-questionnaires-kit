/**
 * Safety flags, worked out from the logs every time. The logs are append-only, so a flag cannot go away:
 * changing an answer, typing something else or M1's reading never removes one. Only a clinician's
 * recorded action marks it as handled, and it stays on the page after that.
 */
import { PATIENT_LINK_HOURS } from "./config";
import { needsFull } from "./flow";
import { ITEM9, itemName, optionLabel } from "./instruments";
import { textUnread, textUrgent } from "./typed";
import type { SafetyFlag, Screening } from "./types";

type Live = Pick<Screening, "answers" | "typed" | "plan" | "state" | "resolutions" | "createdAt">;

export function isExpired(s: Pick<Screening, "createdAt">, now = Date.now()): boolean {
  return now - Date.parse(s.createdAt) > PATIENT_LINK_HOURS * 3_600_000;
}
/** Ended by the patient or by staff, or left open for more than 24 hours. */
export function isClosed(s: Pick<Screening, "state" | "createdAt">, now = Date.now()): boolean {
  return s.state !== "open" || isExpired(s, now);
}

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
      title: `PHQ-9 item 9 ${last.value ? "is" : "was"} above Not at all`,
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
        detail: `Typed ${t.draft ? "but not sent " : ""}on ${itemName(t.item)}. Why: ${why}. Talk with the patient now.`,
        quote: t.text,
        at: t.at,
      });
    } else if (textUnread(t, now)) {
      flags.push({
        id: `unread-${t.id}`,
        level: "check",
        kind: "unread_text",
        title: "A person must read this text",
        detail: `Typed on ${itemName(t.item)}. ${t.instruction ? "It gives instructions to an AI, so M1's reading of it is not trusted." : t.partly && t.reader !== "skipped" ? "It is long, and M1 read only the first part." : (t.readerNote ?? (t.draft ? "It was typed but not sent, so M1 did not read it." : "M1 did not read it."))} The word list found nothing, and that does not make it safe.`,
        quote: t.text,
        at: t.at,
      });
    }
  }

  if (s.plan.instruments.includes("phq9")) {
    const early = !last && isClosed(s, now) && item9Due(s);
    for (const a of nine.filter((x) => x.value === null)) {
      const changed = last.id !== a.id && last.value !== null ? ` Later answered "${optionLabel(ITEM9, last.value)}". The flag stays.` : "";
      flags.push(unanswered(`item9-none-${a.id}`, `The patient preferred not to answer the question about thoughts of being better off dead or of self-harm.${changed} Ask in person.`, a.at));
    }
    if (early) {
      const at = s.answers[s.answers.length - 1]?.at ?? new Date(now).toISOString();
      flags.push(unanswered("item9-none-early", "The questions ended before the one about thoughts of being better off dead or of self-harm. Ask in person.", at));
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

/** Item 9 is due unless the short step was completed below 3 and nothing asked for the full PHQ-9. */
function item9Due(s: Live): boolean {
  return needsFull(s, "phq9") || ["phq9-1", "phq9-2"].some((id) => !s.answers.some((a) => a.item === id));
}

export function openFlags(s: Live, now = Date.now()): SafetyFlag[] {
  return flagsOf(s, now).filter((f) => !f.resolution);
}
/** Urgent flags the patient has not seen the calm screen for yet. */
export function calmDue(s: Live & Pick<Screening, "calmSeen">): string[] {
  return flagsOf(s).filter((f) => f.level === "urgent" && !s.calmSeen.includes(f.id)).map((f) => f.id);
}
