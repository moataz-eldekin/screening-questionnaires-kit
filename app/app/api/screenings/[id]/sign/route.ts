import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { readJsonBody, refusal } from "@/lib/http";
import { signBlockers } from "@/lib/note";
import { Refused } from "@/lib/refused";
import { updateScreening } from "@/lib/store";

/** POST {text}: signs the saved text, when it is the one on the clinician's page. Refused while a flag has no recorded action or the item 9 line is gone. */
export async function POST(request: Request, { params }: RouteContext<"/api/screenings/[id]/sign">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const seen = (await readJsonBody(request))?.text;
  try {
    await updateScreening(access.screening.id, (s) => {
      if (s.signed) return;
      if (s.note && s.note.text !== seen) throw new Refused({ title: "Another note", message: "The note is not the one on your page any more. Reload the page and read it, then try again." });
      const blockers = signBlockers(s, s.note?.text ?? "");
      if (blockers.length) throw new Refused({ title: "Not ready to sign", message: blockers.join(" ") });
      s.signed = { by: `${s.provider.name}, ${s.provider.credentials}`, at: new Date().toISOString() };
    });
  } catch (err) {
    return refusal(err);
  }
  return NextResponse.json({ ok: true });
}
