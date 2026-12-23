import { Download, Printer } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ApiCallsPanel } from "@/components/screening/ApiCallsPanel";
import { AutoRefresh } from "@/components/screening/AutoRefresh";
import { FlagList } from "@/components/screening/FlagList";
import { NotePanel } from "@/components/screening/NotePanel";
import { Panel } from "@/components/screening/Panel";
import { PatientAccess } from "@/components/screening/PatientAccess";
import { Results, TypedWords } from "@/components/screening/Results";
import { buttonClass } from "@/components/ui/Button";
import { canView, requirePageUser } from "@/lib/auth";
import { flagsOf } from "@/lib/flags";
import { formatDay, longDay } from "@/lib/format";
import { editWarnings, signBlockers } from "@/lib/note";
import { CALM_LABELS } from "@/lib/patient";
import { getScreening } from "@/lib/store";
import { reviewMark, textWaiting } from "@/lib/typed";

export default async function ScreeningPage({ params }: PageProps<"/screenings/[id]">) {
  const user = await requirePageUser();
  const s = await getScreening((await params).id);
  if (!s || !canView(user, s)) notFound();
  const mine = s.provider.id === user.id;
  const flags = flagsOf(s);
  const waiting = s.state === "open" || s.typed.some((t) => textWaiting(t) || (t.reader === "pending" && !t.draft)) || s.noteRun.status === "running";
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-6 py-8">
      {waiting ? <AutoRefresh seconds={3} /> : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[32px] font-medium tracking-[-0.03em]">{s.patient.name}</h1>
          <p className="text-graphite">
            {s.patient.dob ? `Born ${formatDay(s.patient.dob)}. ` : ""}Screening on {longDay(s.date)}, for {s.provider.name}, {s.provider.credentials}.
            {s.sample ? " Sample patient." : ""}
          </p>
        </div>
        {s.state !== "open" ? (
          <div className="flex flex-wrap gap-2">
            <Link href={`/print/${s.id}`} className={buttonClass("secondary", "sm")}>
              <Printer aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Print
            </Link>
            <a href={`/api/screenings/${s.id}/fhir`} className={buttonClass("secondary", "sm")}>
              <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              FHIR
            </a>
          </div>
        ) : null}
      </div>

      <FlagList id={s.id} flags={flags} marks={Object.fromEntries(s.typed.map((t) => [t.id, reviewMark(s, t)]))} canWrite={mine} />
      {s.calmChoices?.length ? (
        <p className="-mt-3 text-[15px] text-graphite">
          On the help screen the patient pressed: {s.calmChoices.map((c) => `"${CALM_LABELS[c.choice]}"`).join(", then ")}. This does not close a flag.
        </p>
      ) : null}

      {s.state === "open" ? <PatientAccess id={s.id} path={`/p/${encodeURIComponent(s.token)}`} canWrite={mine} started={s.answers.length > 0} /> : null}

      <Results s={s} />
      {s.typed.length ? <TypedWords s={s} canWrite={mine} /> : null}
      {s.state !== "open" ? (
        <Panel title="The note">
          <NotePanel
            key={s.note?.at ?? "none"}
            id={s.id}
            note={s.note}
            run={s.noteRun}
            signed={s.signed}
            canWrite={mine}
            blockers={s.note ? signBlockers(s, s.note.text) : []}
            warnings={s.note ? editWarnings(s, s.note.text) : []}
            demo={s.demo}
          />
        </Panel>
      ) : null}
      <ApiCallsPanel calls={s.calls} />
    </div>
  );
}
