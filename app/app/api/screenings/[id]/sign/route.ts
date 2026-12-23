import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { refusal } from "@/lib/http";
import { signBlockers } from "@/lib/note";
import { Refused } from "@/lib/refused";
import { updateScreening } from "@/lib/store";

/** POST: signs the saved text. Refused while a flag has no recorded action or the item 9 line is gone. */
export async function POST(_request: Request, { params }: RouteContext<"/api/screenings/[id]/sign">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  try {
    await updateScreening(access.screening.id, (s) => {
      if (s.signed) return;
      const blockers = signBlockers(s, s.note?.text ?? "");
      if (blockers.length) throw new Refused({ title: "Not ready to sign", message: blockers.join(" ") });
      s.signed = { by: `${s.provider.name}, ${s.provider.credentials}`, at: new Date().toISOString() };
    });
  } catch (err) {
    return refusal(err);
  }
  return NextResponse.json({ ok: true });
}
