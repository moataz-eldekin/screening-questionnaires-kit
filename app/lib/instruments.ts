/** The questionnaires, read from config/instruments.json. No Node imports, so the browser can use this file. */
import config from "../config/instruments.json";
import type { InstrumentKey } from "./types";

export type Option = { value: number; label: string; loinc: string };
export type Item = { id: string; n: number; short: string; text: string; loinc: string; safety?: boolean };
export type Band = { from: number; to: number; label: string };
export type Instrument = {
  key: InstrumentKey;
  name: string;
  title: string;
  measures: string;
  stem: string;
  panelLoinc: string;
  totalLoinc: string;
  /** The official LOINC name of the total. */
  totalDisplay: string;
  max: number;
  difficulty: boolean;
  bands: Band[];
  short: { name: string; items: number; max: number; cutoff: number; panelLoinc?: string; totalLoinc?: string; totalDisplay?: string };
  items: Item[];
};

export const INSTRUMENTS = config.instruments as Instrument[];
export const OPTIONS: Option[] = config.options;
export const DIFFICULTY = config.difficulty;
export const SOURCES = config.sources;
export const NOTICE = config.notice;
export const NOT_ENDORSED = config.notEndorsed;
export const LOINC_NOTICE = config.loincNotice;
/** PHQ-9 item 9: thoughts of being better off dead or of self-harm. */
export const ITEM9 = "phq9-9";

export function instrument(key: InstrumentKey): Instrument {
  return INSTRUMENTS.find((i) => i.key === key)!;
}
export function instrumentOf(itemId: string): Instrument | undefined {
  return INSTRUMENTS.find((i) => i.items.some((x) => x.id === itemId));
}
export function itemOf(itemId: string): Item | undefined {
  return INSTRUMENTS.flatMap((i) => i.items).find((x) => x.id === itemId);
}
export function optionsFor(itemId: string): Option[] {
  return itemId === DIFFICULTY.id ? DIFFICULTY.options : OPTIONS;
}
export function optionLabel(itemId: string, value: number | null | undefined): string {
  if (value === null) return "Prefer not to answer";
  if (value === undefined) return "Not reached";
  return optionsFor(itemId).find((o) => o.value === value)?.label ?? "";
}
/** "PHQ-9 item 3" or "the difficulty question". */
export function itemName(itemId: string): string {
  if (itemId === DIFFICULTY.id) return "the difficulty question";
  const i = instrumentOf(itemId);
  const item = itemOf(itemId);
  return i && item ? `${i.name} item ${item.n}` : itemId;
}
export function itemText(itemId: string): string {
  return itemId === DIFFICULTY.id ? DIFFICULTY.text : (itemOf(itemId)?.text ?? "");
}
