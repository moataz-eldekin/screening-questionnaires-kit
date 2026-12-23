import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { errorResponse, refusal } from "@/lib/http";
import { PatientError, stop } from "@/lib/patient";
import { updateScreening } from "@/lib/store";

/** POST: staff end the questions. The patient screen closes. Unanswered questions stay unanswered. */
export async function POST(_request: Request, { params }: RouteContext<"/api/screenings/[id]/stop">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  try {
    await updateScreening(access.screening.id, (s) => stop(s, "staff"));
  } catch (err) {
    if (err instanceof PatientError) return errorResponse({ title: "Already closed", message: err.message }, 409);
    return refusal(err);
  }
  return NextResponse.json({ ok: true });
}
