import path from "node:path";

/** Local JSON store for accounts, screenings and API call logs (gitignored). */
export const DATA_DIR = path.join(process.cwd(), "data");

/** Sample sessions shipped with the kit. */
export const TEST_DATA_DIR = path.join(process.cwd(), "test-data");

/** A patient is waiting for these replies, so they give up early. Text that is not read in time goes to a person. */
export const PATIENT_TIMEOUT_MS = 20_000;
/** M1 reads at most this many typed texts per question and per screening. More are kept, checked by the list, and go to a person. */
export const MAX_READ_PER_ITEM = 3;
export const MAX_READ_PER_SCREENING = 24;
/** The text box takes this many characters. The server keeps up to four times that, so nothing is cut without a trace. */
export const MAX_TYPED_CHARS = 1_000;
/** Texts kept per screening. */
export const MAX_TYPED = 100;
/** The patient screen closes this long after the screening was started. */
export const PATIENT_LINK_HOURS = 24;

/** The letterhead and time zone (fixed app text). */
export const CLINIC_FILE = path.join(process.cwd(), "config", "clinic.json");

export type SullyConfig = {
  accountId: string;
  apiKey: string;
  baseUrl: string;
  demo: boolean;
};

/** Reads Sully settings from .env.local. Without an API key the app runs in demo mode. */
export function getSullyConfig(): SullyConfig {
  const apiKey = (process.env.SULLY_API_KEY ?? "").trim();
  const accountId = (process.env.SULLY_ACCOUNT_ID ?? "").trim();
  const baseUrl = ((process.env.SULLY_API_BASE_URL ?? "").trim() || "https://api.sully.ai").replace(/\/+$/, "");
  return { accountId, apiKey, baseUrl, demo: apiKey === "" };
}

export function isDemoMode(): boolean {
  return getSullyConfig().demo;
}
