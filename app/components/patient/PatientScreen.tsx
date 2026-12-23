"use client";

import { ArrowLeft, Phone } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { asAppError, api, ClientError, postJson } from "@/lib/client";
import { ITEM9, optionLabel } from "@/lib/instruments";
import { asLine, keepUnsaved, openedAnother, Outbox, passOnOthers, patientUrl, readUnsaved, type Answer, type Entry } from "@/lib/outbox";
import type { PatientView } from "@/lib/patient";
import { checkTyped } from "@/lib/safety";

type Props = { token: string; clinic: string; first: PatientView };

const big = "w-full rounded-[16px] border px-5 py-4 text-left text-[20px] leading-snug transition disabled:opacity-60";

type Reply = { view: PatientView; read?: string };
/** The text box: what is in it, and the last version the server confirmed. */
type Box = { id: string; item: string; text: string; saved?: { text: string; draft: boolean }; since: number };

/** A draft is saved this long after the last key, or this long after the first one while typing goes on. */
const DRAFT_PAUSE_MS = 1_500;
const DRAFT_MAX_MS = 5_000;
/** A press without an answer from the server after this long has failed, and the patient is told. */
const PRESS_TIMEOUT_MS = 10_000;
const NOT_TAPPED = "Your answer was not saved. Tap it again. If this keeps happening, tell a staff member.";
const emptyBox = (): Box => ({ id: "", item: "", text: "", since: 0 });

