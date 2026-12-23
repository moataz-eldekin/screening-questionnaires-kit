import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { signBlockers } from "@/lib/note";
import { updateScreening } from "@/lib/store";

/** POST: signs the saved text. Refused while a flag has no recorded action or the item 9 line is gone. */
export async function POST(_request: Request, { params }: RouteContext<"/api/screenings/[id]/sign">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  let blockers: string[] = [];
  await updateScreening(access.screening.id, (s) => {
    if (s.signed) return;
    blockers = signBlockers(s, s.note?.text ?? "");
    if (!blockers.length) s.signed = { by: `${s.provider.name}, ${s.provider.credentials}`, at: new Date().toISOString() };
  });
  if (blockers.length) return errorResponse({ title: "Not ready to sign", message: blockers.join(" ") }, 409);
  return NextResponse.json({ ok: true });
}
