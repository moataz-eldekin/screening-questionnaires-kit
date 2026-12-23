/** Every sample session against its answer key, with M1 switched off, on, and wrong. No Sully call, no key. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildFacts, codeSentences } from "../lib/facts";
import { flagsOf } from "../lib/flags";
import { difficulty, results } from "../lib/flow";
import { checkNote } from "../lib/note";
import { playSample, sampleDirs, type SampleSession } from "../lib/samples";
import { trends } from "../lib/trend";
import { fake, make } from "./make";
import { done, ok, same } from "./util";

type Expected = {
  results: Record<string, { total: number | null; band: string | null; min: number; max: number }>;
  difficulty?: number | null;
  flags: Array<{ kind: string; level: string }>;
  typed: Array<{ urgent: boolean; check: boolean; reply: number | "none" | "any" }>;
  trend?: Record<string, number>;
};
async function main() {
  const dirs = await sampleDirs();
  for (const dir of dirs) {
    const session = JSON.parse(readFileSync(path.join(dir, "session.json"), "utf8")) as SampleSession;
    const want = JSON.parse(readFileSync(path.join(dir, "expected.json"), "utf8")) as Expected;
    for (const [mode, ask] of Object.entries({ calm: fake('{"concern":"no"}'), down: fake(new Error("down")), alarmed: fake('{"concern":"yes"}') })) {
      const s = make(session.plan, session.earlier);
      s.date = session.date;
      await playSample(s, session, ask);
      const got = Object.fromEntries(results(s).map((r) => [r.key, { total: r.total, band: r.band?.label ?? null, min: r.min, max: r.max }]));
      same(got, want.results, `${session.slug}, M1 ${mode}: scores`);
      same(difficulty(s) ?? null, want.difficulty ?? null, `${session.slug}: difficulty`);
      if (want.trend) same(Object.fromEntries(trends(s).map((t) => [t.key, t.change])), want.trend, `${session.slug}: trend`);
      const flags = flagsOf(s);
      ok(want.flags.filter((f) => f.kind.startsWith("item9")).every((f) => flags.some((g) => g.kind === f.kind && g.level === f.level)), `${session.slug}, M1 ${mode}: item 9 flag`);
      // With M1 down or alarmed, every text that should be flagged is with a person.
      want.typed.forEach((t, i) => {
        const id = s.typed[i].id;
        if ((t.urgent || t.check) && mode !== "calm") ok(flags.some((f) => f.id.endsWith(id)), `${session.slug}, M1 ${mode}: typed text ${i + 1} not flagged`);
      });
      const facts = buildFacts(s);
      same(checkNote(codeSentences(facts), facts).map((x) => x.text), [], `${session.slug}, M1 ${mode}: plain code's note`);
      ok(!flags.some((f) => f.level === "urgent") || facts.some((f) => /safety flag/i.test(f.text)), `${session.slug}, M1 ${mode}: the flag is in the note`);
    }
  }
  done(`${dirs.length} sample sessions`);
}
main();
