import { Badge } from "@/components/ui/Badge";
import { difficulty, mismatches, results } from "@/lib/flow";
import { formatDay } from "@/lib/format";
import { instrument, ITEM9, itemName, itemText, optionLabel } from "@/lib/instruments";
import type { Result } from "@/lib/score";
import { changeWords, history } from "@/lib/trend";
import { entriesOf, readByM1, reviewMark, textReviewed, textUnread, textUrgent, whyUnread } from "@/lib/typed";
import type { Screening, TypedText } from "@/lib/types";
import { MarkRead } from "./MarkRead";
import { Panel } from "./Panel";

export function Results({ s }: { s: Screening }) {
  const d = difficulty(s);
  const rs = results(s);
  return (
    <div className={`grid items-start gap-6 ${rs.length > 1 ? "lg:grid-cols-2" : ""}`}>
      {rs.map((r) => (
        <Panel key={r.key} title={r.name}>
          <Score r={r} open={s.state === "open"} />
          <ol className="flex flex-col">
            {r.items.map(({ item, value }) => (
              <li key={item.id} className={`grid grid-cols-[24px_1fr_auto_28px] items-baseline gap-3 border-t border-fog py-2.5 text-[15px] ${item.id === ITEM9 && value ? "font-semibold" : ""}`}>
                <span className="text-graphite">{item.n}</span>
                <span>{item.text}</span>
                <span className={`text-right ${typeof value === "number" ? "" : "text-graphite"}`}>{value === undefined && s.state === "open" ? "Not yet" : optionLabel(item.id, value)}</span>
                <span className="text-right font-medium">{typeof value === "number" ? value : ""}</span>
              </li>
            ))}
          </ol>
          {r.key === "phq9" && d !== undefined ? (
            <p className="rounded-[4px] bg-cream p-4 text-[15px]">
              <span className="font-medium">Difficulty (not scored): {optionLabel("difficulty", d)}.</span> {itemText("difficulty")}
            </p>
          ) : null}
          {s.state !== "open" && r.form === "short" && r.total !== null && r.key === "phq9" ? <p className="text-[15px]">Only the PHQ-2 was asked, so item 9 (thoughts of self-harm) was not asked.</p> : null}
          <Trend s={s} r={r} />
          <p className="text-[13px] text-graphite">A screening questionnaire, not a diagnosis.</p>
        </Panel>
      ))}
    </div>
  );
}

function Score({ r, open }: { r: Result; open: boolean }) {
  if (open && r.total === null) return <p className="text-[18px]">{r.answered} of {r.items.length} answered so far. No total yet.</p>;
  if (r.total === null) {
    return (
      <div>
        <p className="text-[24px] font-medium">Incomplete: no final total</p>
        <p>
          {r.answered} of {r.items.length} questions have an answer. The total could be {r.min} to {r.max}
          {r.possible.length ? ` (${r.possible.map((b) => b.label).join(" or ")})` : ""}.
        </p>
      </div>
    );
  }
  return (
    <div>
      <p className="flex flex-wrap items-baseline gap-3">
        <span className="font-serif text-[56px] leading-none tracking-[-0.04em]">{r.total}</span>
        <span className="text-graphite">of {r.outOf}</span>
        {r.band ? <Badge tone="sky">{r.band.label}</Badge> : <Badge>{r.total >= instrument(r.key).short.cutoff ? "3 or more" : "Below 3: the full form was not asked"}</Badge>}
      </p>
      {r.band ? (
        <p className="mt-2 text-[14px] text-graphite">
          Published band: {r.band.label}, {r.band.from} to {r.band.to}
        </p>
      ) : null}
    </div>
  );
}

function Trend({ s, r }: { s: Screening; r: Result }) {
  const list = history(s, r.key);
  if (!list.length) return null;
  const now = r.form === "full" ? r.total : null;
  const rows = [...list.map((e) => ({ date: e.date, total: e.total as number | null })), { date: s.date, total: now }];
  const max = instrument(r.key).max;
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-[16px] font-medium">Earlier totals</h3>
      <ul className="flex flex-col gap-2">
        {rows.map((e, i) => (
          <li key={`${e.date}-${i}`} className="grid grid-cols-[110px_1fr_90px] items-center gap-3 text-[15px]">
            <span>{formatDay(e.date)}</span>
            <span aria-hidden className="h-3 rounded-full bg-cream">
              <span className="block h-3 rounded-full bg-sky" style={{ width: `${((e.total ?? 0) / max) * 100}%` }} />
            </span>
            <span className="text-right">{e.total === null ? "No total" : `${e.total} of ${max}`}</span>
          </li>
        ))}
      </ul>
      {now !== null ? <p className="text-[15px]">Since {formatDay(list[list.length - 1].date)}: {changeWords(now - list[list.length - 1].total)}.</p> : null}
    </div>
  );
}

