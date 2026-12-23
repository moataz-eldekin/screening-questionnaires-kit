/** FHIR R4 bundle, the CSV worklist and the copied text. All are built by plain code from the saved answers. */
import { flagsOf } from "./flags";
import { difficulty, results } from "./flow";
import { formatDay, longDay } from "./format";
import { DIFFICULTY, instrument, itemName, optionLabel, OPTIONS } from "./instruments";
import { copyOfNote } from "./note";
import type { Result } from "./score";
import { entriesOf, reviewMark, textReviewed, type Entry } from "./typed";
import type { SafetyFlag, Screening } from "./types";

const LOINC = "http://loinc.org";
const absent = (why: "asked-declined" | "not-asked") => ({ extension: [{ url: "http://hl7.org/fhir/StructureDefinition/data-absent-reason", valueCode: why }] });

function questionnaireResponse(s: Screening, r: Result) {
  const ins = instrument(r.key);
  const panel = r.form === "full" ? ins.panelLoinc : ins.short.panelLoinc;
  const total = r.form === "full" ? ins.totalLoinc : ins.short.totalLoinc;
  const item: object[] = r.items.map((x) => {
    const base = { linkId: `/${x.item.loinc}`, text: x.item.text };
    const o = OPTIONS.find((y) => y.value === x.value);
    return o ? { ...base, answer: [{ valueCoding: { system: LOINC, code: o.loinc, display: o.label } }] } : { ...base, ...absent(x.value === null ? "asked-declined" : "not-asked") };
  });
  const d = r.form === "full" && ins.difficulty ? difficulty(s) : undefined;
  if (d !== undefined) {
    const o = DIFFICULTY.options.find((y) => y.value === d);
    const base = { linkId: `/${DIFFICULTY.loinc}`, text: DIFFICULTY.text };
    item.push(o ? { ...base, answer: [{ valueCoding: { system: LOINC, code: o.loinc, display: o.label } }] } : { ...base, ...absent("asked-declined") });
  }
  if (r.total !== null) item.push({ linkId: total ? `/${total}` : "total", text: `${r.name} total`, answer: [{ valueInteger: r.total }] });
  return {
    resourceType: "QuestionnaireResponse",
    id: `${r.key}-response`,
    ...(panel ? { questionnaire: `http://loinc.org/q/${panel}` } : {}),
    // Every question answered or declined = completed. Ended early = stopped.
    status: r.notReached.length ? (s.state === "open" ? "in-progress" : "stopped") : "completed",
    subject: { reference: "Patient/patient" },
    source: { reference: "Patient/patient" },
    authored: s.endedAt ?? s.updatedAt,
    item,
  };
}

function observation(s: Screening, r: Result) {
  const ins = instrument(r.key);
  const { totalLoinc: loinc, totalDisplay: display } = r.form === "full" ? ins : ins.short;
  const base = {
    resourceType: "Observation",
    id: `${r.key}-total`,
    status: s.signed ? "final" : "preliminary",
    category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "survey", display: "Survey" }] }],
    code: { ...(loinc ? { coding: [{ system: LOINC, code: loinc, display }] } : {}), text: `${r.name} total score` },
    subject: { reference: "Patient/patient" },
    effectiveDateTime: s.date,
    derivedFrom: [{ reference: `QuestionnaireResponse/${r.key}-response` }],
  };
  if (r.total === null) {
    return {
      ...base,
      dataAbsentReason: { coding: [{ system: "http://terminology.hl7.org/CodeSystem/data-absent-reason", code: "unknown", display: "Unknown" }], text: "Incomplete, so there is no final total" },
      note: [{ text: `${r.answered} of ${r.items.length} questions answered. The total could be ${r.min} to ${r.max}.` }],
    };
  }
  return { ...base, valueInteger: r.total, ...(r.band ? { interpretation: [{ text: `${r.band.label} (published band ${r.band.from} to ${r.band.to})` }] } : {}) };
}

/** The patient's own words, whether or not they raised a flag, with who reviewed them. */
function typedResource(s: Screening, { last: t, earlier }: Entry) {
  return {
    resourceType: "Observation",
    id: `typed-${t.id}`,
    status: [...earlier, t].every((x) => textReviewed(s, x)) ? "final" : "preliminary",
    category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/observation-category", code: "survey", display: "Survey" }] }],
    code: { text: `Patient's own words, typed on ${itemName(t.item)}` },
    subject: { reference: "Patient/patient" },
    effectiveDateTime: t.at,
    valueString: t.text,
    note: [{ text: `Word for word, ${reviewMark(s, t)}.` }, ...earlierLines(s, { last: t, earlier }).map((text) => ({ text }))],
  };
}

function flagResource(f: SafetyFlag) {
  return {
    resourceType: "Flag",
    id: `flag-${f.id}`.slice(0, 64),
    status: f.resolution ? "inactive" : "active",
    category: [{ coding: [{ system: "http://terminology.hl7.org/CodeSystem/flag-category", code: "safety", display: "Safety" }] }],
    code: { text: `${f.level === "urgent" ? "Urgent" : "To check"}: ${f.title}. ${f.detail}${f.quote ? ` Patient's words: "${f.quote}"` : ""}${f.resolution ? ` Handled: ${ACTIONS[f.resolution.action]}. ${f.resolution.note}` : ""}` },
    subject: { reference: "Patient/patient" },
    period: { start: f.at, ...(f.resolution ? { end: f.resolution.at } : {}) },
  };
}

export function toFhir(s: Screening): object {
  const rs = results(s);
  const resources: Array<{ resourceType: string; id: string }> = [
    { resourceType: "Patient", id: "patient", name: [{ text: s.patient.name }], ...(s.patient.dob ? { birthDate: s.patient.dob } : {}) } as { resourceType: string; id: string },
    ...rs.map((r) => questionnaireResponse(s, r)),
    ...rs.map((r) => observation(s, r)),
    ...entriesOf(s.typed).map((e) => typedResource(s, e)),
    ...flagsOf(s).map(flagResource),
  ];
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: s.updatedAt,
    entry: resources.map((r) => ({ fullUrl: `http://example.org/fhir/${r.resourceType}/${r.id}`, resource: r })),
  };
}

