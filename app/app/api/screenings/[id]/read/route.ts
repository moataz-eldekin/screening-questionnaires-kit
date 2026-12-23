import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { errorResponse, readJsonBody } from "@/lib/http";
import { updateScreening } from "@/lib/store";

/** POST {texts: [ids]}: the clinician says they read these typed texts, the ones on their page. A text that came in since needs its own. Handles no flag. */
export async function POST(request: Request, { params }: RouteContext<"/api/screenings/[id]/read">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  if (access.screening.state === "open") return errorResponse({ title: "Not finished", message: "The patient is still answering." }, 409);
  const sent = (await readJsonBody(request))?.texts;
  const texts = Array.isArray(sent) ? sent.map(String) : [];
  await updateScreening(access.screening.id, (s) => {
    const ids = s.typed.map((t) => t.id).filter((id) => texts.includes(id) || s.wordsRead?.ids.includes(id));
    if (ids.length) s.wordsRead = { by: `${access.user.name}, ${s.provider.credentials}`, at: new Date().toISOString(), ids };
  });
  return NextResponse.json({ ok: true });
}
