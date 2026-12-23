import { NextResponse } from "next/server";
import { makeAsk } from "@/lib/ask";
import { requireScreeningAccess } from "@/lib/auth";
import { errorResponse, readJsonBody, refusal } from "@/lib/http";
import { editWarnings, keepSafetyLines, signBlockers, writeNote } from "@/lib/note";
import { Refused } from "@/lib/refused";
import { loadSample } from "@/lib/samples";
import { updateScreening } from "@/lib/store";
import type { Screening } from "@/lib/types";

export const maxDuration = 300;
const RUN_LIMIT_MS = 200_000;
type Context = RouteContext<"/api/screenings/[id]/note">;

/** POST: M1 writes the note from plain code's facts, once, with at most one rewrite. */
export async function POST(_request: Request, { params }: Context) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  let s: Screening;
  try {
    // One run at a time, so a double click never pays twice.
    s = await updateScreening(access.screening.id, (x) => {
      if (x.state === "open") throw new Refused({ title: "Not finished", message: "The patient is still answering." });
      if (x.signed) throw new Refused({ title: "Signed", message: "This note is signed." });
      const busy = x.noteRun.status === "running" && Date.now() - Date.parse(x.noteRun.startedAt ?? "") < RUN_LIMIT_MS;
      if (busy) throw new Refused({ title: "Already running", message: "The note is being written. Wait a moment." });
      x.noteRun = { status: "running", startedAt: new Date().toISOString() };
    });
  } catch (err) {
    return refusal(err);
  }
  let used = true;
  try {
    const { note, calls } = await writeNote(s, makeAsk(60_000, s.sample ? (await loadSample(s.sample))?.dir : undefined));
    await updateScreening(s.id, (x) => {
      // Signed while M1 was writing: the signed text stays.
      used = !x.signed;
      if (used) x.note = note;
      x.noteRun = { status: "done" };
      x.calls.push(...calls);
    });
  } catch (err) {
    await updateScreening(s.id, (x) => {
      x.noteRun = { status: "error", error: { title: "The note was not written", message: "Something went wrong. Press Write the note to try again." } };
    });
    throw err;
  }
  return used ? NextResponse.json({ ok: true }) : errorResponse({ title: "Signed", message: "This note is signed." }, 409);
}

/** PUT {text, seen}: the clinician's edits of the note on their page, `seen`. Item 9 and flag lines that were changed or taken out are put back. */
export async function PUT(request: Request, { params }: Context) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const body = await readJsonBody(request);
  const text = String(body?.text ?? "").trim();
  if (!text || text.length > 20_000) return errorResponse({ title: "Note", message: "The note is empty or too long." });
  let kept = { text, added: [] as string[] };
  let s: Screening;
  try {
    s = await updateScreening(access.screening.id, (x) => {
      if (x.signed) throw new Refused({ title: "Cannot save", message: "This note is signed." });
      if (!x.note) throw new Refused({ title: "Cannot save", message: "There is no note yet." });
      if (x.note.text !== body?.seen) throw new Refused({ title: "Another note", message: "The note is not the one on your page any more. Reload the page and read it, then try again." });
      kept = keepSafetyLines(x.note, text);
      x.note = { ...x.note, text: kept.text, edited: kept.text !== x.note.text || x.note.edited };
    });
  } catch (err) {
    return refusal(err);
  }
  return NextResponse.json({ ...kept, blockers: signBlockers(s, kept.text), warnings: editWarnings(s, kept.text) });
}