export function PatientScreen({ token, clinic, first }: Props) {
  const url = patientUrl(token);
  const [view, setView] = useState(first);
  const [started, setStarted] = useState(first.state !== "open" || first.review || (first.question?.number ?? 1) > 1);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(0);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState(first.notice);
  /** Words that could not be saved. They stay on the screen until they are. */
  const [unsaved, setUnsaved] = useState("");
  /** An answer to item 9 that could not be saved, as the patient saw it. */
  const [unsavedAnswer, setUnsavedAnswer] = useState("");
  const [error, setError] = useState("");
  const [confirmStop, setConfirmStop] = useState(false);
  const [told, setTold] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const settled = useRef(false);
  /** The view on the screen, for replies that arrive later. */
  const shown = useRef(first);
  const seq = useRef(0);
  /** Goes up with every reply, tap or typed text that asks for the help screen. */
  const alarms = useRef(0);
  /** Goes up with every notice, so an action clears only a notice the patient could already see. */
  const notices = useRef(0);
  const box = useRef<Box>(emptyBox());
  const timer = useRef<number | undefined>(undefined);
  const outbox = useRef<Outbox<Reply> | null>(null);
  /** Answers to item 9. Their own line, so they never wait behind words that cannot be saved. */
  const answers = useRef<Outbox<Reply, Answer> | null>(null);
  /** The last tap on item 9: its place in `seq`, and the notices at that moment. */
  const nine = useRef({ n: 0, seen: 0 });
  /** What was typed on this page, in order. The word list looks at two texts in a row. */
  const said = useRef<Entry[]>([]);
  /** Words of other patient addresses that this tab still holds. They go out without a word on this screen. */
  const others = useRef<{ flush: () => Promise<boolean>; leave: (room?: number) => number }[]>([]);
  /** What this tab held before a reload is read. Until then nothing may be written over it. */
  const recovered = useRef(false);
  /** A reply said the questions are closed. The closed page comes after the words are saved. */
  const closing = useRef(false);
  const asked = useRef("");
  const q = view.question;
  const place = view.calm ? "calm" : (q?.item ?? view.state);

  // Read each new question out loud for screen readers, and start at the top.
  useEffect(() => {
    settled.current = false;
    const wait = window.setTimeout(() => {
      settled.current = true;
    }, 400);
    if (started) {
      heading.current?.focus();
      window.scrollTo({ top: 0 });
    }
    return () => window.clearTimeout(wait);
  }, [place, started]);

  // Closing the tab, locking the phone or switching apps: the words in the box still reach staff.
  // Back again, or online again: what is not saved yet goes out. After a reload: what this tab still holds.
  useEffect(() => {
    const leave = () => {
      put(true);
      let room = line().leave(taps().leave());
      for (const o of others.current) room = o.leave(room);
    };
    const flush = () => {
      void taps().flush();
      void line().flush();
      for (const o of others.current) void o.flush();
    };
    const change = () => (document.visibilityState === "hidden" ? leave() : flush());
    // Back to a page the browser kept as it was. Its words are not for the person who holds the tablet now.
    const back = (e: PageTransitionEvent) => {
      if (!e.persisted || !openedAnother(token)) return;
      put(true);
      clearBox();
      setUnsaved("");
      setUnsavedAnswer("");
      window.location.reload();
    };
    const start = window.setTimeout(recover, 0);
    window.addEventListener("pageshow", back);
    window.addEventListener("pagehide", leave);
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", change);
    return () => {
      window.clearTimeout(start);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", change);
    };
    // Everything it uses is a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Staff read "The patient was asked" only when the question was on this screen.
  const question = started && !view.calm && view.state === "open" && q?.ask ? q.ask : "";
  useEffect(() => {
    if (!question || !q || asked.current === `${q.item} ${question}`) return;
    asked.current = `${q.item} ${question}`;
    postJson(url, { do: "asked", item: q.item, text: question }).catch(() => undefined);
  }, [question, q, url]);

  function line(): Outbox<Reply> {
    outbox.current ??= new Outbox<Reply>(url, { saved, gone, tried: report });
    return outbox.current;
  }
  function taps(): Outbox<Reply, Answer> {
    const answered = (reply: Reply) => {
      persist();
      take(reply.view, { move: nine.current.n === seq.current, notice: nine.current.seen });
    };
    answers.current ??= new Outbox<Reply, Answer>(url, {
      saved: (_, reply) => answered(reply),
      refused: (_, reply) => (reply?.view ? answered(reply) : persist()),
      gone,
      tried: (ok) => {
        setUnsavedAnswer(ok ? "" : taps().waiting.map((a) => optionLabel(a.item, a.value)).join("\n"));
        persist();
      },
    });
    return answers.current;
  }
  /** What the server does not have yet stays in this tab until it is saved, also when the questions are closed. */
  function persist() {
    if (!recovered.current) return;
    const b = box.current;
    const inBox = b.text.trim() && b.saved?.text !== b.text ? { box: b.id, item: b.item, text: b.text } : undefined;
    keepUnsaved(token, { line: [...line().waiting], box: inBox, answers: [...taps().waiting] });
  }
  function recover() {
    others.current = passOnOthers(token);
    recovered.current = true;
    const kept = readUnsaved(token);
    if (!kept) return persist();
    const b = kept.box;
    // Not saved, so the server did not ask for the help screen. This page does.
    for (const a of kept.answers ?? []) taps().add(a);
    for (const e of kept.line) look(e);
    if (kept.answers?.some((a) => a.value)) alarm();
    if (b && shown.current.state === "open" && !shown.current.calm && shown.current.question?.item === b.item && !box.current.id) {
      for (const e of kept.line) line().add(e);
      box.current = { ...emptyBox(), id: b.box, item: b.item, text: b.text };
      setText(b.text);
      setTyping(true);
      setStarted(true);
      put(true);
    } else {
      for (const e of asLine(kept)) line().add(e);
      if (b) look({ ...b, draft: true, n: 0 });
    }
    persist();
    void taps().flush();
    void line().flush();
  }

  /** The help screen, from this device. It waits for no save and no reply. */
  function alarm() {
    alarms.current++;
    if (!shown.current.calm) show({ ...shown.current, calm: true });
  }
  /** The word list runs here too, exactly as on the server. */
  function look(e: Entry) {
    const before = said.current.findLast((x) => !(x.box === e.box && x.draft && e.text.includes(x.text)))?.text;
    said.current.push(e);
    if (checkTyped(e.item, e.text.trim(), before, e.draft).length) alarm();
  }

  /**
   * Every reply comes through here. `move`: this reply answers the patient's last action, so its question may be shown.
   * Any other reply only adds the help screen or a notice. `from`: the alarms when Continue or Stop here was pressed.
   */
  function take(next: PatientView, how: { move: boolean; from?: number; notice?: number }) {
    if (next.calm) alarms.current++;
    // First, because the words in the box can ask for the help screen too.
    if (how.move && next.state === "open" && next.question?.item !== shown.current.question?.item) closeBox(false);
    // Only the answer to Continue or Stop here takes the help screen away, and not if another reply asked for it since.
    const calm = next.calm || (shown.current.calm && how.from !== alarms.current);
    if (next.notice) {
      notices.current++;
      setNotice(next.notice);
    } else if (how.move && how.notice === notices.current) setNotice(undefined);
    if (next.state !== "open" && shown.current.state === "open") {
      if (calm && !shown.current.calm) show({ ...shown.current, calm });
      if (!closing.current) void close(next, calm);
      return;
    }
    if (!how.move && calm === shown.current.calm) return;
    const now = how.move ? { ...next, calm } : { ...shown.current, calm };
    show(now);
  }
  function show(now: PatientView) {
    if (!now.calm) setTold(false);
    shown.current = now;
    setView(now);
    persist();
  }
  /** The questions are closed. First save the words that are left, then show the closed page. */
  async function close(next: PatientView, calm: boolean) {
    const seen = alarms.current;
    closing.current = true;
    put(true);
    await line().flush();
    closeBox(true);
    show({ ...next, calm: calm || alarms.current !== seen });
  }

  /** The latest version of the box that is saved or waiting is what is in it now. */
  function known(b: Box, draft: boolean): boolean {
    const last = line().waiting.findLast((e) => e.box === b.id) ?? b.saved;
    return last?.text === b.text && (draft || !last.draft);
  }
  /** The words in the box go to the outbox if it does not have them yet. */
  function put(draft: boolean) {
    const b = box.current;
    if (!b.text.trim() || known(b, draft)) return;
    window.clearTimeout(timer.current);
    b.since = 0;
    const entry = { box: b.id, item: b.item, text: b.text, draft, n: line().next() };
    line().add(entry);
    persist();
    look(entry);
  }
  /** The next question gets an empty box. Words typed since the last press go out first. */
  function closeBox(draft: boolean) {
    put(draft);
    clearBox();
    void line().flush();
  }
  function clearBox() {
    window.clearTimeout(timer.current);
    box.current = emptyBox();
    setText("");
    setTyping(false);
  }
  function report(ok: boolean) {
    setUnsaved(ok ? "" : line().waiting.map((e) => e.text).join("\n"));
    persist();
  }

  function edit(value: string) {
    setText(value);
    if (!box.current.id) box.current = { ...emptyBox(), id: Math.random().toString(36).slice(2, 12), item: q!.item };
    const b = box.current;
    b.text = value;
    persist();
    b.since ||= Date.now();
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(saveDraft, Math.max(0, Math.min(DRAFT_PAUSE_MS, b.since + DRAFT_MAX_MS - Date.now())));
  }
  async function saveDraft() {
    put(true);
    await line().flush();
  }

  /** The server has the words. Now the box may be emptied, if nothing was changed in it, and M1 may read them. */
  function saved(entry: Entry, reply: Reply) {
    const b = box.current;
    if (b.id === entry.box) {
      b.saved = { text: entry.text, draft: entry.draft };
      if (!entry.draft && b.text === entry.text) clearBox();
    }
    persist();
    take(reply.view, { move: false });
    if (reply.read) void read(entry.item, reply.read);
  }
  /** Staff deleted the screening. The words leave this tab, and the page says that it is closed. */
  function gone() {
    clearBox();
    show({ ...shown.current, state: "closed", question: undefined, review: false });
  }
  async function read(item: string, id: string) {
    const n = seq.current;
    setReading((x) => x + 1);
    try {
      const { view: next } = await postJson<Reply>(url, { do: "read", item, id });
      // A suggestion shows only when the patient is still on the question and did nothing else.
      take(next, { move: n === seq.current && !next.calm && !shown.current.calm && shown.current.question?.item === item, notice: -1 });
    } catch {
      // The words are saved. Without a reading they wait for a person.
      take({ ...shown.current, calm: false, notice: shown.current.crisis.careTeam }, { move: false });
    } finally {
      setReading((x) => x - 1);
    }
  }

  /** Saves what is in the box, and an answer to item 9 that still waits. Both keep trying when that failed. */
  async function deliver(): Promise<{ words: boolean; answer: boolean }> {
    put(false);
    const [answer, words] = await Promise.all([taps().flush(), line().flush()]);
    return { words, answer };
  }

  /**
   * One press. The words in the box are saved first, then the press itself is sent. If the words cannot be saved,
   * it is not sent, because the next question can depend on them. `ends`: stopping does not wait for them.
   */
  async function press(request: () => Promise<Reply>, { calm = false, tap = false, ends = false } = {}) {
    const seen = notices.current;
    const n = ++seq.current;
    setBusy(true);
    setError("");
    setConfirmStop(false);
    try {
      const { words, answer } = await deliver();
      if (!answer || !(words || ends)) {
        if (tap) setError(NOT_TAPPED);
        return;
      }
      const from = calm ? alarms.current : undefined;
      const { view: next } = await request();
      take(next, { move: n === seq.current, from, notice: seen });
    } catch (err) {
      const now = err instanceof ClientError ? (err.body.view as PatientView | undefined) : undefined;
      if (now && now.state !== "open") take(now, { move: true });
      else if (tap && !now) setError(NOT_TAPPED);
      else setError(`${asAppError(err).message} If this keeps happening, tell a staff member.`);
    } finally {
      setBusy(false);
    }
  }
  function send(body: Record<string, unknown>) {
    // The second half of a double tap must not answer the question that just appeared.
    if (!settled.current) return;
    const request = () => api<Reply>(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(PRESS_TIMEOUT_MS) });
    void press(request, { calm: body.do === "calm", tap: body.do === "tap", ends: body.do === "stop" || body.choice === "stop" });
  }
  function answer(item: string, value: number | null) {
    if (item === ITEM9) void answerNine(value);
    else send({ do: "tap", item, value });
  }
  /**
   * Item 9. Above "Not at all" the help screen comes up from the tap itself, before anything is sent. The answer goes
   * out at once, next to the words in the box and not after them, and again until it is saved.
   */
  async function answerNine(value: number | null) {
    if (!settled.current) return;
    nine.current = { n: ++seq.current, seen: notices.current };
    setError("");
    setConfirmStop(false);
    taps().add({ tap: Math.random().toString(36).slice(2, 12), item: ITEM9, value });
    persist();
    if (value) alarm();
    else setBusy(true);
    put(false);
    void line().flush();
    await taps().flush();
    if (!value) setBusy(false);
  }
  const goBack = (item: string) => press(() => api<Reply>(`${url}?at=${encodeURIComponent(item)}`));

  async function sendText() {
    setBusy(true);
    await deliver();
    setBusy(false);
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
  const messages = (
    <>
      {notice ? (
        <p role="status" className="rounded-[16px] border border-ink bg-paper px-5 py-4 text-[18px] font-medium">
          {notice}
        </p>
      ) : null}
      {unsavedAnswer ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-[16px] border-2 border-ink bg-paper px-5 py-4 text-[18px]">
          <p className="font-medium">{view.crisis.answerNotSaved}</p>
          <blockquote className="border-l-2 border-ink pl-4 whitespace-pre-wrap">{unsavedAnswer}</blockquote>
          <button type="button" disabled={busy} onClick={sendText} className="rounded-full border border-ink bg-paper px-6 py-3 font-medium disabled:opacity-60">
            Send again
          </button>
        </div>
      ) : null}
      {unsaved ? (
        <div role="alert" className="flex flex-col items-start gap-3 rounded-[16px] border-2 border-ink bg-paper px-5 py-4 text-[18px]">
          <p className="font-medium">{view.crisis.notSaved}</p>
          {typing && !view.calm && text.includes(unsaved) ? null : <blockquote className="max-h-40 w-full overflow-y-auto border-l-2 border-ink pl-4 whitespace-pre-wrap">{unsaved}</blockquote>}
          <button type="button" disabled={busy} onClick={sendText} className="rounded-full border border-ink bg-paper px-6 py-3 font-medium disabled:opacity-60">
            Send again
          </button>
        </div>
      ) : null}
      {error ? <p role="alert" className="text-[16px] font-medium">{error}</p> : null}
    </>
  );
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
          {messages}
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
        <p className="text-[20px] leading-relaxed">{view.state === "done" ? "The questions have ended. Please give this device back to a staff member. They will go over your answers with you." : "Please ask a staff member for help."}</p>
        {messages}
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
        {messages}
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

      {messages}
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
          // Item 9 stays open while words are being saved: a slow save must not hold back the help screen.
          <button key={`${q.item}-${o.value}`} type="button" disabled={busy && q.item !== ITEM9} aria-pressed={q.answer === o.value} onClick={() => answer(q.item, o.value)} className={`${big} ${q.answer === o.value ? "border-ink bg-fog font-medium" : "border-silver bg-paper"}`}>
            {o.label}
          </button>
        ))}
        <button type="button" disabled={busy} aria-pressed={q.answer === null} onClick={() => answer(q.item, null)} className={`self-start py-2 text-[18px] underline underline-offset-4 ${q.answer === null ? "font-medium" : "text-graphite"}`}>
          Prefer not to answer
        </button>
      </div>

      {typing ? (
        <div className="flex flex-col gap-3">
          <label htmlFor="own-words" className="text-[18px] font-medium">
            In your own words
          </label>
          <textarea id="own-words" rows={3} value={text} onChange={(e) => edit(e.target.value)} className="w-full rounded-[16px] border border-silver bg-paper px-5 py-4 text-[20px] leading-snug" />
          <p className="text-[16px] text-graphite">Your care team can read this, also before you press Send. Words you delete may already be saved. You still tap an answer above.</p>
          <button type="button" disabled={busy || !text.trim()} onClick={sendText} className="self-start rounded-full border border-ink bg-paper px-6 py-3 text-[18px] font-medium disabled:opacity-60">
            Send
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setTyping(true)} className="self-start text-[18px] underline underline-offset-4">
          Say it in your own words
        </button>
      )}
      {reading ? (
        <p role="status" className="text-[16px] text-graphite">
          Your words are saved. One moment.
        </p>
      ) : null}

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
