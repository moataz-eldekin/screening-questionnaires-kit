/**
 * What a clinician may not write into this note by hand: anything about suicide, self-harm, safety or item 9.
 * That assessment belongs in the action record of the flag. The rule looks at the topic, not at what is said
 * about it, because there is no end to the ways of writing "no". Plain code's own lines and M1's checked
 * ones are not looked at.
 */
import { normalize } from "./safety";

const TOPIC = new RegExp(
  "(?<![a-z0-9])(?:" +
    [
      "\\w*suicid\\w*", "s\\W{0,2}i", "h\\W{0,2}i", "si\\W{0,2}hi", "sib", "nssi", "\\w*ideations?", "kms",
      "self\\W*(?:harm|injur|hurt|mutilat|inflict|destruct)\\w*", "harm\\w*", "hurt\\w*", "\\w*safe\\w*", "\\w*c\\W?s\\W?s\\W?r\\W?s", "columbia",
      "kill\\w*", "die|dies|died|dying|dead|deaths?", "overdos\\w*", "lethal\\w*", "homicid\\w*",
      "end(?:s|ed|ing)?\\W+(?:\\w+\\W+){0,4}(?:life|lives)", "(?:take|takes|taking|took)\\W+(?:\\w+\\W+){0,2}own\\W+(?:life|lives)", "(?:want|wants|wish|wishes|reasons?)\\W+(?:\\w+\\W+){0,2}(?:live|living)", "crisis|988",
      "(?:item|question|number|no|nr|q)\\W{0,3}(?:9|nine)", "#\\W?9", "9th|ninth",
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

/** The first of the clinician's own lines that names the topic. Undefined means none does. */
export function findTopic(lines: string[]): string | undefined {
  const names = (t: string) => {
    const plain = plainLine(t);
    // Another alphabet cannot be read by this rule, so it does not pass it.
    return TOPIC.test(plain) || TOPIC.test(normalize(t)) || /[^\P{L}a-z\u00df-\u024f]/u.test(plain);
  };
  // Also over a line break: "self-" and "harm" on two lines.
  return lines.find(names) ?? (names(lines.join(" ")) ? lines.join(" ") : undefined);
}
