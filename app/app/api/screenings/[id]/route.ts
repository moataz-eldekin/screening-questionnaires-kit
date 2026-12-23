import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { flagsOf, openFlags } from "@/lib/flags";
import { difficulty, results } from "@/lib/flow";
import { refusal } from "@/lib/http";
import { Refused } from "@/lib/refused";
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
  try {
    await deleteScreening(access.screening.id, (s) => {
      if (openFlags(s).length) throw new Refused({ title: "A flag is open", message: "Record what you did about every safety flag first." });
      if (s.typed.some((t) => textWaiting(t))) throw new Refused({ title: "A typed text is not read yet", message: "Read what the patient typed first. In half a minute it shows as a flag." });
    });
  } catch (err) {
    return refusal(err);
  }
  return new NextResponse(null, { status: 204 });
}
