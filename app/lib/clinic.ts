import { readFileSync } from "node:fs";
import { CLINIC_FILE } from "./config";

export type Clinic = { name: string; address?: string; phone?: string; fax?: string; timeZone: string };

/** The letterhead: practice name, address, phone and fax from config/clinic.json. */
export function getClinic(): Clinic {
  try {
    const c = JSON.parse(readFileSync(CLINIC_FILE, "utf8")) as Partial<Clinic>;
    return { name: c.name || "Your practice", address: c.address || undefined, phone: c.phone || undefined, fax: c.fax || undefined, timeZone: c.timeZone || "America/New_York" };
  } catch {
    return { name: "Your practice", timeZone: "America/New_York" };
  }
}

/** Today in the clinic's time zone, YYYY-MM-DD. */
export function clinicToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: getClinic().timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
