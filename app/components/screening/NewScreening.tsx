"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Field, Input, Select } from "@/components/ui/Field";
import { asAppError, postJson } from "@/lib/client";
import type { AppError, InstrumentKey } from "@/lib/types";

type Ins = { key: InstrumentKey; name: string; measures: string; items: number; max: number };
type Earlier = { instrument: InstrumentKey; date: string; total: string };

export function NewScreening({ instruments, samples, demo }: { instruments: Ins[]; samples: Array<{ slug: string; title: string; about: string; name: string }>; demo: boolean }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [picked, setPicked] = useState<InstrumentKey[]>(["phq9", "gad7"]);
  const [shortFirst, setShortFirst] = useState(false);
  const [earlier, setEarlier] = useState<Earlier[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<AppError | null>(null);

  async function start(body: Record<string, unknown>, what: string) {
    setBusy(what);
    setError(null);
    try {
      const { id } = await postJson<{ id: string }>("/api/screenings", body);
      router.push(`/screenings/${id}`);
    } catch (err) {
      setError(asAppError(err));
      setBusy("");
    }
  }
  const change = (i: number, patch: Partial<Earlier>) => setEarlier(earlier.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  return (
    <div className="grid items-start gap-8 lg:grid-cols-[1fr_440px]">
      <Card>
        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            start({ name, dob, instruments: picked, shortFirst, earlier }, "form");
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Patient name" htmlFor="name" hint="Use made-up patients in this sample app.">
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} autoComplete="off" />
            </Field>
            <Field label="Date of birth (optional)" htmlFor="dob" hint="Needed to find this patient's earlier screenings.">
              <Input id="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-[14px] font-medium">Questionnaires</legend>
            {instruments.map((i) => (
              <label key={i.key} className="flex items-start gap-3 rounded-[16px] border border-fog p-4">
                <input type="checkbox" className="mt-1 h-5 w-5 accent-[#28262a]" checked={picked.includes(i.key)} onChange={(e) => setPicked(e.target.checked ? [...picked, i.key] : picked.filter((k) => k !== i.key))} />
                <span>
                  <span className="font-medium">{i.name}</span>
                  <span className="block text-[14px] text-graphite">
                    {i.items} questions on {i.measures}, 0 to {i.max}
                  </span>
                </span>
              </label>
            ))}
            <label className="flex items-start gap-3 rounded-[16px] border border-fog p-4">
              <input type="checkbox" className="mt-1 h-5 w-5 accent-[#28262a]" checked={shortFirst} onChange={(e) => setShortFirst(e.target.checked)} />
              <span>
                <span className="font-medium">Short step first (PHQ-2 and GAD-2)</span>
                <span className="block text-[14px] text-graphite">The full form follows at a score of 3 or more. Below that, PHQ-9 item 9 (thoughts of self-harm) is never asked.</span>
              </span>
            </label>
          </fieldset>
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-[14px] font-medium">Earlier totals from another system (optional)</legend>
            {earlier.map((e, i) => (
              <div key={i} className="grid grid-cols-[1fr_1fr_90px_auto] items-center gap-2">
                <Select aria-label="Questionnaire" value={e.instrument} onChange={(x) => change(i, { instrument: x.target.value as InstrumentKey })}>
                  {instruments.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.name}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Date" type="date" required value={e.date} onChange={(x) => change(i, { date: x.target.value })} />
                <Input aria-label="Total" type="number" required min={0} max={instruments.find((x) => x.key === e.instrument)?.max} value={e.total} onChange={(x) => change(i, { total: x.target.value })} />
                <button type="button" aria-label="Remove" className="p-2" onClick={() => setEarlier(earlier.filter((_, j) => j !== i))}>
                  <Trash2 aria-hidden className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>
            ))}
            <Button variant="ghost" className="self-start" onClick={() => setEarlier([...earlier, { instrument: picked[0] ?? "phq9", date: "", total: "" }])}>
              <Plus aria-hidden className="h-4 w-4" strokeWidth={1.5} />
              Add an earlier total
            </Button>
          </fieldset>
          {error ? <ErrorNotice error={error} /> : null}
          <Button type="submit" className="self-start" disabled={Boolean(busy) || !picked.length || !name.trim()}>
            {busy === "form" ? "Starting" : "Start the screening"}
          </Button>
        </form>
      </Card>
      <div className="flex flex-col gap-4 rounded-[16px] bg-cream p-6">
        <h2 className="text-[20px] font-medium">Or load a sample patient</h2>
        <p className="text-[14px] text-graphite">Made-up patients. The answers are played through the same code as a real screening. {demo ? "In demo mode M1's replies are recorded ones." : "Typed words are sent to M1, for less than one cent."}</p>
        <ul className="flex flex-col gap-2">
          {samples.map((s) => (
            <li key={s.slug}>
              <button type="button" disabled={Boolean(busy)} onClick={() => start({ sample: s.slug }, s.slug)} className="flex w-full flex-col rounded-[16px] border border-fog bg-paper p-4 text-left hover:border-ink disabled:opacity-60">
                <span className="font-medium">{busy === s.slug ? "Loading" : s.title}</span>
                <span className="text-[14px] text-graphite">{s.about}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
