import { NextResponse } from "next/server";
import { makeAsk } from "@/lib/ask";
import { requireScreeningAccess } from "@/lib/auth";
import { errorResponse, readJsonBody } from "@/lib/http";
import { editWarnings, keepSafetyLines, signBlockers, writeNote } from "@/lib/note";
import { loadSample } from "@/lib/samples";
import { updateScreening } from "@/lib/store";

export const maxDuration = 300;
const RUN_LIMIT_MS = 200_000;
type Context = RouteContext<"/api/screenings/[id]/note">;

/** POST: M1 writes the note from plain code's facts, once, with at most one rewrite. */
export async function POST(_request: Request, { params }: Context) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const { screening } = access;
  if (screening.state === "open") return errorResponse({ title: "Not finished", message: "The patient is still answering." }, 409);
  if (screening.signed) return errorResponse({ title: "Signed", message: "This note is signed." }, 409);
  let started = false;
  // One run at a time, so a double click never pays twice.
  const s = await updateScreening(screening.id, (x) => {
    const busy = x.noteRun.status === "running" && Date.now() - Date.parse(x.noteRun.startedAt ?? "") < RUN_LIMIT_MS;
    if (busy || x.signed) return;
    started = true;
    x.noteRun = { status: "running", startedAt: new Date().toISOString() };
  });
  if (!started) return errorResponse({ title: "Already running", message: "The note is being written. Wait a moment." }, 409);
  try {
    const { note, calls } = await writeNote(s, makeAsk(60_000, s.sample ? (await loadSample(s.sample))?.dir : undefined));
    await updateScreening(s.id, (x) => {
      x.note = note;
      x.noteRun = { status: "done" };
      x.calls.push(...calls);
    });
  } catch (err) {
    await updateScreening(s.id, (x) => {
      x.noteRun = { status: "error", error: { title: "The note was not written", message: "Something went wrong. Press Write the note to try again." } };
    });
    throw err;
  }
  return NextResponse.json({ ok: true });
}

/** PUT {text}: the clinician's edits. Item 9 and flag lines that were changed or taken out are put back. */
export async function PUT(request: Request, { params }: Context) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const text = String((await readJsonBody(request))?.text ?? "").trim();
  if (!text || text.length > 20_000) return errorResponse({ title: "Note", message: "The note is empty or too long." });
  if (!access.screening.note || access.screening.signed) return errorResponse({ title: "Cannot save", message: access.screening.signed ? "This note is signed." : "There is no note yet." }, 409);
  let kept = { text, added: [] as string[] };
  const s = await updateScreening(access.screening.id, (x) => {
    if (!x.note || x.signed) return;
    kept = keepSafetyLines(x.note, text);
    x.note = { ...x.note, text: kept.text, edited: kept.text !== x.note.text || x.note.edited };
  });
  return NextResponse.json({ ...kept, blockers: signBlockers(s, kept.text), warnings: editWarnings(s, kept.text) });
}