export const ACTIONS: Record<string, string> = {
  talked: "Talked with the patient",
  assessed: "Did a safety assessment",
  handed_over: "Handed over to a colleague, in person",
  emergency: "Called 911 or emergency services",
  read_no_concern: "Read it and found no safety concern",
};

/** "14 (Moderate)", or "incomplete, 10 to 16". */
export function totalText(r: Result): string {
  if (r.total === null) return `incomplete, ${r.min} to ${r.max}`;
  return r.band ? `${r.total} (${r.band.label})` : `${r.total} (short form)`;
}

/** Open urgent flags first, then flags to check, then the newest. */
export function worklistOrder(all: Screening[]): Screening[] {
  const rank = (s: Screening) => {
    const open = flagsOf(s).filter((f) => !f.resolution);
    return open.some((f) => f.level === "urgent") ? 0 : open.length ? 1 : 2;
  };
  return [...all].map((s) => ({ s, r: rank(s) })).sort((a, b) => a.r - b.r || b.s.createdAt.localeCompare(a.s.createdAt)).map((x) => x.s);
}

/** A cell that starts with =, +, - or @ would run as a formula in a spreadsheet. */
export function cell(v: string): string {
  const safe = /^[\s]*[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(all: Screening[]): string {
  const head = ["Flag", "Patient", "Date of birth", "Screening date", "Status", "PHQ", "GAD", "PHQ-9 item 9", "Flags with no recorded action", "What was flagged", "What the patient typed", "Signed"];
  const rows = worklistOrder(all).map((s) => {
    const flags = flagsOf(s);
    const open = flags.filter((f) => !f.resolution);
    const rs = results(s);
    const phq = rs.find((r) => r.key === "phq9");
    const gad = rs.find((r) => r.key === "gad7");
    const nine = phq?.items.find((x) => x.item.n === 9);
    return [
      open.some((f) => f.level === "urgent") ? "URGENT" : open.length ? "TO CHECK" : flags.length ? "Handled" : "",
      s.patient.name,
      s.patient.dob ?? "",
      s.date,
      s.endedBy === "time" ? `${s.state} (24 hours over)` : s.state,
      phq ? `${phq.name} ${totalText(phq)}` : "",
      gad ? `${gad.name} ${totalText(gad)}` : "",
      !phq ? "" : !nine ? (phq.total === null ? "Not reached" : "Not asked (PHQ-2 only)") : nine.value === undefined ? (s.uncounted?.length ? `${optionLabel(nine.item.id, s.uncounted[s.uncounted.length - 1].value)} (not in the score)` : "Not reached") : nine.value === null ? "Prefer not to answer" : OPTIONS[nine.value].label,
      String(open.length),
      flags.map((f) => `${f.title}${f.quote ? `: "${f.quote}"` : ""}`).join("; "),
      entriesOf(s.typed).map((e) => typedLine(s, e)).join("; "),
      s.signed ? `${s.signed.by}, ${formatDay(s.signed.at.slice(0, 10))}` : "",
    ];
  });
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** The latest words of one text box, with the question and whether a clinician reviewed them. */
export function typedLine(s: Screening, { last, earlier }: Entry): string {
  const n = earlier.length;
  return `${itemName(last.item)}: "${last.text}" (${reviewMark(s, last)}${n ? `, ${n} earlier ${n === 1 ? "version" : "versions"} kept in the app` : ""})`;
}
/** The earlier versions, for the places where they are listed under the latest words. */
export function earlierLines(s: Screening, { earlier }: Entry): string[] {
  return earlier.map((t) => `Earlier in the same box: "${t.text}" (${reviewMark(s, t)})`);
}

/** The printed page as plain text, for the Copy button. */
export function toText(s: Screening): string {
  const flags = flagsOf(s);
  const d = difficulty(s);
  return [
    ...(s.signed ? [] : ["DRAFT, NOT SIGNED", ""]),
    `${s.patient.name}${s.patient.dob ? `, born ${longDay(s.patient.dob)}` : ""}`,
    `Screening on ${longDay(s.date)}`,
    ...(flags.length ? ["", "SAFETY FLAGS", ...flags.map((f) => `- ${f.level === "urgent" ? "URGENT" : "To check"}: ${f.title}. ${f.detail}${f.quote ? ` "${f.quote}"` : ""} ${f.resolution ? `${ACTIONS[f.resolution.action]}. ${f.resolution.note} (${f.resolution.by})` : "NO ACTION RECORDED YET."}`)] : []),
    ...results(s).flatMap((r) => ["", `${r.name}: ${totalText(r)}`, ...r.items.map((x) => `${x.item.n}. ${x.item.text}: ${optionLabel(x.item.id, x.value)}`)]),
    ...(d !== undefined ? [`Difficulty (not scored): ${optionLabel("difficulty", d)}`] : []),
    ...(s.typed.length ? ["", "WHAT THE PATIENT TYPED, WORD FOR WORD", ...entriesOf(s.typed).flatMap((e) => [`- ${typedLine(s, e)}`, ...earlierLines(s, e).map((l) => `  ${l}`)])] : []),
    ...(s.note ? ["", "NOTE", copyOfNote(s.note.text, s.signed)] : []),
  ].join("\n");
}
