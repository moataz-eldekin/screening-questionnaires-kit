import { PageHeading } from "@/components/ui/Card";
import { requirePageUser } from "@/lib/auth";
import { DIFFICULTY, INSTRUMENTS, LOINC_NOTICE, NOT_ENDORSED, NOTICE, OPTIONS, SOURCES } from "@/lib/instruments";
import crisis from "@/config/crisis.json";

export default async function InstrumentsPage() {
  await requirePageUser();
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-10 px-6 py-8">
      <PageHeading before="The" highlight="questionnaires">
        The words, answers and score bands this app uses, and where they come from. They live in config/instruments.json.
      </PageHeading>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {INSTRUMENTS.map((i) => (
          <section key={i.key} className="flex flex-col gap-4 rounded-[16px] border border-fog p-6 md:p-8">
            <h2 className="text-[24px] font-medium">{i.name}</h2>
            <p className="text-graphite">
              {i.title}. {i.stem}
            </p>
            <ol className="flex list-decimal flex-col gap-1.5 pl-6">
              {i.items.map((x) => (
                <li key={x.id}>{x.text}</li>
              ))}
            </ol>
            <table className="w-full text-left text-[15px]">
              <thead className="text-[13px] text-graphite">
                <tr>
                  <th scope="col" className="py-1 font-medium">Total</th>
                  <th scope="col" className="py-1 font-medium">Published band</th>
                </tr>
              </thead>
              <tbody>
                {i.bands.map((b) => (
                  <tr key={b.label} className="border-t border-fog">
                    <td className="py-1.5">{b.from} to {b.to}</td>
                    <td>{b.label}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-[15px]">
              Short step: {i.short.name}, the first {i.short.items} questions. {i.short.cutoff} or more of {i.short.max} asks the full form.
            </p>
          </section>
        ))}
      </div>
      <section className="flex max-w-3xl flex-col gap-3">
        <h2 className="text-[24px] font-medium">Answers and extra question</h2>
        <p>{OPTIONS.map((o) => `${o.value} ${o.label}`).join(". ")}.</p>
        <p>After a PHQ-9 with any problem checked off, not scored: {DIFFICULTY.text}</p>
      </section>
      <section className="flex max-w-3xl flex-col gap-3">
        <h2 className="text-[24px] font-medium">Safety</h2>
        <p>Any answer above &quot;Not at all&quot; on PHQ-9 item 9 raises an urgent flag, whatever the total is. Typed words are checked by a word list and by M1. Either one can raise a flag. Neither can remove one.</p>
        <p>The patient then sees: {crisis.calm.tellStaff} {crisis.lines.map((l) => l.label).join(". ")}. These words live in config/crisis.json and are for the United States.</p>
        <p className="font-medium">This app alerts nobody by itself. Do not use it unattended.</p>
      </section>
      <section className="flex max-w-3xl flex-col gap-3 text-[15px]">
        <h2 className="text-[24px] font-medium">Sources</h2>
        <ul className="flex flex-col gap-2">
          {SOURCES.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-4">
                {s.title}
              </a>
              <span className="block text-graphite">{s.used}.</span>
            </li>
          ))}
        </ul>
        <p>{NOTICE}</p>
        <p>{NOT_ENDORSED}</p>
        <p className="text-graphite">{LOINC_NOTICE}</p>
      </section>
    </div>
  );
}
