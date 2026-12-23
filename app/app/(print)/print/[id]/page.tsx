import { notFound } from "next/navigation";
import { PrintBar } from "@/components/screening/PrintBar";
import { canView, requirePageUser } from "@/lib/auth";
import { getClinic } from "@/lib/clinic";
import { ACTIONS, totalText } from "@/lib/exports";
import { flagsOf } from "@/lib/flags";
import { difficulty, results } from "@/lib/flow";
import { formatDate, longDay } from "@/lib/format";
import { itemName, NOT_ENDORSED, NOTICE, optionLabel } from "@/lib/instruments";
import { getScreening } from "@/lib/store";
import type { Screening } from "@/lib/types";

/** The same page as plain text, for the Copy button. */
function asText(s: Screening): string {
  const flags = flagsOf(s);
  return [
    `${s.patient.name}${s.patient.dob ? `, born ${longDay(s.patient.dob)}` : ""}`,
    `Screening on ${longDay(s.date)}`,
    ...(flags.length ? ["", "SAFETY FLAGS", ...flags.map((f) => `- ${f.level === "urgent" ? "URGENT" : "To check"}: ${f.title}. ${f.detail}${f.quote ? ` "${f.quote}"` : ""} ${f.resolution ? `${ACTIONS[f.resolution.action]}. ${f.resolution.note} (${f.resolution.by})` : "NO ACTION RECORDED YET."}`)] : []),
    ...results(s).flatMap((r) => ["", `${r.name}: ${totalText(r)}`, ...r.items.map((x) => `${x.item.n}. ${x.item.text}: ${optionLabel(x.item.id, x.value)}`)]),
    ...(difficulty(s) !== undefined ? [`Difficulty (not scored): ${optionLabel("difficulty", difficulty(s))}`] : []),
    ...(s.note ? ["", `NOTE${s.signed ? "" : " (DRAFT, NOT SIGNED)"}`, s.note.text] : []),
    ...(s.signed ? [`Signed by ${s.signed.by}`] : []),
  ].join("\n");
}

export default async function PrintPage({ params }: PageProps<"/print/[id]">) {
  const user = await requirePageUser();
  const s = await getScreening((await params).id);
  if (!s || !canView(user, s)) notFound();
  const clinic = getClinic();
  const flags = flagsOf(s);
  const d = difficulty(s);
  return (
    <main className="mx-auto flex w-full max-w-[820px] flex-col gap-6 px-6 py-8 text-[14px] print:max-w-none print:gap-4 print:p-0 print:text-[11pt]">
      <PrintBar text={asText(s)} backHref={`/screenings/${s.id}`} />
      <header className="flex items-start justify-between gap-6 border-b border-ink pb-4">
        <div>
          <p className="text-[18px] font-medium">{clinic.name}</p>
          <p className="text-graphite">{[clinic.address, clinic.phone].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right">
          <p className="font-medium">{s.patient.name}</p>
          {s.patient.dob ? <p>Born {longDay(s.patient.dob)}</p> : null}
          <p>Screening on {longDay(s.date)}</p>
        </div>
      </header>
      {flags.length ? (
        <section className="break-inside-avoid border-2 border-ink p-4">
          <h2 className="text-[16px] font-semibold">Safety flags</h2>
          {flags.map((f) => (
            <div key={f.id} className="mt-2">
              <p>
                <strong>{f.level === "urgent" ? "Urgent" : "To check"}: {f.title}.</strong> {f.detail}
              </p>
              {f.quote ? <p className="whitespace-pre-wrap">&quot;{f.quote}&quot;</p> : null}
              <p className="font-medium">
                {f.resolution ? `${ACTIONS[f.resolution.action]}. ${f.resolution.note} ${f.resolution.by}.` : "No action recorded yet."}
              </p>
            </div>
          ))}
        </section>
      ) : null}
      {results(s).map((r) => (
        <section key={r.key} className="break-inside-avoid">
          <h2 className="mb-2 flex flex-wrap justify-between gap-2 text-[16px] font-semibold">
            <span>{r.name}</span>
            <span>{r.total === null ? `Incomplete: no final total. Could be ${r.min} to ${r.max}` : `${r.total} of ${r.outOf}${r.band ? `, ${r.band.label}` : ""}`}</span>
          </h2>
          <table className="w-full border-collapse text-left">
            <tbody>
              {r.items.map((x) => (
                <tr key={x.item.id} className="border-t border-fog">
                  <td className="w-7 py-1 align-top">{x.item.n}</td>
                  <td className="py-1 pr-4 align-top">{x.item.text}</td>
                  <td className="py-1 text-right align-top whitespace-nowrap">{optionLabel(x.item.id, x.value)}</td>
                  <td className="w-8 py-1 text-right align-top font-medium">{x.value ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.key === "phq9" && d !== undefined ? <p className="mt-1 border-t border-fog pt-1">Difficulty (not scored): {optionLabel("difficulty", d)}</p> : null}
        </section>
      ))}
      {s.typed.length ? (
        <section>
          <h2 className="mb-1 text-[16px] font-semibold">What the patient typed (word for word{s.wordsRead ? `, read by ${s.wordsRead.by}` : ", not reviewed"})</h2>
          {s.typed.map((t) => (
            <p key={t.id} className="mt-1 whitespace-pre-wrap">
              {itemName(t.item)}: &quot;{t.text}&quot;
            </p>
          ))}
        </section>
      ) : null}
      {s.note ? (
        <section>
          <h2 className="mb-1 text-[16px] font-semibold">Note{s.signed ? "" : " (draft, not signed)"}</h2>
          <p className="leading-relaxed whitespace-pre-wrap">{s.note.text}</p>
        </section>
      ) : null}
      <p className="font-medium">
        {s.signed ? (
          <>
            Signed by {s.signed.by}, <time dateTime={s.signed.at} suppressHydrationWarning>{formatDate(s.signed.at)}</time>
          </>
        ) : (
          "Not signed."
        )}
      </p>
      <footer className="border-t border-fog pt-3 text-[11px] text-graphite">Screening questionnaires, not a diagnosis. {NOTICE} {NOT_ENDORSED}</footer>
    </main>
  );
}
