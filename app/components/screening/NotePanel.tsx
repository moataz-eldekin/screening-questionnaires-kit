"use client";

import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CopyButton } from "@/components/ui/CopyButton";
import { ErrorNotice } from "@/components/ui/ErrorNotice";
import { Textarea } from "@/components/ui/Field";
import { api, asAppError, postJson } from "@/lib/client";
import { formatDate } from "@/lib/format";
import type { AppError, Screening } from "@/lib/types";

type Props = { id: string; note?: Screening["note"]; run: Screening["noteRun"]; signed?: Screening["signed"]; canWrite: boolean; blockers: string[]; warnings: string[]; demo: boolean };

export function NotePanel({ id, note, run, signed, canWrite, blockers, warnings, demo }: Props) {
  const router = useRouter();
  const [text, setText] = useState(note?.text ?? "");
  const [saved, setSaved] = useState(note?.text ?? "");
  const [state, setState] = useState({ blockers, warnings });
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<AppError | null>(null);
  const now = busy === "save" || text !== saved ? state : { blockers, warnings };

  async function act(what: string, fn: () => Promise<unknown>) {
    setBusy(what);
    setError(null);
    try {
      await fn();
      router.refresh();
    } catch (err) {
      setError(asAppError(err));
    } finally {
      setBusy("");
    }
  }
  const write = () => act("write", () => postJson(`/api/screenings/${id}/note`, {}));
  const save = async () => {
    const r = await api<{ text: string; added: string[]; blockers: string[]; warnings: string[] }>(`/api/screenings/${id}/note`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, seen: saved }) });
    setState(r);
    setAdded(r.added);
    setText(r.text);
    setSaved(r.text);
  };

  if (!note) {
    return (
      <div className="flex flex-col items-start gap-4">
        <p>Plain code lists the facts. M1 turns them into a few sentences, and plain code checks each one. Then you edit and sign.</p>
        {canWrite ? (
          <Button onClick={write} disabled={Boolean(busy) || run.status === "running"}>
            {busy || run.status === "running" ? "Writing" : "Write the note"}
          </Button>
        ) : null}
        {error || run.error ? <ErrorNotice error={(error ?? run.error)!} /> : null}
      </div>
    );
  }
  const failed = note.rejected;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <Badge tone={note.source === "m1" ? "sky" : "fog"}>{note.source === "m1" ? "Written by M1, checked by plain code" : "Plain code's own wording"}</Badge>
        {note.edited ? <Badge tone="outline">Edited</Badge> : null}
        {note.reason ? <span className="text-graphite">{note.reason}{demo && note.attempts === 1 ? " Demo mode has no recorded reply for this one." : ""}</span> : null}
      </div>
      {signed || !canWrite ? (
        <div className="rounded-[4px] bg-cream p-5 leading-relaxed whitespace-pre-wrap">{note.text}</div>
      ) : (
        <Textarea aria-label="Note" rows={Math.min(24, text.split("\n").reduce((n, l) => n + Math.ceil((l.length + 1) / 130), 1))} value={text} onChange={(e) => setText(e.target.value)} />
      )}
      {signed ? (
        <p className="font-medium">
          Signed by {signed.by}, <time dateTime={signed.at} suppressHydrationWarning>{formatDate(signed.at)}</time>
        </p>
      ) : canWrite ? (
        <>
          {now.blockers.length ? (
            <div>
              <p className="font-medium">Before you can sign</p>
              <ul className="mt-1 list-disc pl-6">
                {now.blockers.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {added.length ? (
            <p role="status" className="rounded-[4px] border border-ink p-3 text-[15px]">
              Put back at the end of the note, because a signed note has to say it: {added.join(" ")}
            </p>
          ) : null}
          {now.warnings.map((w) => (
            <p key={w} className="rounded-[4px] border border-ink p-3 text-[15px]">
              Look again: {w}
            </p>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={Boolean(busy) || text !== saved || now.blockers.length > 0} onClick={() => act("sign", () => postJson(`/api/screenings/${id}/sign`, { text: saved }))}>
              Sign the note
            </Button>
            <Button variant="secondary" disabled={Boolean(busy) || text === saved || !text.trim()} onClick={() => act("save", save)}>
              Save changes
            </Button>
            <CopyButton text={`DRAFT, NOT SIGNED\n${text}`} label="Copy the draft" />
            <Button variant="ghost" disabled={Boolean(busy)} onClick={write}>
              {busy === "write" ? "Writing" : "Write it again"}
            </Button>
          </div>
        </>
      ) : null}
      {error ? <ErrorNotice error={error} /> : null}
      <details className="rounded-[16px] bg-cream p-5 text-[15px]">
        <summary className="cursor-pointer font-medium">How the wording was checked</summary>
        <ul className="mt-3 flex flex-col gap-1.5">
          {note.checks.map((c) => (
            <li key={c.id} className="flex items-start gap-2">
              {c.pass ? <Check aria-label="Passed" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} /> : <X aria-label="Failed" className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />}
              {c.label}
            </li>
          ))}
        </ul>
        {note.edited ? <p className="mt-3 text-graphite">The checks ran on the text before your edits.</p> : null}
        {failed ? (
          <div className="mt-4">
            <p className="font-medium">{note.source === "code" ? "M1's last try, not used" : "M1's first try, not used"}</p>
            <ul className="mt-1 list-disc pl-5 text-graphite">
              {failed.issues.slice(0, 6).map((i, n) => (
                <li key={n}>{i.text}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </details>
    </div>
  );
}
