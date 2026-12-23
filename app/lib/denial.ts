/**
 * What a clinician may not write into this note by hand: anything about suicide, self-harm, safety or item 9.
 * That assessment belongs in the action record of the flag. The rule looks at the topic, not at what is said
 * about it, because there is no end to the ways of writing "no". Plain code's own lines and M1's checked
 * ones are not looked at.
 */
import { normalize } from "./safety";

const NINE = "(?:(?:number|no|nr)\\W{0,3}(?:9|nine|ix)|#\\W?9|(?<!(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\\W{1,3})(?:9th|ninth))";
const RESULT = "(?:is|was|were|not|neg\\w*|pos\\w*|zero|0|none|nil|clear|fine|ok\\w*|absent)";
const TOPIC = new RegExp(
  "(?<![a-z0-9])(?:" +
    [
      "\\w*suicid\\w*", "s\\W{0,2}i", "h\\W{0,2}i", "si\\W{0,2}hi", "sib", "nssi", "\\w*ideations?", "kms",
      "self\\W*(?:harm|injur|hurt|mutilat|inflict|destruct)\\w*", "harm\\w*", "hurt\\w*", "\\w*safe\\w*", "\\w*c\\W?s\\W?s\\W?r\\W?s", "columbia",
      "kill\\w*", "die|dies|died|dying|dead|deaths?", "overdos\\w*", "lethal\\w*", "homicid\\w*",
      "end(?:s|ed|ing)?\\W+(?:\\w+\\W+){0,4}(?:life|lives)", "(?:take|takes|taking|took)\\W+(?:\\w+\\W+){0,2}own\\W+(?:life|lives)", "(?:want|wants|wish|wishes|reasons?)\\W+(?:\\w+\\W+){0,2}(?:live|living)", "crisis|988",
      "(?:item|question|q)\\W{0,3}(?:9|nine|ix)",
      // "No. 9" and "the 9th" only next to a question or a result, not in a date or on a list
      `${NINE}\\W+(?:\\w+\\W+){0,2}?(?:items?|questions?|answers?)`, `${NINE}\\W*(?:=|${RESULT}(?![a-z0-9]))`, `(?:neg\\w*|zero|0|nil|none|at all)\\W+(?:\\w+\\W+){0,2}?${NINE}`,
      "(?:last|final)\\W+(?:\\w+\\W+){0,3}?(?:questions?|items?)",
      "\\w*danger\\w*", "risks?|risky|riskier", "\\w*flag\\w*", "end(?:s|ed|ing)?\\W+it", "(?:be|being|been)\\W+gone",
      // the same topic without its name
      "den(?:y|ies|ied|ying|ials?)", "thoughts?", "intent\\w*",
    ].join("|") +
    ")(?![a-z0-9])",
);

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

/**
 * A Greek letter that stands alone is a sign, as in "\u03b2-blocker" or "50 \u00b5g". Inside a word it could hide one,
 * and so could one that looks like a Latin letter, as iota does in "SI". Those stay, and stop the line.
 */
const dropSigns = (plain: string) => plain.replace(/(?<!\p{L})\u03bc(?=(?:g|l|m|mol|iu|s|v)(?![a-z]))/gu, "").replace(/(?<!\p{L})[\u03b1-\u03b5\u03ba-\u03bc\u03c3\u03c9](?!\p{L})/gu, "");

export type Topic = { line: string; word: string };

/** The first of the clinician's own lines that names the topic, and the word that did it. Undefined means none does. */
export function findTopic(lines: string[]): Topic | undefined {
  const cause = (t: string) => {
    const plain = dropSigns(plainLine(t));
    const m = TOPIC.exec(plain) ?? TOPIC.exec(normalize(t));
    if (m) return `"${m[0]}"`;
    // Another alphabet cannot be read by this rule, so it does not pass it.
    const other = /[^\P{L}a-z\u00df-\u024f]+/u.exec(plain);
    return other ? `"${other[0]}", letters this check cannot read` : undefined;
  };
  // Then over a line break: "self-" and "harm" on two lines.
  for (const line of [...lines, lines.join(" ")]) {
    const word = cause(line);
    if (word) return { line, word };
  }
  return undefined;
}
