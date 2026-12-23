import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { readJsonBody, refusal } from "@/lib/http";
import { Refused } from "@/lib/refused";
import { updateScreening } from "@/lib/store";

/** POST {texts: [{id, text}]}: the clinician says they read these typed texts, the ones on their page. A text that came in or changed since needs its own. Handles no flag. */
export async function POST(request: Request, { params }: RouteContext<"/api/screenings/[id]/read">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const sent = (await readJsonBody(request))?.texts;
  const seen = new Map((Array.isArray(sent) ? sent : []).map((t: { id?: unknown; text?: unknown } | null) => [String(t?.id), t?.text]));
  try {
    await updateScreening(access.screening.id, (s) => {
      if (s.state === "open") throw new Refused({ title: "Not finished", message: "The patient is still answering." });
      if (s.typed.some((t) => seen.has(t.id) && seen.get(t.id) !== t.text)) throw new Refused({ title: "New words", message: "The patient's words are not the ones on your page any more. Read them, then press again." });
      const ids = s.typed.map((t) => t.id).filter((id) => seen.has(id) || s.wordsRead?.ids.includes(id));
      if (ids.length) s.wordsRead = { by: `${access.user.name}, ${s.provider.credentials}`, at: new Date().toISOString(), ids };
    });
  } catch (err) {
    return refusal(err);
  }
  return NextResponse.json({ ok: true });
}
