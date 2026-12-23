import { NextResponse } from "next/server";
import { makeAsk } from "@/lib/ask";
import { errorResponse, readJsonBody, refusal } from "@/lib/http";
import { addTyped, applyReading, calmDone, finish, patientView, PatientError, readTyped, startReading, stop, tap, wasAsked } from "@/lib/patient";
import { loadSample } from "@/lib/samples";
import { getScreeningByToken, updateScreening } from "@/lib/store";
import type { CalmChoice, Screening, TypedText } from "@/lib/types";

export const maxDuration = 60;
type Context = RouteContext<"/api/p/[token]">;
const missing = () => errorResponse({ title: "Not found", message: "This page is not available. Please ask a staff member." }, 404);

/** GET /api/p/<token>: the question on the screen. No score, flag or name. */
export async function GET(request: Request, { params }: Context) {
  const s = await getScreeningByToken((await params).token);
  if (!s) return missing();
  return NextResponse.json({ view: patientView(s, new URL(request.url).searchParams.get("at") ?? undefined) });
}

/**
 * POST /api/p/<token>: one thing the patient does.
 *   {do: "tap", item, value}   value 0 to 3, or null for "Prefer not to answer". `tap` is the screen's id for it:
 *                              the same id twice is one answer. Item 9 above "Not at all" is never refused
 *   {do: "type", item, text, box, n}  saved and checked by the word list. Never refused, also not after the end.
 *                              Replies at once. `read` is the id when M1 has to read it
 *   {do: "draft", item, text, box, n} the same for words still in the box. M1 does not read them
 *   {do: "read", id}           M1 reads a saved text, once
 *   {do: "asked", item, text}  the screen showed this question about how often
 *   {do: "calm", choice}        told, continue or stop. No choice handles a flag
 *   {do: "finish"} {do: "stop"}
 */
export async function POST(request: Request, { params }: Context) {
  const found = await getScreeningByToken((await params).token);
  if (!found) return missing();
  const body = await readJsonBody(request);
  const item = String(body?.item ?? "");
  let typed: TypedText | undefined;
  let read: string | undefined;
  const change = async (fn: (s: Screening) => void): Promise<Screening> => updateScreening(found.id, fn);
  try {
    let s: Screening;
    switch (body?.do) {
      case "tap":
        if (body.value !== null && typeof body.value !== "number") throw new PatientError("That is not one of the answers.");
        s = await change((x) => tap(x, item, body.value as number | null, undefined, body.tap ? String(body.tap).slice(0, 40) : undefined));
        break;
      case "type":
      case "draft":
        s = await change((x) => {
          typed = undefined;
          typed = addTyped(x, item, String(body.text ?? ""), undefined, { box: body.box ? String(body.box).slice(0, 40) : undefined, draft: body.do === "draft", n: typeof body.n === "number" && Number.isFinite(body.n) ? body.n : undefined });
        });
        if (typed?.reader === "pending" && !typed.draft) read = typed.id;
        break;
      case "read":
        s = await change((x) => {
          typed = startReading(x, String(body.id ?? ""));
        });
        if (typed) {
          const reading = await readTyped(s, typed, makeAsk(undefined, s.sample ? (await loadSample(s.sample))?.dir : undefined));
          const id = typed.id;
          s = await change((x) => applyReading(x, id, reading));
        }
        break;
      case "asked":
        s = await change((x) => wasAsked(x, item, String(body.text ?? "")));
        break;
      case "calm":
        if (!["told", "continue", "stop"].includes(String(body.choice))) throw new PatientError("Press one of the buttons.");
        s = await change((x) => {
          calmDone(x, body.choice as CalmChoice);
          if (body.choice === "stop" && x.state === "open") stop(x, "patient");
        });
        break;
      case "finish":
        s = await change((x) => finish(x));
        break;
      case "stop":
        s = await change((x) => stop(x, "patient"));
        break;
      default:
        return errorResponse({ title: "Not understood", message: "Reload the page and try again." });
    }
    return NextResponse.json({ view: patientView(s, ["type", "draft", "read"].includes(String(body.do)) ? item : undefined, typed?.id), read });
  } catch (err) {
    if (err instanceof PatientError) {
      // With the view, so the screen can close when the screening is closed.
      const now = await getScreeningByToken((await params).token);
      return NextResponse.json({ error: { title: "Please check", message: err.message }, ...(now ? { view: patientView(now) } : {}) }, { status: 409 });
    }
    return refusal(err); // deleted by staff in the same moment
  }
}
