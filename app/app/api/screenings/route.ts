import { NextResponse } from "next/server";
import { makeAsk } from "@/lib/ask";
import { canView, requireApiUser } from "@/lib/auth";
import { clinicToday } from "@/lib/clinic";
import { isDemoMode } from "@/lib/config";
import { worklistOrder } from "@/lib/exports";
import { errorResponse, readJsonBody } from "@/lib/http";
import { INSTRUMENTS } from "@/lib/instruments";
import { newScreening } from "@/lib/new-screening";
import { loadSample, playSample } from "@/lib/samples";
import { getProvider, listScreenings, saveScreening } from "@/lib/store";
import { earlierFromStore } from "@/lib/trend";
import type { EarlierScore, InstrumentKey } from "@/lib/types";

export const maxDuration = 300;

const day = (v: unknown): string | undefined => {
  const s = String(v ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s ? s : undefined;
};

/** GET /api/screenings: the worklist, urgent flags first. */
export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const mine = (await listScreenings()).filter((s) => canView(user, s));
  return NextResponse.json({ screenings: worklistOrder(mine).map(({ id, patient, date, state, updatedAt }) => ({ id, patient, date, state, updatedAt })) });
}

/**
 * POST /api/screenings (providers only)
 *   {sample: "<slug>"}   plays a sample session through the same code as a real patient
 *   {name, dob?, instruments: ["phq9", "gad7"], shortFirst, earlier: [{instrument, date, total}]}
 */
export async function POST(request: Request) {
  const user = await requireApiUser("provider");
  if (user instanceof NextResponse) return user;
  const provider = await getProvider(user.id);
  if (!provider) return errorResponse({ title: "Not allowed", message: "Only providers can start screenings." }, 403);
  const body = await readJsonBody(request);
  const demo = isDemoMode();

  if (typeof body?.sample === "string") {
    const loaded = await loadSample(body.sample);
    if (!loaded) return errorResponse({ title: "Not found", message: "That sample does not exist." }, 404);
    const { session, dir } = loaded;
    const s = newScreening({ provider, demo, sample: session.slug, patient: session.patient, date: session.date, plan: session.plan, earlier: session.earlier });
    await playSample(s, session, makeAsk(undefined, dir));
    await saveScreening(s);
    return NextResponse.json({ id: s.id }, { status: 201 });
  }

  const name = String(body?.name ?? "").trim().replace(/\s+/g, " ");
  if (!name || name.length > 120) return errorResponse({ title: "Patient name", message: "Enter the patient's name (up to 120 characters)." });
  const today = clinicToday();
  const dob = body?.dob ? day(body.dob) : undefined;
  if (body?.dob && (!dob || dob > today)) return errorResponse({ title: "Date of birth", message: "Enter a real date of birth, or leave it empty." });
  const picked = Array.isArray(body?.instruments) ? body.instruments : [];
  const instruments = INSTRUMENTS.map((i) => i.key).filter((k) => picked.includes(k));
  if (!instruments.length) return errorResponse({ title: "Questionnaire", message: "Pick at least one questionnaire." });

  const earlier: EarlierScore[] = [];
  for (const e of Array.isArray(body?.earlier) ? (body.earlier as Array<Record<string, unknown>>) : []) {
    const ins = INSTRUMENTS.find((i) => i.key === (e?.instrument as InstrumentKey));
    const date = day(e?.date);
    const total = Number(e?.total);
    if (!ins || !date || date >= today || e?.total === "" || !Number.isInteger(total) || total < 0 || total > ins.max) {
      return errorResponse({ title: "Earlier score", message: `An earlier score needs a date before today and a whole number from 0 to ${ins?.max ?? 27}.` });
    }
    earlier.push({ instrument: ins.key, date, total, from: "staff" });
  }
  const stored = earlierFromStore(await listScreenings(), { providerId: provider.id, name, dob, date: today });
  const s = newScreening({ provider, demo, patient: { name, dob }, date: today, plan: { instruments, shortFirst: body?.shortFirst === true }, earlier: [...stored, ...earlier] });
  await saveScreening(s);
  return NextResponse.json({ id: s.id }, { status: 201 });
}
