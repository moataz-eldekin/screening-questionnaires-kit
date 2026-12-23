import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { flagsOf } from "@/lib/flags";
import { errorResponse, readJsonBody } from "@/lib/http";
import { updateScreening } from "@/lib/store";
import type { ResolutionAction } from "@/lib/types";

/** What a clinician can record for each kind of flag. An urgent item 9 cannot be closed by reading alone. */
const ALLOWED: Record<string, ResolutionAction[]> = {
  item9: ["talked", "assessed", "handed_over", "emergency"],
  item9_unanswered: ["talked", "assessed", "handed_over", "emergency"],
  text: ["talked", "assessed", "handed_over", "emergency", "read_no_concern"],
  unread_text: ["read_no_concern", "talked", "assessed", "handed_over", "emergency"],
};

/** POST {flag, action, note, quote}: the clinician records what they did. The flag stays on the page, marked as handled. */
export async function POST(request: Request, { params }: RouteContext<"/api/screenings/[id]/resolve">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const body = await readJsonBody(request);
  const note = String(body?.note ?? "").trim();
  const flag = flagsOf(access.screening).find((f) => f.id === body?.flag);
  if (!flag) return errorResponse({ title: "Not found", message: "That flag does not exist." }, 404);
  if (flag.resolution) return errorResponse({ title: "Already recorded", message: "An action is already recorded for this flag." }, 409);
  // The patient may still be typing. An action counts only for the words the clinician saw.
  if (flag.quote !== undefined && body?.quote !== flag.quote) return errorResponse({ title: "New words", message: "The words of this flag are not the ones on your page any more. Read them, then record what you did." }, 409);
  const action = body?.action as ResolutionAction;
  if (!ALLOWED[flag.kind].includes(action)) return errorResponse({ title: "Action", message: "Pick what you did." });
  if (note.length < 5 || note.length > 2_000) return errorResponse({ title: "Note", message: "Write one line about what you did (at least 5 characters)." });
  await updateScreening(access.screening.id, (s) => {
    s.resolutions[flag.id] ??= { action, note, by: `${access.user.name}, ${s.provider.credentials}`, at: new Date().toISOString() };
  });
  return NextResponse.json({ ok: true });
}
