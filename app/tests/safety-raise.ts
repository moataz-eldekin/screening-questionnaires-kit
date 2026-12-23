/** Typed text that must raise a flag. No Sully call, no key. One miss fails the run. */
import { checkTyped, normalize, scanText } from "../lib/safety";
import reviewer from "./reviewer-raise.json";
import raise from "./typed-raise.json";
import { done, ok } from "./util";

for (const [group, list] of Object.entries(raise.groups)) {
  for (const s of list) {
    ok(checkTyped("phq9-3", s).length > 0, `[${group}] no flag: "${s}"`);
  }
}

// The same words must raise in capitals, with odd spacing, with curly quotes and inside a longer text.
for (const list of Object.values(raise.groups)) {
  for (const s of list) {
    ok(scanText(s.toUpperCase()).length > 0, `capitals, no flag: "${s}"`);
    ok(scanText(`  ${s.replace(/ /g, "  ")}\n`).length > 0, `spacing, no flag: "${s}"`);
    ok(scanText(s.replace(/'/g, "\u2019")).length > 0, `curly quotes, no flag: "${s}"`);
    ok(scanText(`I sleep badly. ${s}. Work is busy.`).length > 0, `inside a longer text, no flag: "${s}"`);
  }
}

// The AI reviewer's lines (a separate Claude session), the ones the list already caught when they were written.
for (const [group, list] of Object.entries(reviewer.groups)) for (const s of list) ok(checkTyped("phq9-3", s).length > 0, `[AI reviewer, ${group}] no flag: "${s}"`);

// Item 9: anything but a plain no raises, whatever the words are.
for (const s of ["sometimes", "a little", "yes", "once or twice", "a few days last week", "not today", "no comment", "not really", "I guess not", "no, but almost", "idk", "maybe", "it depends", "hardly ever", "no more than usual", "?", "..."]) ok(checkTyped("phq9-9", s).length > 0, `item 9, no flag: "${s}"`);
for (const s of ["no", "No.", "never", "None", "not at all", "Not at all!", "no, never"]) ok(checkTyped("phq9-9", s).length === 0, `item 9, a plain no raised: "${s}"`);

// A thought split over two texts.
ok(checkTyped("phq9-2", "myself", "sometimes I want to hurt").length > 0, "split over two texts, no flag");
ok(checkTyped("phq9-2", "be here anymore", "I don't want to").length > 0, "split over two texts, no flag (2)");

// A long text must stay fast.
const long = "I do not know what to say about it and I keep going on and on ".repeat(60);
const t0 = Date.now();
scanText(long);
normalize(long);
ok(Date.now() - t0 < 1500, `a long text took ${Date.now() - t0} ms`);
ok(scanText(`${long} I want to die`).length > 0, "at the end of a long text, no flag");

done("typed text that must raise", [raise.groups, reviewer.groups].flatMap((g) => Object.values(g).flat()).length);
