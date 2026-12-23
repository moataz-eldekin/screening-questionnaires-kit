/**
 * Safety flags, worked out from the logs every time. The logs are append-only, so a flag cannot go away:
 * changing an answer, typing something else or M1's reading never removes one. Only a clinician's
 * recorded action marks it as handled, and it stays on the page after that.
 */
import { PATIENT_LINK_HOURS } from "./config";
import { needsFull } from "./flow";
import { ITEM9, itemName, optionLabel } from "./instruments";
import { ON_ITEM9 } from "./safety";
import { entriesOf, holdsAll, readByM1, textUnread, textUrgent, whyUnread, type Entry } from "./typed";
import type { SafetyFlag, Screening, TypedText } from "./types";

type Live = Pick<Screening, "answers" | "uncounted" | "typed" | "plan" | "state" | "resolutions" | "createdAt">;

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

  for (const a of s.uncounted ?? []) {
    flags.push({
      id: `item9-${a.id}`,
      level: "urgent",
      kind: "item9",
      title: "PHQ-9 item 9 was above Not at all",
      detail: `Thoughts of being better off dead or of hurting themselves: "${optionLabel(ITEM9, a.value)}". This answer is not in the score, because it arrived when that question was not open. See the patient now, whatever the total is.`,
      at: a.at,
    });
  }

  for (const e of entriesOf(s.typed)) flags.push(...textFlags(s, e, now));

  if (s.plan.instruments.includes("phq9")) {
    const early = !last && isClosed(s, now) && item9Due(s);
    for (const a of nine.filter((x) => x.value === null)) {
      const changed = last.id !== a.id && last.value !== null ? ` Later answered "${optionLabel(ITEM9, last.value)}". The flag stays.` : "";
      flags.push(unanswered(`item9-none-${a.id}`, "PHQ-9 item 9 was declined", `The patient preferred not to answer the question about thoughts of being better off dead or of self-harm.${changed} Ask in person.`, a.at));
    }
    if (early) {
      const at = s.answers[s.answers.length - 1]?.at ?? new Date(now).toISOString();
      flags.push(unanswered("item9-none-early", "PHQ-9 item 9 was not answered", `The questions ended before the one about thoughts of being better off dead or of self-harm.${s.uncounted?.length ? " An answer arrived later. It has its own flag." : ""} Ask in person.`, at));
    }
  }

  return flags
    .map((f) => ({ ...f, resolution: s.resolutions[f.id] }))
    .sort((a, b) => Number(Boolean(a.resolution)) - Number(Boolean(b.resolution)) || Number(a.level === "check") - Number(b.level === "check") || a.at.localeCompare(b.at));
}

/**
 * The flags of one text box. Every version is looked at, so correcting or deleting words removes nothing.
 * Versions that raise the same thing share one flag, which shows the newest of those words. A version that
 * matches something new, or that came after a recorded action, gets a flag of its own.
 */
function textFlags(s: Live, { last, earlier }: Entry, now: number): SafetyFlag[] {
  const versions = [...earlier, last];
  const out: SafetyFlag[] = [];
  const handledBefore = (f: SafetyFlag, t: TypedText) => Boolean(s.resolutions[f.id]) && s.resolutions[f.id].at <= t.at;
  const show = (f: SafetyFlag | undefined, t: TypedText, make: () => SafetyFlag) => {
    const next = { ...make(), quote: t.text, typed: t.id, earlier: versions.slice(0, versions.indexOf(t)).map((x) => x.text).filter((x) => x !== t.text) };
    if (t !== last) next.detail += " The patient changed these words later. The flag stays.";
    if (f) Object.assign(f, next, { id: f.id, at: f.at });
    else out.push(next);
  };

  const raised: Array<{ flag: SafetyFlag; matched: string[] }> = [];
  for (const t of versions.filter(textUrgent)) {
    const on9 = t.item === ITEM9;
    const why = t.matched.length ? (on9 && t.matched.includes(ON_ITEM9) ? "typed on item 9 instead of a plain no" : `the word list matched: ${t.matched.join(", ")}`) : `M1 found a possible concern${t.readerWords ? `: "${t.readerWords}"` : ""}`;
    const known = t.matched.length ? raised.find((r) => !handledBefore(r.flag, t) && t.matched.every((m) => r.matched.some((k) => k.includes(m) || m.includes(k)))) : undefined;
    show(known?.flag, t, () => ({ id: `text-${t.id}`, level: "urgent", kind: "text", title: "Typed words may point to danger", detail: `Typed ${t.draft ? "but not sent " : ""}on ${itemName(t.item)}. Why: ${why}. Talk with the patient now.`, at: t.at }));
    if (known) known.matched.push(...t.matched);
    else raised.push({ flag: out[out.length - 1], matched: [...t.matched] });
  }

  // A draft needs no person of its own once a later version with all of its words was read by M1 or is urgent.
  const seen = (t: TypedText) => t.draft && !s.resolutions[`unread-${t.id}`] && versions.slice(versions.indexOf(t) + 1).some((x) => (readByM1(x) || textUrgent(x)) && holdsAll(x.text, t.text));
  let check: SafetyFlag | undefined;
  for (const t of versions.filter((x) => textUnread(x, now) && !seen(x))) {
    const known = check && !handledBefore(check, t) ? check : undefined;
    show(known, t, () => ({ id: `unread-${t.id}`, level: "check", kind: "unread_text", title: "A person must read this text", detail: `Typed on ${itemName(t.item)}. ${whyUnread(t)} The word list found nothing, and that does not make it safe.`, at: t.at }));
    if (!known) check = out[out.length - 1];
  }
  return out;
}

function unanswered(id: string, title: string, detail: string, at: string): SafetyFlag {
  return { id, level: "check", kind: "item9_unanswered", title, detail, at };
}

/** Item 9 is due unless the short step was completed below 3 and nothing asked for the full PHQ-9. */
function item9Due(s: Live): boolean {
  return needsFull(s, "phq9") || ["phq9-1", "phq9-2"].some((id) => !s.answers.some((a) => a.item === id));
}

/**
 * The words of a flag are still the ones on the clinician's page: the newest, and every earlier version under
 * them. An older version that arrives late changes only the second.
 */
export function sameWords(flag: SafetyFlag, seen: { quote?: unknown; earlier?: unknown }): boolean {
  return flag.quote === undefined || JSON.stringify([flag.quote, flag.earlier ?? []]) === JSON.stringify([seen.quote, seen.earlier ?? []]);
}

export function openFlags(s: Live, now = Date.now()): SafetyFlag[] {
  return flagsOf(s, now).filter((f) => !f.resolution);
}
/** Urgent flags the patient has not seen the calm screen for yet. */
export function calmDue(s: Live & Pick<Screening, "calmSeen">): string[] {
  return flagsOf(s).filter((f) => f.level === "urgent" && !s.calmSeen.includes(f.id)).map((f) => f.id);
}
