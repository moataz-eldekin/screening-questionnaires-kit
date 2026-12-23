import { randomBytes, randomUUID } from "node:crypto";
import type { EarlierScore, Plan, Provider, Screening } from "./types";

export function newScreening(input: { provider: Provider; patient: Screening["patient"]; date: string; plan: Plan; earlier: EarlierScore[]; demo: boolean; sample?: string }): Screening {
  const id = randomUUID();
  const now = new Date().toISOString();
  const { provider } = input;
  return {
    id,
    token: `${id}.${randomBytes(24).toString("base64url")}`,
    createdAt: now,
    updatedAt: now,
    demo: input.demo,
    provider: { id: provider.id, name: provider.name, credentials: provider.credentials, specialty: provider.specialty },
    patient: input.patient,
    date: input.date,
    plan: input.plan,
    sample: input.sample,
    state: "open",
    answers: [],
    typed: [],
    calmSeen: [],
    resolutions: {},
    earlier: input.earlier,
    noteRun: { status: "idle" },
    calls: [],
  };
}
