import { NewScreening } from "@/components/screening/NewScreening";
import { PageHeading } from "@/components/ui/Card";
import { requirePageUser } from "@/lib/auth";
import { isDemoMode } from "@/lib/config";
import { INSTRUMENTS } from "@/lib/instruments";
import { listSamples } from "@/lib/samples";

export default async function NewPage() {
  await requirePageUser("provider");
  const samples = (await listSamples()).map(({ slug, title, about, patient }) => ({ slug, title, about, name: patient.name }));
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8 px-6 py-8">
      <PageHeading before="Start a" highlight="screening">
        Pick the questionnaires, then hand the patient the screen. Stay close: this app alerts nobody by itself.
      </PageHeading>
      <NewScreening demo={isDemoMode()} samples={samples} instruments={INSTRUMENTS.map((i) => ({ key: i.key, name: i.name, measures: i.measures, items: i.items.length, max: i.max }))} />
    </div>
  );
}
