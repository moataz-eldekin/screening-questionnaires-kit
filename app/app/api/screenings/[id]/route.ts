import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { flagsOf } from "@/lib/flags";
import { difficulty, results } from "@/lib/flow";
import { deleteScreening } from "@/lib/store";
import { trends } from "@/lib/trend";
import { textWaiting } from "@/lib/typed";

type Context = RouteContext<"/api/screenings/[id]">;

/** GET: the screening with its scores, flags and trend. The patient address is left out. */
export async function GET(_request: Request, { params }: Context) {
  const access = await requireScreeningAccess((await params).id);
  if (access instanceof NextResponse) return access;
  const { token: _token, ...s } = access.screening;
  void _token;
  return NextResponse.json({ screening: s, results: results(access.screening), difficulty: difficulty(access.screening), flags: flagsOf(access.screening), trends: trends(access.screening) });
}

/** DELETE: removes the screening from this app's store. Only its provider may do that, and not while a flag is open or a typed text waits. */
export async function DELETE(_request: Request, { params }: Context) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  if (flagsOf(access.screening).some((f) => !f.resolution)) {
    return NextResponse.json({ error: { title: "A flag is open", message: "Record what you did about every safety flag first." } }, { status: 409 });
  }
  if (access.screening.typed.some((t) => textWaiting(t))) {
    return NextResponse.json({ error: { title: "A typed text is not read yet", message: "Read what the patient typed first. In half a minute it shows as a flag." } }, { status: 409 });
  }
  await deleteScreening(access.screening.id);
  return new NextResponse(null, { status: 204 });
}
