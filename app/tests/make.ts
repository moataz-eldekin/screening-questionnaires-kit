import { newScreening } from "../lib/new-screening";
import type { Ask } from "../lib/patient";
import { demoCall, SullyError } from "../lib/sully";
import type { Plan, Provider, Screening } from "../lib/types";

export function make(plan: Partial<Plan> = {}, earlier: Screening["earlier"] = []): Screening {
  const provider = { id: "p1", role: "provider", email: "x@example.com", name: "Test Provider", createdAt: "", credentials: "MD", specialty: "Family Medicine" } as Provider;
  return newScreening({ provider, demo: true, patient: { name: "Test Patient", dob: "1980-01-01" }, date: "2026-12-14", plan: { instruments: ["phq9"], shortFirst: false, ...plan }, earlier });
}
/** A stand-in for M1: one reply for the safety check, one for the match. */
export function fake(safety: string | Error, match = '{"action":"tap"}', finishReason = "stop"): Ask {
  return async (request, label) => {
    const content = label.startsWith("Safety") ? safety : match;
    if (content instanceof Error) throw new SullyError({ title: "Down", message: content.message }, demoCall(label, request, {}));
    return { content, finishReason, call: demoCall(label, request, {}) };
  };
}
