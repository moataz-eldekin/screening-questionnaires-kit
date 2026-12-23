/** Plain-code scoring. Only tapped answers count. No model is involved, and a total is never shown as final with an answer missing. */
import { instrument, type Band, type Item } from "./instruments";
import type { AnswerEvent, InstrumentKey } from "./types";

/** The last tap for each question. */
export function latest(answers: AnswerEvent[]): Map<string, AnswerEvent> {
  const m = new Map<string, AnswerEvent>();
  for (const a of answers) m.set(a.item, a);
  return m;
}

export function bandFor(key: InstrumentKey, total: number): Band {
  const band = instrument(key).bands.find((b) => total >= b.from && total <= b.to);
  if (!band) throw new Error(`${total} is outside the ${instrument(key).name} range`);
  return band;
}

export type ItemResult = { item: Item; value: number | null | undefined };
export type Result = {
  key: InstrumentKey;
  /** PHQ-9, or PHQ-2 when only the short form was asked. */
  name: string;
  form: "full" | "short";
  outOf: number;
  items: ItemResult[];
  answered: number;
  /** Questions with no score: declined (null) or not reached (undefined). */
  declined: Item[];
  notReached: Item[];
  /** The final total, or null while an answer is missing. */
  total: number | null;
  /** The lowest and highest total the missing answers allow. */
  min: number;
  max: number;
  /** Full form only, and only with a final total. */
  band: Band | null;
  /** Every band the total could still fall in. */
  possible: Band[];
  /** Short form only: 3 or more asks for the full form. */
  belowCutoff: boolean;
};

export function scoreItems(key: InstrumentKey, form: "full" | "short", values: Map<string, number | null | undefined>): Result {
  const ins = instrument(key);
  const list = form === "full" ? ins.items : ins.items.slice(0, ins.short.items);
  const items = list.map((item) => ({ item, value: values.get(item.id) }));
  const known = items.filter((x) => typeof x.value === "number");
  const sum = known.reduce((n, x) => n + (x.value as number), 0);
  const missing = items.length - known.length;
  const max = sum + 3 * missing;
  const complete = missing === 0;
  return {
    key,
    name: form === "full" ? ins.name : ins.short.name,
    form,
    outOf: form === "full" ? ins.max : ins.short.max,
    items,
    answered: known.length,
    declined: items.filter((x) => x.value === null).map((x) => x.item),
    notReached: items.filter((x) => x.value === undefined).map((x) => x.item),
    total: complete ? sum : null,
    min: sum,
    max,
    band: complete && form === "full" ? bandFor(key, sum) : null,
    possible: form === "full" ? ins.bands.filter((b) => b.to >= sum && b.from <= max) : [],
    belowCutoff: form === "short" && complete && sum < ins.short.cutoff,
  };
}
