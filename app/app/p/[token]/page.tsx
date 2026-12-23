import type { Metadata } from "next";
import { PatientScreen } from "@/components/patient/PatientScreen";
import { MAX_TYPED_CHARS } from "@/lib/config";
import crisis from "@/config/crisis.json";
import { patientView } from "@/lib/patient";
import { getScreeningByToken } from "@/lib/store";
import { getClinic } from "@/lib/clinic";

export const metadata: Metadata = { title: "Your questions", referrer: "no-referrer" };

/** The patient screen. Opened by its random address, without a login. It never shows a score, a flag or a name. */
export default async function PatientPage({ params }: PageProps<"/p/[token]">) {
  const { token } = await params;
  const s = await getScreeningByToken(decodeURIComponent(token));
  return (
    <main className="flex flex-1 flex-col bg-cream">
      <PatientScreen token={token} clinic={getClinic().name} maxChars={MAX_TYPED_CHARS} first={s ? patientView(s) : { state: "closed", calm: false, review: false, crisis }} />
    </main>
  );
}
