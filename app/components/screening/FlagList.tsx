"use client";

import { TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { asAppError, postJson } from "@/lib/client";
import { formatDate } from "@/lib/format";
import type { FlagKind, ResolutionAction, SafetyFlag } from "@/lib/types";

const LABELS: Record<ResolutionAction, string> = {
  talked: "Talked with the patient",
  assessed: "Did a safety assessment",
  handed_over: "Handed over to a colleague, in person",
  emergency: "Called 911 or emergency services",
  read_no_concern: "Read it and found no safety concern",
};
const CHOICES: Record<FlagKind, ResolutionAction[]> = {
  item9: ["assessed", "talked", "handed_over", "emergency"],
  item9_unanswered: ["talked", "assessed", "handed_over", "emergency"],
  text: ["assessed", "talked", "handed_over", "emergency", "read_no_concern"],
  unread_text: ["read_no_concern", "talked", "assessed", "handed_over", "emergency"],
};

/** Every safety flag. An open one stays at the top until a clinician records what they did. */
export function FlagList({ id, flags, marks, canWrite }: { id: string; flags: SafetyFlag[]; marks: Record<string, string>; canWrite: boolean }) {
  const open = flags.filter((f) => !f.resolution);
  const urgent = open.filter((f) => f.level === "urgent");
  const check = open.filter((f) => f.level === "check");
  const handled = flags.filter((f) => f.resolution);
  return (
    <div className="flex flex-col gap-4">
      {urgent.length ? (
        <section role="alert" aria-label="Urgent safety flags" className="flex flex-col gap-5 rounded-[16px] bg-ink p-6 text-paper md:p-8">
          <div className="flex items-start gap-4">
            <TriangleAlert aria-hidden className="mt-1 h-7 w-7 shrink-0" strokeWidth={1.5} />
            <div>
              <h2 className="text-[24px] font-medium tracking-[-0.02em]">Urgent: see this patient now</h2>
              <p className="text-[16px]">Do not leave the patient alone. This app has told nobody.</p>
            </div>
          </div>
          {urgent.map((f) => (
            <FlagRow key={f.id} id={id} flag={f} mark={marks[f.typed ?? ""]} canWrite={canWrite} dark />
          ))}
        </section>
      ) : null}
      {check.length ? (
        <section aria-label="Flags to check" className="flex flex-col gap-5 rounded-[16px] border-2 border-ink bg-paper p-6 md:p-8">
          <h2 className="text-[20px] font-medium">A person has to check this</h2>
          {check.map((f) => (
            <FlagRow key={f.id} id={id} flag={f} mark={marks[f.typed ?? ""]} canWrite={canWrite} />
          ))}
        </section>
      ) : null}
      {handled.length ? (
        <section aria-label="Handled flags" className="flex flex-col gap-4 rounded-[16px] bg-cream p-6">
          <h2 className="text-[18px] font-medium">Flags with a recorded action</h2>
          {handled.map((f) => (
            <div key={f.id} className="text-[15px]">
              <p>
                <span className="font-medium">{f.level === "urgent" ? "Urgent" : "To check"}: {f.title}.</span> {f.detail}
              </p>
              {f.quote ? <p className="mt-1 whitespace-pre-wrap">&quot;{f.quote}&quot;</p> : null}
              <EarlierWords texts={f.earlier} />
              <p className="mt-1 text-graphite">
                {LABELS[f.resolution!.action]}. {f.resolution!.note} {f.resolution!.by}, <time dateTime={f.resolution!.at} suppressHydrationWarning>{formatDate(f.resolution!.at)}</time>
              </p>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

/** The words that stood in the same box before. */
function EarlierWords({ texts }: { texts?: string[] }) {
  if (!texts?.length) return null;
  return (
    <details className="mt-2 text-[14px]">
      <summary className="cursor-pointer">Earlier words in the same box ({texts.length})</summary>
      {texts.map((t, i) => (
        <p key={i} className="mt-1 whitespace-pre-wrap">&quot;{t}&quot;</p>
      ))}
    </details>
  );
}

function FlagRow({ id, flag, mark, canWrite, dark = false }: { id: string; flag: SafetyFlag; mark?: string; canWrite: boolean; dark?: boolean }) {
  const router = useRouter();
  const [action, setAction] = useState<ResolutionAction | "">("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await postJson(`/api/screenings/${id}/resolve`, { flag: flag.id, action, note, quote: flag.quote, earlier: flag.earlier });
      router.refresh();
    } catch (err) {
      setError(asAppError(err).message);
      setBusy(false);
      router.refresh();
    }
  }
  return (
    <div className={`flex flex-col gap-3 border-t pt-5 ${dark ? "border-graphite" : "border-fog"}`}>
      <p className="text-[18px] font-medium">{flag.title}</p>
      <p>{flag.detail}</p>
      {flag.quote ? (
        <div>
          <p className="text-[13px]">The patient&apos;s words{mark ? `, ${mark}` : ""}:</p>
          <blockquote className={`mt-1 border-l-2 pl-4 text-[18px] whitespace-pre-wrap ${dark ? "border-paper" : "border-ink"}`}>{flag.quote}</blockquote>
          <EarlierWords texts={flag.earlier} />
        </div>
      ) : null}
      {canWrite ? (
        <form onSubmit={save} className="grid items-end gap-3 md:grid-cols-[280px_1fr_auto]">
          <label className="flex flex-col gap-1 text-[14px]">
            What did you do?
            <select required value={action} onChange={(e) => setAction(e.target.value as ResolutionAction)} className="rounded-[4px] border border-silver bg-paper h-[46px] px-3 text-[16px] text-ink">
              <option value="" disabled>
                Choose
              </option>
              {CHOICES[flag.kind].map((a) => (
                <option key={a} value={a}>
                  {LABELS[a]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[14px]">
            In one line
            <input required minLength={5} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} className="rounded-[4px] border border-silver bg-paper h-[46px] px-3 text-[16px] text-ink" />
          </label>
          <button type="submit" disabled={busy} className="rounded-full bg-sage px-5 py-2.5 font-medium text-ink disabled:opacity-60">
            Record
          </button>
        </form>
      ) : null}
      {error ? <p role="alert" className="font-medium">{error}</p> : null}
    </div>
  );
}
