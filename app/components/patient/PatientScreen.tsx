"use client";

import { ArrowLeft, Phone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { asAppError, api, postJson } from "@/lib/client";
import type { PatientView } from "@/lib/patient";

type Props = { token: string; clinic: string; first: PatientView };

const big = "w-full rounded-[16px] border px-5 py-4 text-left text-[20px] leading-snug transition disabled:opacity-60";

export function PatientScreen({ token, clinic, first }: Props) {
  const [view, setView] = useState(first);
  const [started, setStarted] = useState(first.state !== "open" || first.review || (first.question?.number ?? 1) > 1);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const [told, setTold] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const seq = useRef(0);
  const settled = useRef(false);
  const url = `/api/p/${encodeURIComponent(token)}`;
  const q = view.question;
  const place = view.calm ? "calm" : (q?.item ?? view.state);

  // Read each new question out loud for screen readers, and start at the top.
  useEffect(() => {
    settled.current = false;
    const timer = window.setTimeout(() => {
      settled.current = true;
    }, 400);
    if (started) {
      heading.current?.focus();
      window.scrollTo({ top: 0 });
    }
    return () => window.clearTimeout(timer);
  }, [place, started]);

  function show(next: PatientView, n: number, keep = false) {
    // A slow reading of typed text must never pull the patient back, but it may always bring up the calm screen.
    if (n !== seq.current && !next.calm) return;
    if (!keep || next.question?.item !== view.question?.item) {
      setTyping(false);
      setText("");
    }
    if (!next.calm) setTold(false);
    setView(next);
  }

  async function send(body: Record<string, unknown>) {
    // The second half of a double tap must not answer the question that just appeared.
    if (!settled.current) return;
    // Words left in the box without pressing Send are sent too. They must not get lost.
    if (q && !view.calm && !reading && text.trim()) {
      const before = seq.current;
      postJson<{ view: PatientView }>(url, { do: "type", item: q.item, text })
        .then((r) => show(r.view, before))
        .catch(() => setError("What you typed was not sent. If it is important, tell a staff member now."));
    }
    const n = ++seq.current;
    setBusy(true);
    setError("");
    setConfirmStop(false);
    try {
      show((await postJson<{ view: PatientView }>(url, body)).view, n);
    } catch (err) {
      setError(`${asAppError(err).message} If this keeps happening, tell a staff member.`);
    } finally {
      setBusy(false);
    }
  }

  async function sendText() {
    if (!q || !text.trim()) return;
    const n = ++seq.current;
    setReading(true);
    setError("");
    try {
      const next = (await postJson<{ view: PatientView }>(url, { do: "type", item: q.item, text })).view;
      show(next, n);
      if (n === seq.current) {
        setTyping(false);
        setText("");
      }
    } catch (err) {
      setError(`${asAppError(err).message} If it is important, tell a staff member now.`);
    } finally {
      setReading(false);
    }
  }

  /** Saved for staff to see. The screen stays, so the patient picks what comes next. */
  async function tellStaff() {
    if (!settled.current) return;
    setTold(true);
    setError("");
    try {
      await postJson(url, { do: "calm", choice: "told" });
    } catch (err) {
      setTold(false);
      setError(asAppError(err).message);
    }
  }

  async function goBack(item: string) {
    const n = ++seq.current;
    setError("");
    try {
      show((await api<{ view: PatientView }>(`${url}?at=${encodeURIComponent(item)}`)).view, n);
    } catch (err) {
      setError(asAppError(err).message);
    }
  }

  const footer = (
    <footer className="mt-auto border-t border-fog bg-paper px-5 py-4 text-center text-[16px]">
      {view.crisis.footer}
    </footer>
  );
  const frame = (children: React.ReactNode) => (
    <>
      <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col gap-6 px-5 py-6 md:py-10">{children}</div>
      {footer}
    </>
  );
  const notice = view.notice ? (
    <p role="status" className="rounded-[16px] border border-ink bg-paper px-5 py-4 text-[18px] font-medium">
      {view.notice}
    </p>
  ) : null;
  const title = "font-serif text-[32px] leading-[1.15] tracking-[-0.03em] outline-none md:text-[40px]";

  if (view.calm) {
    const { calm, lines } = view.crisis;
    return (
      <>
        <div role="alert" className="mx-auto flex w-full max-w-[680px] flex-1 flex-col gap-6 px-5 py-6 md:py-10">
          <h1 ref={heading} tabIndex={-1} className={title}>
            {calm.title}
          </h1>
          <p className="rounded-[16px] bg-ink px-5 py-5 text-[24px] leading-snug font-medium text-paper">{calm.tellStaff}</p>
          <p className="text-[20px] leading-relaxed">{calm.body}</p>
          <ul className="flex flex-col gap-3">
            {lines.map((l) => (
              <li key={l.label}>
                <a href={l.href} className="flex items-start gap-4 rounded-[16px] border border-ink bg-paper px-5 py-4">
                  <Phone aria-hidden className="mt-1 h-6 w-6 shrink-0" strokeWidth={1.5} />
                  <span>
                    <span className="block text-[20px] font-medium">{l.label}</span>
                    <span className="block text-[16px] text-graphite">{l.detail}</span>
                  </span>
                </a>
              </li>
            ))}
          </ul>
          {error ? <p role="alert" className="text-[16px] font-medium">{error}</p> : null}
          <button type="button" disabled={busy || told} aria-pressed={told} onClick={tellStaff} className="rounded-full bg-sage px-6 py-4 text-[18px] font-medium disabled:opacity-60">
            {calm.told}
          </button>
          <div className="flex flex-wrap gap-3">
            {view.state === "open" ? (
              <button type="button" disabled={busy} onClick={() => send({ do: "calm", choice: "continue" })} className="flex-1 rounded-full border border-ink bg-paper px-6 py-3 text-[18px] font-medium disabled:opacity-60">
                {calm.continue}
              </button>
            ) : null}
            <button type="button" disabled={busy} onClick={() => send({ do: "calm", choice: "stop" })} className="flex-1 rounded-full border border-ink bg-paper px-6 py-3 text-[18px] font-medium disabled:opacity-60">
              {calm.stop}
            </button>
          </div>
        </div>
      </>
    );
  }

  if (view.state !== "open") {
    return frame(
      <>
        <h1 ref={heading} tabIndex={-1} className={title}>
          {view.state === "done" ? "Thank you" : "This page is closed"}
        </h1>
        <p className="text-[20px] leading-relaxed">{view.state === "done" ? "That was the last question. Please give this device back to a staff member. They will go over your answers with you." : "Please ask a staff member for help."}</p>
        {notice}
      </>,
    );
  }

  if (!started) {
    return frame(
      <>
        <p className="text-[16px] text-graphite">{clinic}</p>
        <h1 ref={heading} tabIndex={-1} className={title}>
          A few questions about how you have been feeling
        </h1>
        <ul className="flex list-disc flex-col gap-2 pl-6 text-[20px] leading-relaxed">
          <li>Tap the answer that fits best. There are no right or wrong answers.</li>
          <li>You can go back, stop, or choose not to answer.</li>
          <li>Your care team will see your answers and anything you type.</li>
          <li>Nobody is watching this screen live. If you need help, tell a staff member.</li>
        </ul>
        <button type="button" onClick={() => setStarted(true)} className="rounded-full bg-sage px-6 py-4 text-[20px] font-medium">
          Start
        </button>
      </>,
    );
  }

  if (view.review || !q) {
    return frame(
      <>
        <h1 ref={heading} tabIndex={-1} className={title}>
          Those are all the questions
        </h1>
        <p className="text-[20px] leading-relaxed">Press Finish to send your answers to your care team.</p>
        {notice}
        {error ? <p role="alert" className="text-[16px] font-medium">{error}</p> : null}
        <button type="button" disabled={busy} onClick={() => send({ do: "finish" })} className="rounded-full bg-sage px-6 py-4 text-[20px] font-medium disabled:opacity-60">
          Finish
        </button>
        {view.previous ? (
          <button type="button" disabled={busy} onClick={() => goBack(view.previous!)} className="inline-flex items-center gap-2 self-start text-[18px] underline-offset-4 hover:underline">
            <ArrowLeft aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            Back
          </button>
        ) : null}
      </>,
    );
  }

  const suggested = q.options.find((o) => o.value === q.suggested);
  return frame(
    <>
      <div className="flex items-center justify-between gap-4 text-[16px] text-graphite">
        <span>
          Question {q.number} of {q.of}
        </span>
        {q.hasPrevious ? (
          <button type="button" onClick={() => goBack(q.hasPrevious!)} className="inline-flex items-center gap-2 underline-offset-4 hover:underline">
            <ArrowLeft aria-hidden className="h-5 w-5" strokeWidth={1.5} />
            Back
          </button>
        ) : null}
      </div>
      <div aria-hidden className="h-1.5 rounded-full bg-fog">
        <div className="h-1.5 rounded-full bg-ink" style={{ width: `${Math.round(((q.number - 1) / q.of) * 100)}%` }} />
      </div>
      <div className="flex flex-col gap-3">
        {q.stem ? <p className="text-[18px] leading-snug text-graphite">{q.stem}</p> : null}
        <h1 ref={heading} tabIndex={-1} className="text-[26px] leading-[1.25] font-medium tracking-[-0.02em] outline-none md:text-[30px]">
          {q.text}
        </h1>
      </div>

      {notice}
      {suggested ? (
        <p role="status" className="rounded-[16px] border border-ink bg-paper px-5 py-4 text-[18px]">
          From your words, maybe <strong className="font-semibold">{suggested.label}</strong>. Tap the answer that is right for you.
        </p>
      ) : q.ask ? (
        <p role="status" className="rounded-[16px] border border-ink bg-paper px-5 py-4 text-[18px]">
          {q.ask}
        </p>
      ) : null}

      <div role="group" aria-label="Answers" className="flex flex-col gap-3">
        {q.options.map((o) => (
          <button key={`${q.item}-${o.value}`} type="button" disabled={busy} aria-pressed={q.answer === o.value} onClick={() => send({ do: "tap", item: q.item, value: o.value })} className={`${big} ${q.answer === o.value ? "border-ink bg-fog font-medium" : "border-silver bg-paper"}`}>
            {o.label}
          </button>
        ))}
        <button type="button" disabled={busy} aria-pressed={q.answer === null} onClick={() => send({ do: "tap", item: q.item, value: null })} className={`self-start py-2 text-[18px] underline underline-offset-4 ${q.answer === null ? "font-medium" : "text-graphite"}`}>
          Prefer not to answer
        </button>
      </div>

      {error ? <p role="alert" className="text-[16px] font-medium">{error}</p> : null}

      {typing ? (
        <div className="flex flex-col gap-3">
          <label htmlFor="own-words" className="text-[18px] font-medium">
            In your own words
          </label>
          <textarea id="own-words" rows={3} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-[16px] border border-silver bg-paper px-5 py-4 text-[20px] leading-snug" />
          <p className="text-[16px] text-graphite">Your care team can read this. You still tap an answer above.</p>
          <button type="button" disabled={reading || !text.trim()} onClick={sendText} className="self-start rounded-full border border-ink bg-paper px-6 py-3 text-[18px] font-medium disabled:opacity-60">
            {reading ? "One moment" : "Send"}
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setTyping(true)} className="self-start text-[18px] underline underline-offset-4">
          Say it in your own words
        </button>
      )}

      <div className="mt-2 text-[16px]">
        {confirmStop ? (
          <span className="flex flex-wrap items-center gap-4">
            Stop here? Your answers so far are kept.
            <button type="button" onClick={() => send({ do: "stop" })} className="font-medium underline underline-offset-4">
              Yes, stop
            </button>
            <button type="button" onClick={() => setConfirmStop(false)} className="underline underline-offset-4">
              Keep going
            </button>
          </span>
        ) : (
          <button type="button" onClick={() => setConfirmStop(true)} className="text-graphite underline underline-offset-4">
            Stop the questions
          </button>
        )}
      </div>
    </>,
  );
}