/** What happened with one typed text. Each sentence needs its record: see tests/claims.ts. */
const readerLine = (t: TypedText): string => {
  if (t.matched.length) return `Urgent flag from the word list (${t.matched.join(", ")}).${t.readAt ? "" : " M1 was not asked."}`;
  if (t.reader === "concern") return `Urgent flag from M1${t.readerNote ? `: ${t.readerNote}` : ""}.`;
  if (textUnread(t)) return `For a person to read. ${whyUnread(t)}`;
  if (t.draft) return "The patient has not sent it yet.";
  if (t.reader === "pending") return t.readAt ? "M1 is reading it." : "M1 has not read it yet.";
  return `${readByM1(t) ? "The word list and M1 raised no flag." : `The word list raised no flag. ${t.readerNote ?? "M1 did not read it."}`} That does not make it safe: please read it.`;
};

/** What the reply to the text was, for the answer the patient then tapped. */
const replyLine = (t: TypedText): string => {
  if (t.reply?.kind === "suggest") return ` M1 suggested "${optionLabel(t.item, t.reply.option)}".`;
  if (t.reply?.kind === "clarify") return t.askedAt ? ` The patient was asked: "${t.reply.question}"` : ` ${t.reply.fromM1 ? "M1" : "The app"} suggested asking: "${t.reply.question}"`;
  return "";
};

/** Everything the patient typed, word for word. */
export function TypedWords({ s, canWrite }: { s: Screening; canWrite: boolean }) {
  const off = mismatches(s);
  return (
    <Panel title="What the patient typed">
      <p className="-mt-3 text-[15px] text-graphite">Word for word. Typed words never change a score.</p>
      <ul className="flex flex-col">
        {entriesOf(s.typed).map(({ last: t, earlier }) => {
          const last = s.answers.filter((a) => a.item === t.item).pop();
          const differs = off.some((a) => a.item === t.item) && t.reply?.kind === "suggest";
          return (
            <li key={t.id} className="flex flex-col gap-2 border-t border-fog py-4">
              <div className="flex flex-wrap items-center gap-2 text-[14px] text-graphite">
                <span>
                  On {itemName(t.item)}: {itemText(t.item)}
                </span>
                <span className="font-medium text-ink">({reviewMark(s, t)})</span>
                {textUrgent(t) ? <span className="rounded-[30px] bg-ink px-3 py-1 text-[12px] font-medium text-paper">Urgent</span> : textUnread(t) ? <span className="rounded-[30px] border border-ink px-3 py-1 text-[12px] font-medium text-ink">To check</span> : null}
              </div>
              <blockquote className="border-l-2 border-ink pl-4 text-[18px] whitespace-pre-wrap">{t.text}</blockquote>
              <p className="text-[14px] text-graphite">
                {readerLine(t)}
                {replyLine(t)} The patient tapped {last ? `"${optionLabel(t.item, last.value)}"` : "no answer"}.
              </p>
              {earlier.length ? (
                <details className="text-[15px]">
                  <summary className="cursor-pointer">Earlier words in the same box ({earlier.length})</summary>
                  <ul className="mt-2 flex flex-col gap-3 border-l border-fog pl-4">
                    {earlier.map((e) => (
                      <li key={e.id}>
                        <p className="whitespace-pre-wrap">&quot;{e.text}&quot;</p>
                        <p className="text-[14px] text-graphite">
                          ({reviewMark(s, e)}) {readerLine(e)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {differs ? <p className="text-[15px] font-medium">The tap and the typed words do not seem to match. Ask the patient. The score uses the tap.</p> : null}
            </li>
          );
        })}
      </ul>
      {canWrite && s.state !== "open" && s.typed.some((t) => !textReviewed(s, t)) ? <MarkRead id={s.id} texts={s.typed.map(({ id, text }) => ({ id, text }))} /> : null}
    </Panel>
  );
}
