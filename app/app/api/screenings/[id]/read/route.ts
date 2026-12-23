import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { errorResponse } from "@/lib/http";
import { updateScreening } from "@/lib/store";

/** POST: the clinician says they read everything the patient typed. No check can say that for them. Handles no flag. */
export async function POST(_request: Request, { params }: RouteContext<"/api/screenings/[id]/read">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  if (access.screening.state === "open") return errorResponse({ title: "Not finished", message: "The patient is still answering." }, 409);
  await updateScreening(access.screening.id, (s) => {
    s.wordsRead ??= { by: `${access.user.name}, ${s.provider.credentials}`, at: new Date().toISOString() };
  });
  return NextResponse.json({ ok: true });
}
