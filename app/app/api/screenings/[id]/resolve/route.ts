import { NextResponse } from "next/server";
import { requireScreeningAccess } from "@/lib/auth";
import { flagsOf, sameWords } from "@/lib/flags";
import { readJsonBody, refusal } from "@/lib/http";
import { Refused } from "@/lib/refused";
import { updateScreening } from "@/lib/store";
import type { ResolutionAction } from "@/lib/types";

/** What a clinician can record for each kind of flag. An urgent item 9 cannot be closed by reading alone. */
const ALLOWED: Record<string, ResolutionAction[]> = {
  item9: ["talked", "assessed", "handed_over", "emergency"],
  item9_unanswered: ["talked", "assessed", "handed_over", "emergency"],
  text: ["talked", "assessed", "handed_over", "emergency", "read_no_concern"],
  unread_text: ["read_no_concern", "talked", "assessed", "handed_over", "emergency"],
};

/** POST {flag, action, note, quote, earlier}: the clinician records what they did. `quote` and `earlier` are the words on their page. The flag stays on the page, marked as handled. */
export async function POST(request: Request, { params }: RouteContext<"/api/screenings/[id]/resolve">) {
  const access = await requireScreeningAccess((await params).id, true);
  if (access instanceof NextResponse) return access;
  const body = await readJsonBody(request);
  const note = String(body?.note ?? "").trim();
  const action = body?.action as ResolutionAction;
  try {
    // Every check runs under the lock. The patient may still be typing, and an action counts only for the words the clinician saw.
    await updateScreening(access.screening.id, (s) => {
      const flag = flagsOf(s).find((f) => f.id === body?.flag);
      if (!flag) throw new Refused({ title: "Not found", message: "That flag does not exist." }, 404);
      if (flag.resolution) throw new Refused({ title: "Already recorded", message: "An action is already recorded for this flag." });
      if (!sameWords(flag, { quote: body?.quote, earlier: body?.earlier })) throw new Refused({ title: "New words", message: "The words of this flag are not the ones on your page any more. Read them, then record what you did." });
      if (!ALLOWED[flag.kind].includes(action)) throw new Refused({ title: "Action", message: "Pick what you did." }, 400);
      if (note.length < 5 || note.length > 2_000) throw new Refused({ title: "Note", message: "Write one line about what you did (at least 5 characters)." }, 400);
      s.resolutions[flag.id] = { action, note, by: `${access.user.name}, ${s.provider.credentials}`, at: new Date().toISOString() };
    });
  } catch (err) {
    return refusal(err);
  }
  return NextResponse.json({ ok: true });
}
