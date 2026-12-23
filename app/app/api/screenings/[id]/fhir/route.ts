import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { toFhir } from "@/lib/exports";

/** GET: a FHIR R4 bundle to download. */
export async function GET(_request: Request, { params }: RouteContext<"/api/screenings/[id]/fhir">) {
  const access = await requireScreeningAccess((await params).id);
  if (access instanceof NextResponse) return access;
  return new NextResponse(JSON.stringify(toFhir(access.screening), null, 2), {
    headers: { "Content-Type": "application/fhir+json", "Content-Disposition": `attachment; filename="screening-${access.screening.date}.fhir.json"` },
  });
}
