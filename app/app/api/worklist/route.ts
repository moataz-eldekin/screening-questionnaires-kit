import { NextResponse } from "next/server";
import { canView, requireApiUser } from "@/lib/auth";
import { clinicToday } from "@/lib/clinic";
import { toCsv } from "@/lib/exports";
import { listScreenings } from "@/lib/store";

/** GET: the worklist as CSV, urgent flags first. */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const mine = (await listScreenings()).filter((s) => canView(user, s));
  return new NextResponse(`\ufeff${toCsv(mine)}`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="screenings-${clinicToday()}.csv"` } });
}
