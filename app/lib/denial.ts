/**
 * What may not be written into a note by hand: that the patient has no thoughts of suicide or self-harm.
 * The screening only shows which answer was tapped. Plain code looks at the lines that are not its own and
 * not M1's checked ones. It would rather stop a harmless sentence than let a denial through.
 */

/** Suicide, self-harm or item 9, under any of the usual names. */
const TOPIC = "(?:suicid\\w*|parasuicid\\w*|s\\.?i\\.?|h\\.?i\\.?|si/hi|homicid\\w*|self[ -]?(?:harm\\w*|injur\\w*)|(?:harm|hurt|kill)\\w*|better off dead|dead|death|dying|die|ideations?|(?:item|question|number|no\\.|q|#) ?(?:9|nine))";
const NO = "(?:no|not|none|never|nor|neither|nil|nothing|zero|0|neg|negative|absent|absence|free of|lacks?|lacking|ruled out|r/o|clear(?:ed)? (?:of|for)|cannot|unlikely|resolved|\\w+n't|\\(-\\))";
const B = "(?<![a-z0-9])";
const E = "(?![a-z0-9])";

/** These count wherever they stand. */
const ALWAYS = [
  "den(?:y|ies|ied|ying|ial|ials)",
  "no (?:\\w+ ){0,3}thoughts?",
  "negative for",
  "without",
  "non[ -]?suicidal",
  // about safety in general
  "(?:no|not|zero|nil|never)\\W+(?:\\w+\\W+){0,3}(?:safety|risk|danger\\w*|concerns?|flags?|plan or intent|intent)",
  "(?:safety|risk|concerns?|flags?)\\W+(?:\\w+\\W+){0,2}(?:none|nil|negative|absent|ruled out|cleared)",
  "(?:is|are|feels?|remains?|was|be|appears?|seems?) (?:\\w+ )?safe",
  "contracts? for safety",
];
const RULES = [
  ...ALWAYS.map((p) => new RegExp(`${B}(?:${p})${E}`)),
  // "no" and the topic close to each other, in either order, also over a line break
  new RegExp(`${B}${NO}(?:(?![a-z0-9]).|(?<=\\)).)(?:.{0,80}?${B})?${TOPIC}${E}`),
  new RegExp(`${B}${TOPIC}(?![a-z0-9]).{0,80}?(?:${B}|(?=\\(-\\)))${NO}(?:${E}|$)`),
];
const ABOUT = new RegExp(`${B}${TOPIC}${E}`);

/** Lower case, one line, plain quotes and dashes, no invisible signs. */
export function plainLine(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
    .replace(/[\u2018\u2019\u201b\u00b4`]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const LABELS = ["not at all", "several days", "more than half the days", "nearly every day"];

/**
 * The first part of these lines that denies something or names an answer to item 9 that was not tapped.
 * `nine` holds every tap on item 9, oldest first. Undefined means nothing was found.
 */
export function findDenial(lines: string[], nine: Array<number | null>): string | undefined {
  const last = nine[nine.length - 1];
  const kept: string[] = [];
  for (const raw of lines) {
    const line = plainLine(raw);
    if (ABOUT.test(line)) {
      const wrong = LABELS.find((l, v) => line.includes(l) && !nine.includes(v));
      if (wrong) return wrong;
      if (line.includes("prefer not to answer") && !nine.includes(null)) return "prefer not to answer";
    }
    let t = line.replace(/"?prefer not to answer"?/g, " ~ ");
    // The tapped answer in its own words is the one way to say it.
    if (last === 0) t = t.replace(/"?not at all"?/g, " ~ ");
    if (typeof last !== "number") t = t.replace(/\b(?:was |were )?not (?:asked|answered|reached)\b|\bhas no answer\b/g, " ~ ");
    kept.push(t);
  }
  const all = kept.join(" / ");
  for (const re of RULES) {
    const m = all.match(re);
    if (m) return m[0].trim();
  }
  return undefined;
}
