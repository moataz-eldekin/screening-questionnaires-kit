import { Download } from "lucide-react";
import Link from "next/link";
import { AutoRefresh } from "@/components/screening/AutoRefresh";
import { Badge } from "@/components/ui/Badge";
import { ButtonLink, buttonClass } from "@/components/ui/Button";
import { PageHeading } from "@/components/ui/Card";
import { canView, requirePageUser } from "@/lib/auth";
import { totalText, worklistOrder } from "@/lib/exports";
import { flagsOf } from "@/lib/flags";
import { results } from "@/lib/flow";
import { formatDay } from "@/lib/format";
import { listScreenings } from "@/lib/store";

export default async function HomePage() {
  const user = await requirePageUser();
  const all = worklistOrder((await listScreenings()).filter((s) => canView(user, s)));
  const urgent = all.filter((s) => flagsOf(s).some((f) => f.level === "urgent" && !f.resolution)).length;
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-8 px-6 py-8">
      <AutoRefresh />
      <div className="flex flex-wrap items-end justify-between gap-6">
        <PageHeading before="Patient" highlight="screenings">
          Urgent flags come first. This list refreshes by itself while the page is open, and it alerts nobody. Someone has to look.
        </PageHeading>
        {all.length ? (
          <a href="/api/worklist" className={buttonClass("secondary", "sm")}>
            <Download aria-hidden className="h-4 w-4" strokeWidth={1.5} />
            Download CSV
          </a>
        ) : null}
      </div>
      {urgent ? (
        <p role="alert" className="rounded-[16px] bg-ink px-6 py-4 text-[18px] font-medium text-paper">
          {urgent} {urgent === 1 ? "patient has" : "patients have"} an urgent safety flag. See {urgent === 1 ? "them" : "each of them"} now.
        </p>
      ) : null}
      {all.length === 0 ? (
        <div className="flex flex-col items-start gap-4 rounded-[16px] border border-fog p-10">
          <p className="text-[18px]">No screenings yet.</p>
          {user.role === "provider" ? <ButtonLink href="/screenings/new">Start a screening</ButtonLink> : null}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-[16px] border border-fog">
          <table className="w-full min-w-[840px] text-left text-[15px]">
            <thead className="bg-cream text-[13px] text-graphite">
              <tr>
                {["Flag", "Patient", "Date", "PHQ", "GAD", "Status"].map((h) => (
                  <th key={h} scope="col" className="px-5 py-3 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {all.map((s) => {
                const flags = flagsOf(s);
                const open = flags.filter((f) => !f.resolution);
                const rs = results(s);
                const cell = (key: string) => {
                  const r = rs.find((x) => x.key === key);
                  if (!r) return <span className="text-graphite">Not picked</span>;
                  if (s.state === "open") return `${r.answered} of ${r.items.length} answered`;
                  return `${r.name}: ${totalText(r)}`;
                };
                return (
                  <tr key={s.id} className="border-t border-fog align-top">
                    <td className="px-5 py-4">
                      {open.some((f) => f.level === "urgent") ? (
                        <span className="rounded-[30px] bg-ink px-3 py-1 text-[12px] font-medium whitespace-nowrap text-paper">Urgent: see now</span>
                      ) : open.length ? (
                        <span className="rounded-[30px] border border-ink px-3 py-1 text-[12px] font-medium whitespace-nowrap">To check</span>
                      ) : flags.length ? (
                        <Badge tone="outline">Handled</Badge>
                      ) : (
                        <span className="text-graphite">None</span>
                      )}
                    </td>
                    <td className="px-5 py-4">
                      <Link href={`/screenings/${s.id}`} className="font-medium underline underline-offset-4">
                        {s.patient.name}
                      </Link>
                      {s.sample ? <span className="block text-[13px] text-graphite">Sample</span> : null}
                    </td>
                    <td className="px-5 py-4 whitespace-nowrap">{formatDay(s.date)}</td>
                    <td className="px-5 py-4">{cell("phq9")}</td>
                    <td className="px-5 py-4">{cell("gad7")}</td>
                    <td className="px-5 py-4">{s.signed ? "Signed" : s.state === "open" ? s.answers.length ? "Started, not finished" : "No answer yet" : s.note ? "Note to sign" : s.endedBy === "time" && s.state === "stopped" ? "Not finished in 24 hours" : s.state === "stopped" ? "Ended early" : "Finished"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
