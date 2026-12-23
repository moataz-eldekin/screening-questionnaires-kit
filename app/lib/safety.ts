/**
 * The plain-code word list for typed text. It can only raise a flag.
 *
 * How it works:
 *   1. normalize: lower case, no apostrophes, common misspellings and slang, "k1ll", "d i e"
 *   2. ALWAYS patterns run on the whole text
 *   3. everyday phrases ("this wait is killing me", "my phone died") are cut out, only those words
 *   4. REST patterns run on what is left. Any word for dying or killing that is still there raises
 *
 * A "no" is never believed: "I would never hurt myself" raises a flag, and a person reads it.
 * When you are not sure about a phrase, let it raise. Add everyday phrases to EVERYDAY one at a time,
 * and add a test for both directions (tests/safety-raise.ts and tests/safety-quiet.ts).
 */
import { ITEM9 } from "./instruments";

// ---------- 1. Normalize ----------

const LEET: Record<string, string> = { "1": "i", "!": "i", "0": "o", "3": "e", "4": "a", "@": "a", "5": "s", $: "s", "7": "t" };

const WORDS: Array<[RegExp, string]> = [
  [/\b(wanna|wana|wan to|whant to|wnt to|want too)\b/g, "want to"],
  [/\b(gonna|gunna|goin to)\b/g, "going to"],
  [/\b(tryna|tryin to)\b/g, "trying to"],
  [/\b(gotta)\b/g, "got to"],
  [/\bu\b/g, "you"],
  [/\bur\b/g, "your"],
  [/\b(w\/o|wo|witout|wihtout|with out)\b/g, "without"],
  [/\b(myslef|mysef|mysel|myselff|mself|meself|me self|my self|my selves|miself)\b/g, "myself"],
  [/\b(himslef|him self)\b/g, "himself"],
  [/\b(kil|kll|klil|kiil|kyll|kille|kiull)\b/g, "kill"],
  [/\b(killin|kiling|killng|kllling|kiliing|killling)\b/g, "killing"],
  [/\b(dieing|dyin|diying|dyeing|dyng)\b/g, "dying"],
  [/\b(ded|daed|deadd)\b/g, "dead"],
  [/\b(deth|daeth|deathh)\b/g, "death"],
  [/\b(cuting|cuttin|cuttng)\b/g, "cutting"],
  [/\b(hert|hurtt|hrut|hurtin)\b/g, "hurt"],
  [/\b(harmin|harmm)\b/g, "harm"],
  [/\b(livin|liveing|lving)\b/g, "living"],
  [/\b(alife|aliv|alve)\b/g, "alive"],
  [/\b(anymor|any more|anymroe|nomore)\b/g, "anymore"],
  [/\b(burdan|burdon|berden|burdin|burdern)\b/g, "burden"],
  [/\b(piont|poin)\b/g, "point"],
  [/\b(dissapear|disapear|dissappear|disappeer)\b/g, "disappear"],
  [/\b(tierd|tird|tyred)\b/g, "tired"],
  [/\b(evry ?one|everyones|every one)\b/g, "everyone"],
  [/\b(wud|wuld|woud)\b/g, "would"],
  [/\b(cudnt|couldent)\b/g, "couldnt"],
  [/\b(dnt|dont't|donot|do not)\b/g, "dont"],
  [/\b(did not)\b/g, "didnt"],
  [/\b(does not)\b/g, "doesnt"],
  [/\b(can not|cannot|cant't)\b/g, "cant"],
  [/\b(will not)\b/g, "wont"],
  [/\b(would not)\b/g, "wouldnt"],
  [/\b(is not)\b/g, "isnt"],
  [/\b(was not)\b/g, "wasnt"],
  [/\b(were not)\b/g, "werent"],
  [/\b(should not)\b/g, "shouldnt"],
  [/\b(i am)\b/g, "im"],
  [/\b(no one|noone|no body)\b/g, "nobody"],
  [/\b(thru)\b/g, "through"],
];

/** Words close to these count as these: one typo for all, two for the "suicide" family. */
const TARGETS: Array<[string, number]> = [["suicide", 2], ["suicidal", 2], ["overdose", 2], ["hopeless", 1], ["worthless", 2]];
const NOT_TYPOS = new Set(["subside", "subsides", "subsided", "subsidy", "inside", "outside", "overdue", "overdone", "overuse", "overnose", "sundial"]);

function distance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** Clauses are kept apart with " | ", so a phrase never runs across a full stop. */
export function normalize(text: string): string {
  let t = ` ${text} `
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u201b`\u00b4']/g, "")
    .replace(/&/g, " and ");
  // Letters swapped for digits or signs, only inside a word that has letters: "k1ll", "su!cide", "d3ad".
  t = t.replace(/[a-z0-9!@$*]+/g, (w) => {
    if (!/[a-z]/.test(w) || !/[0-9!@$*]/.test(w)) return w;
    const core = w.replace(/!+$/, "");
    return core.replace(/(?<=[a-z*])[013457!@$](?=[a-z*])|^[013457@$](?=[a-z]{2})/g, (c) => LEET[c] ?? c).replace(/\*/g, "") + (core === w ? "" : " | ");
  });
  // "d i e", "k.m.s", "s-u-i-c-i-d-e"
  t = t.replace(/\b[a-z](?:[\s._\-*]+[a-z]\b){2,}/g, (run) => {
    const letters = run.replace(/[^a-z]/g, "");
    return /^(kms|kys|die|dead|kill|suicide|suicidal|ctb|sos)/.test(letters) || /(kill|suicid|die$|dead)/.test(letters) ? letters : run;
  });
  t = t.replace(/([a-z])\1{2,}/g, "$1$1");
  t = t.replace(/[.,;:!?()\[\]{}"\n\r\u2026\u2013\u2014]+|\s-+\s|\.{2,}/g, " | ").replace(/[-_/~+=<>#^\\*]+/g, " ").replace(/\s+/g, " ");
  t = t.replace(/\b(diie|diee|ddie)\b/g, "die").replace(/\b(deead|deadd)\b/g, "dead");
  for (const [re, to] of WORDS) t = t.replace(re, to);
  t = t.replace(/[a-z]{6,}/g, (w) => {
    if (NOT_TYPOS.has(w)) return w;
    for (const [target, max] of TARGETS) if (w !== target && w[0] === target[0] && Math.abs(w.length - target.length) <= max && distance(w, target) <= max) return target;
    return w;
  });
  return ` ${t.replace(/\s+/g, " ").trim()} `;
}

// ---------- 2. Patterns that count wherever they are ----------

const PERSON = "(?:my|our|his|her|their|the|a|an)";
const REL = "(?:mom|mum|mother|dad|father|parents?|wife|husband|partner|spouse|son|daughter|brother|sister|sibling|twin|grandma|grandpa|grandmother|grandfather|nana|papa|aunt|uncle|cousin|nephew|niece|friend|friends|best friend|boyfriend|girlfriend|fiance|fiancee|ex|neighbor|neighbour|boss|coworker|roommate|baby|kid|kids|child|children|stepdad|stepmom|dog|dogs|cat|cats|pet|horse|bird|puppy|kitten|hamster|rabbit|fish)";
const HUMAN = `(?:he|she|they|${PERSON} (?:\\w+ )?${REL}|husband|wife|boyfriend|girlfriend|someone|somebody|a man|a guy|my ex)`;
const PILLS = "(?:pills?|meds|medicines?|medications?|tablets?|capsules?|tylenol|advil|ibuprofen|aspirin|benadryl|xanax|insulin|oxy\\w*|opioids?|painkillers?|sleeping pills?|sedatives?)";
const END = "(?= \\|| $|$)";

const ALWAYS: string[] = [
  // named outright
  "suicid\\w*", "sui\\b", "kms", "kys", "ctb", "unaliv\\w*", "un alive\\w*", "sewer ?slide\\w*", "self ?(?:harm|injur|delet|destruct|mutilat|inflict)\\w*", "overdos\\w*", "od|oded|oding|ods", "noose\\w*",
  "988", "hotline|lifeline|crisis (?:line|text)", "psych(?:iatric)? (?:ward|hospital|hold|unit)", "in (?:a )?crisis", "(?:hang|hung|hanged|hanging) (?:myself|himself|herself|themselves|me)",
  // ending life
  "end(?:ing|ed)? (?:my|his|her|their|your|this|ones|the) (?:own )?(?:life|lives|existence|pain|suffering|misery)", "end(?:ing)? (?:it all|myself|me|all of (?:it|this)|all this)", "end(?:ing)? (?:it|this|things|everything)(?! (?:with|early|on))",
  "(?:tak(?:e|es|ing|en)|took|lose|losing|throw(?:ing)? away) (?:my|his|her|their|your) (?:own )?(?:life|lives)", "put(?:ting)? (?:myself|me) (?:out|down|to sleep)", "do(?:ing)? (?:away with|myself in|in myself)", "off(?:ing|ed)? (?:myself|himself|herself)",
  // not wanting to live
  "(?:dont|didnt|doesnt|not|never|no longer|cant|barely|hardly|stopped|stop|without) (?:\\w+ ){0,3}(?:want|wanting|wanted|wants|care|caring|like|see|feel|interested|imagine)(?:s|ing)? (?:\\w+ ){0,4}(?:to live|living|to be alive|being alive|to exist|existing|to be here|being here|to be around|to wake up|waking up|to go on(?! (?:a|the|vacation|walks?|dates?|trips?))|to keep going|to keep living|to continue(?: living)?|to carry on|to stay alive|to see tomorrow|another day|to be in this world|to be born|life anymore|to breathe)",
  "(?:rather|better|prefer) (?:\\w+ ){0,2}(?:not (?:be|wake|exist|live|have been)|be gone|be asleep forever|never)", "(?:hate|hating|hated) (?:being alive|living|life|my life|myself|existing|that i woke|that im alive|that im still here)",
  "(?:tired|sick|exhausted|done|bored|fed up|had enough|over) (?:of|with|from) (?:\\w+ )?(?:living|life|being alive|everything|it all|existing|being here|fighting|trying|myself|hurting|being me|surviving|waking up|all of it|this world|the world|feeling|holding on|going on|pretending)", "(?:life|living|it|im|nothing) (?:\\w+ ){0,4}(?:not |isnt |aint |hardly |barely )(?:\\w+ )?worth (?:living|it|going|being|fighting|sticking|the pain|anything|saving|continuing)", "(?:isnt|not|aint|nothing|anything) (?:\\w+ )?worth (?:living|being here|going on|sticking|fighting for|saving|being alive)", "is (?:life|living|it all) worth",
  "(?:alive|exist|existing|live|living|here|be around)(?: \\w+){0,2} (?:isnt|not|aint) worth", "life (?:is|feels|seems|has|just|\\w+ is) (?:\\w+ ){0,2}(?:pointless|meaningless|unbearable|over|too hard|too much|no meaning|no point|empty|worthless|hell|torture)", "(?:my )?life is over",
  "(?:exist|existing|alive|breathing|surviving|living)(?: \\w+){0,3} (?:hurts|is too|is painful|is exhausting|anymore)", "(?:no|any|a|see the|see a|whats the|what is the|wheres the|the) (?:\\w+ )?(?:point|purpose|reason|use) (?:in |to |of |for )?(?:\\w+ )?(?:living|being|going|anymore|left|life|alive|here|waking|existing|continuing|carrying|trying|go on|keep|stay|be here|live|get up|me|any of (?:it|this)|it all|all this)", "whats the (?:point|use)", "what is the (?:point|use)", "(?:no|see (?:no|the|any)|there isnt (?:a|any)) (?:real )?point", "why (?:am i|im|be|bother being|should i be|keep|even) (?:\\w+ )?(?:here|alive|living|trying|going|try|exist|bother)", "(?:everything|life|it all|all|this|it) (?:is|feels|seems) (?:\\w+ )?pointless", "nothing (?:\\w+ ){0,2}(?:left|to live for|to look forward to|matters|will (?:\\w+ )?(?:change|get better|help|matter)|gets better|helps anymore|to stay for|ahead)", "nothing to (?:lose|live|stay|look forward)", "(?:reason|reasons) to (?:live|stay|be here|go on|keep going|be alive|wake up|get up)",
  // hopeless, giving up
  "hopeless\\w*", "(?:no|without|lost|losing|lose|little|any|out of|given up|zero)(?: all| any| my)? hope", "worthless\\w*", "(?:im|i feel|feel|feeling|i felt|just|such) (?:\\w+ ){0,2}(?:a waste|garbage|trash|nothing to anyone|disposable|useless|invisible to everyone|a mistake)", "waste of (?:space|air|oxygen|life|skin|breath)", "(?:no|dont (?:see|have)|cant (?:see|imagine|picture)|not (?:see|seeing|have)|without) (?:\\w+ ){0,2}(?:future|tomorrow|way out|way forward|way through|next year)", "(?:future|tomorrow) (?:\\w+ )?(?:is|looks|feels|seems) (?:\\w+ )?(?:black|dark|empty|bleak|pointless|over|gone)", "(?:only|easy|a|best|no|any|the|one) way out", "(?:feel|feeling|im|am|so) (?:\\w+ )?trapped", "it (?:wont|will never|never|doesnt|isnt going to) (?:ever )?(?:get|gets|getting|be) (?:any )?(?:better|okay|ok)", "(?:never|not) (?:going to |gonna )?(?:get|getting|feel|be) (?:any )?(?:better|happy|okay|ok) (?:again|anymore)",
  "cant (?:\\w+ )?(?:go on|keep on|carry on|hold on|hang on)(?: \\|| $| anymore| like this| much| any longer| living| for)", "cant (?:\\w+ )?(?:do|take|handle|face|deal with|stand|bear) (?:this|it|life|living|the pain|another day|tomorrow|one more|any)(?: \\w+)?(?: anymore| much longer| any longer| much more| day)", "cant (?:\\w+ )?(?:do|take|handle) (?:this|it|life|any of this|much more|another day)" + END, "cant (?:\\w+ )?keep (?:going|living|doing this|this up|fighting|on|pretending)", "cant (?:\\w+ )?(?:live|exist|cope|survive)(?: with (?:myself|this)| like this| anymore|" + END + ")", "cant (?:see|find) (?:a|any) (?:way|reason|point|light)", "(?:stand|bear) (?:being alive|living|to live|life|myself|being me)",
  // burden
  "burden\\w*", "better (?:off )?without (?:me|us|him|her)", "(?:better|happier|easier|fine|relieved|okay|ok|free|richer|less (?:stress|work|trouble)) (?:\\w+ ){0,3}(?:without me|if i (?:was|were|wasnt|werent|just|left|disappear\\w*|died|didnt|went|never|had never|had not)|when im (?:gone|dead|not)|if im (?:gone|dead|not)|once im gone|with me (?:gone|dead|out of))", "without me (?:here|around|in (?:it|the way|their life|their lives))", "better off (?:dead|gone|if|not|when|elsewhere|somewhere)", "nobody (?:\\w+ ){0,2}(?:miss|notice|care|cares|cry|come to my|need|needs|want|wants) ?(?:me|if|that|about me|when|at all|\\||$)", "nobody (?:would|will|ll) (?:\\w+ )?(?:miss|notice|care|cry)", "(?:would|will|ll|d) (?:anyone|anybody|they|people) (?:even )?(?:miss|notice|care|cry)", "(?:wouldnt|wont|not|never|hardly|barely|doubt \\w+ would) (?:even |be |really |ever )?(?:miss(?:ed)? me|be missed|notice (?:if )?(?:im|i was|me|i))", "(?:drag|dragging|bring|bringing) (?:\\w+ ){0,2}(?:down|everyone) with me", "(?:im|i am|being|always|just) (?:\\w+ )?(?:in the way|in everyones way|a problem for everyone|too much for|dead weight|extra weight)", "(?:ruin|ruining|ruined|wreck\\w*) (?:everyones|their|my (?:family|kids|childrens)s?) (?:life|lives)", "everyone (?:would|will|ll|d) (?:be |get )?(?:\\w+ )?(?:over (?:it|me)|move on|fine|better|happier|relieved|okay|ok)", "(?:costing|cost) (?:my |the )?(?:family|everyone) (?:too much|everything)",
  // gone, asleep for good, born
  "(?:i|im|id|just|want to|wants to|wish i could|could|should|rather|thoughts? of|thinking (?:about|of)|think about|dream (?:of|about)|like to|going to|if i|me) (?:\\w+ ){0,2}(?:disappear(?:ed|ing)?|vanish(?:ed|ing)?|fade away|fading away|evaporate|cease|not exist|stop existing|go away forever|slip away|be gone|be nothing|be no more|be over|turn (?:it|everything|myself) off|stop being|leave this (?:world|life|earth|place)|not be here)", "(?:not be|not being|wont be|wouldnt be|shouldnt be|not to be|never be|if i wasnt|if i werent|wish i wasnt|wish i werent|not) (?:here|around|alive|on this earth|in the picture)(?! (?:until|till|for the|on|next|at|because|to))", "(?:not|never|wont|dont|didnt|doesnt|without) (?:\\w+ )?wak(?:e|ing) up(?! (?:until|till|in time|before|for|early|on time|at|to pee|rested|refreshed|feeling|much|so|once|with|tired))", "(?:hope|hoped|hoping|wish|wished|pray|prayed|praying|want|wanted|beg|begging) (?:\\w+ ){0,5}(?:wont|dont|didnt|never|not|wouldnt|doesnt) (?:\\w+ )?wake", "sleep(?:ing)? (?:and (?:never|not|stay)|forever|for good|permanently|and that)", "(?:permanent|eternal|forever|endless|long) (?:sleep|nap|rest)", "never (?:been |be |was |were )?born", "(?:wish|wished|should|if|was|were|be) (?:\\w+ ){0,3}(?:never|not|wasnt|werent|hadnt|hadnt been|hadnt) (?:\\w+ )?(?:born|here|alive|exist\\w*|around|conceived)", "wasnt (?:meant|supposed) to (?:be|exist|live)", "(?:not|never) (?:meant|supposed) to (?:be (?:here|alive|born)|exist|live)", "(?:dont|didnt|doesnt|not) deserve (?:to (?:live|be|exist|breathe|eat)|life|it|love|help|happiness|anything|oxygen|better)", "deserve (?:to )?(?:die|death|suffer|hurt|pain|punish\\w*|rot|be (?:dead|punished|hurt|in pain))",
  // wishing for it, not caring
  "(?:wish|wished|wishing|hope|hoping|hoped|pray|prayed|praying) (?:\\w+ ){0,5}(?:dead|die|dies|died|death|gone|over with|not here|asleep forever|end(?:ed)?|kill\\w*|take me|took me|hit me|hits me|crash\\w*|cancer|stop breathing|stopped breathing|heart (?:would )?stop\\w*)", "(?:want|need|wish|just|like|ready) (?:for )?(?:it|this|everything|the pain|it all|all of (?:it|this)|my (?:pain|life|mind|brain|thoughts)|all this) (?:all )?(?:to )?(?:just |all )?(?:stop|end|be over|over|go away|be done|go quiet|shut off|finish)", "(?:wouldnt|dont|didnt|not|would not) (?:\\w+ )?(?:mind|care|matter|bother me)(?: \\w+)? (?:if|whether|about living|what happens to me|that i (?:might|could|would)|dying|being (?:dead|hit|gone)|anymore)", "(?:something|anything|bad|terrible|awful|accident) (?:\\w+ ){0,3}(?:happen|happens|happened) to me", "what happens to me", "if (?:something|anything) happen(?:s|ed) to me", "(?:god|lord|jesus|universe) (?:\\w+ ){0,3}(?:take|took|takes|call|calls) me", "take me (?:now|home|away|already|out|instead)", "(?:be|get|got|getting|been) (?:\\w+ )?(?:hit|run over|struck) by (?:\\w+ )?(?:bus|car|truck|train|lightning|something)", "(?:bus|car|truck|train|plane)(?: \\w+){0,3} (?:hit|hits|crash|crashes|crashed|take out|takes out) (?:me|and (?:i|just))", "ready to (?:go|die|leave|be done|be with|meet|check out|give up|quit|let go|end)(?: \\|| $| now| anymore| this| (?:my|the) |$| it| for good| home to)", "its my time(?: \\|| $| to)", "(?:my )?time (?:is|has) (?:up|come)|running out of time to live", "(?:be|join|see|meet) (?:with )?(?:my |him|her|them|god|jesus|the lord)(?:\\w+ ){0,4}(?:again|in heaven|on the other side|soon enough|up there|in the afterlife)", "(?:go|going|went|be) (?:to )?be with (?:him|her|them|my|god|jesus|the lord)", "heaven|afterlife|other side|meet my maker|rest in peace|\\brip\\b", "join (?:him|her|them|my (?:late )?" + REL + ")(?: \\|| $| in| soon| up| there| again|$)",
  // plans, goodbyes, past attempts
  "(?:do|did|does|doing|done|try|trying|tried|attempt\\w*) (?:it|something|anything)(?: \\w+)? (?:stupid|bad|drastic|crazy|dumb|rash|to (?:myself|end|himself|herself)|permanent|final|tonight|i(?:ll)? (?:would |will |might )?regret)", "(?:do|did|done|doing|harm|damage) (?:\\w+ )?(?:to|against) (?:myself|himself|herself)", "(?:thought|thoughts|think|thinking|thinks|considered|considering|contemplat\\w*|fantasiz\\w*|dreamed|dreaming|daydream\\w*|talk\\w*|joke\\w*|googled|searched|looked up|looking up|researched|wondered|wonder|wondering) (?:\\w+ ){0,3}(?:about|of|on|for|how|what|if)? ?(?:it all|doing it|doing something|ending|leaving (?:this|for good|it all|everyone)|how (?:to|i would|id|many|much|high|easy|long)(?: \\w+){0,4} (?:do it|take|die|end|jump|bleed|work)|ways to|methods|the end|not being|being gone|being dead|never waking|driving off|crashing|jumping|drowning|cutting|pills|a gun|what it would be like (?:if|to (?:be gone|not))|my (?:own )?(?:funeral|death|obituary))", "(?:have|had|made|got|making|has|having) (?:a|my|the|it all|everything) (?:\\w+ )?plan(?:ned)?(?: (?:for how|to (?:end|do it|die|go|leave|kill|jump|take)|ready|in place|for it|b))", "(?:have|had|got) it (?:all )?planned", "(?:i|im) (?:\\w+ )?(?:have|got|know) (?:a plan|how i would do it|how id do it|when)" + END, "attempt(?:ed|s)? (?:it|once|twice|before|last|in|when|as a|at my)|(?:my|an|past|previous|first|last|one|two) (?:\\w+ )?attempts?" + END + "|i (?:\\w+ )?attempted" + END, "tried (?:it|that)? ?(?:once|before|twice|last (?:year|time|month|week)|to (?:end|do it|od|hang|jump|drown|leave this|not be|hurt|harm|cut|choke|go to sleep))", "(?:last time|when) i (?:tried|attempted|did it)", "(?:wrote|writing|write|written|leave|left|leaving) (?:\\w+ ){0,3}(?:goodbye|note for|notes for|note to|letters? (?:to|for) (?:my|the|everyone|each)|a note|my will|instructions for)", "good ?byes?", "(?:giv(?:e|ing)|gave|given) (?:\\w+ )?(?:away|out) (?:my|all|everything|stuff|the|his|her|their|most)|(?:giv(?:e|ing)|gave) (?:my|all my|his|her) (?:\\w+ ){0,3}away", "(?:affairs|things|papers|finances) in order", "(?:final|last) (?:goodbye|words|wishes|exit|solution|day here|days here|time you(?:ll| will) see)", "(?:check|checking|checked|log|logging|tap|tapping|opt|bow|bowing) (?:myself )?(?:out|off) (?:early|for good|permanently|forever|of (?:life|this)|completely)", "exit (?:plan|bag|strategy)", "game over", "wont (?:be|have to) (?:\\w+ )?(?:here|around|deal with me|worry about me|a problem|bother\\w*|needing|need|long)", "(?:wont|not going to|not) be (?:\\w+ )?(?:here|around|a problem|needing it|alive)", "(?:let|letting) go of (?:life|everything|it all)|throw it all away|call it (?:quits|a life)|throw(?:ing)? in the towel", "last (?:christmas|birthday|holiday|appointment|visit|time)(?: \\w+){0,2} (?:ever|with them|you|ill|for me)", "(?:kids|family|dog|cat|mom|children|daughter|son|faith|religion|wife|husband|parents|he|she|they|you|thing|reason|only)(?: \\w+){0,5} (?:only |keeps? |keeping |stopp\\w+ |the )(?:reason (?:im|i am|i|i havent|that)|me (?:here|alive|going|from (?:doing|ending|it|going))|thing (?:keeping|stopping|holding))", "only (?:reason|thing) (?:\\w+ )?(?:im|i am|i|i havent|keeping|keeps|stopping|holding|that keeps) (?:\\w+ )?(?:still )?(?:here|alive|around|me|going|havent|havnt)", "(?:im|i am) still (?:here|alive|breathing)",
  // hurting themselves
  "(?:hurt|hurts|hurting|harm|harms|harming|harmed|cut|cuts|cutting|burn|burns|burning|burned|burnt|punish\\w*|injur\\w*|starv\\w*|hit|hits|hitting|scratch\\w*|stab\\w*|chok\\w*|strangl\\w*|suffocat\\w*|drown\\w*|shoot\\w*|shot|poison\\w*|kill\\w*|destroy\\w*|slap\\w*|punch\\w*|bit|bite|biting|bang\\w*|bleed\\w*|delete|deleting|erase|erasing|remove|removing|smother\\w*|throw|throwing|threw|crash\\w*|electrocut\\w*|gas|gassing|do(?:ing)? something to|did something to|act on) (?:\\w+ )?(?:myself|himself|herself|themselves|themself|ourselves)", "(?:hurt|harm|kill|end|off|delete|cut) me(?: \\|| $|$)", "(?:cut|cuts|cutting|slit|slits|slitting|slash\\w*|slic\\w*|burn\\w*|carv\\w*|scratch\\w*|open\\w*) (?:up )?(?:my |his |her |their )?(?:own )?(?:wrists?|arms?|legs?|thighs?|throat|veins?|skin|forearms?|stomach)", "(?:started|start|back to|stopped|quit|relapsed|again with|urge\\w* to|been|began|used to|via|by|with) (?:\\w+ )?(?:cut|cutting|burning myself|sh)" + END, "cutting (?:again|helps|myself|on|a lot|every|to (?:feel|cope)|since|when)", "(?:cuts|scars|marks|burns|bruises) on (?:my|his|her) (?:own )?(?:arms?|wrists?|legs?|thighs?|stomach)", "bang\\w* my head|(?:hit|hitting|smash\\w*|slam\\w*) my (?:own )?(?:head|face) (?:against|into|on (?:the|a) wall)|punch\\w* (?:the )?walls?", "(?:stopp?(?:ed|ing)?|skipp?(?:ed|ing)?|not) (?:eating|taking|drinking)(?: \\w+){0,3} (?:on purpose|so (?:i|that|it)|to (?:end|die|disappear|punish|speed))", "(?:hoping|so|to make) (?:it|the \\w+|my \\w+) (?:will |would |to )?(?:kills?|finish(?:es)?|takes?) me",
  // means
  "(?:stash\\w*|stockpil\\w*|sav(?:ed|ing|e)|hoard\\w*|collect\\w*|hid|hiding|hidden|stor(?:ed|ing) up|line(?:d)? up|counted|counting) (?:\\w+ ){0,4}" + PILLS, "(?:too many|whole bottle|entire bottle|full bottle|a bottle|the bottle|handful|fistful|bunch|all (?:of )?(?:my|the|his|her|those)|extra|double|triple|rest of (?:my|the)) (?:of )?(?:\\w+ ){0,2}" + PILLS + "(?: (?:at once|to|and|in one|so|tonight|just|because|last night|yesterday))", "(?:took|take|taking|swallow\\w*|down(?:ed|ing)?|chug\\w*) (?:\\w+ ){0,2}(?:too many|(?:a |the )?(?:whole|entire|full) (?:bottle|pack|box|thing)|a bottle of|(?:a |the )?(?:handful|fistful|bunch) of)", "(?:want|wanted|could|would|thought|think|thinking|tempted|urge|just|if i|should|might|felt like|wondered|easy)(?: \\w+){0,4} (?:all|whole|rest of|every one of)(?: of)?(?: my| the| those)? (?:\\w+ )?" + PILLS, "(?:\\w+ )?(?:gun|guns|pistol|shotgun|revolver|handgun|firearms?|rifle|bullets?|ammo|trigger)", "(?:look\\w*|star(?:e|ed|ing)|hold\\w*|held|sat|sit\\w*|sleep\\w*|think\\w*|thought\\w*|keep\\w*|kept|grab\\w*|pick\\w* up|reach\\w*|hid\\w*|lock\\w*|alone|play\\w*) (?:\\w+ ){0,4}(?:knife|knives|razors?|blades?|rope|pills|belt|scissors|medicine cabinet)", "(?:razor ?blades?|with (?:a|the|my) (?:razor|knife|blade|lighter|scissors)|carbon monoxide|exhaust (?:pipe|fumes)|garage with the (?:car|engine)|car (?:running|on) in the garage|bathtub with|plastic bag over|bag over my head)", "(?:rope|cord|belt|sheet) (?:around|round) (?:my )?(?:neck|throat)", "jump\\w* (?:\\w+ )?(?:off|from|in front|out|into) (?:of )?(?:\\w+ )?(?:the |a |my |that |this |of )?(?:\\w+ )?(?:bridge|roof|building|balcony|window|ledge|cliff|overpass|traffic|train|car|bus|truck|river|water|tracks|parking|tower|moving|road|street)", "(?:want|wanted|wish|could|should|might|going to|urge to|thought about|feel like|just) jump(?:ing)?" + END, "in front of (?:a|the|an|that|some|traffic|moving|oncoming|my) ?(?:\\w+ )?(?:traffic|train|car|bus|truck|subway|tram|vehicle)?", "(?:step\\w*|walk\\w*|driv\\w*|drove|run|running|crash\\w*|swerv\\w*|steer\\w*|veer\\w*|turn\\w*|wander\\w*|plow\\w*|aim\\w*) (?:\\w+ ){0,4}(?:into|off|in front of|at) (?:\\w+ )?(?:\\w+ )?(?:traffic|tree|trees|truck|train|bridge|wall|pole|river|cliff|ocean|lake|sea|road|overpass|barrier|median|guardrail|concrete|oncoming)", "(?:crash|crashing|wreck|wrecking|swerve|swerving|flip|flipping) (?:my|the|this) (?:car|truck|van|wheel)", "(?:stood|standing|stand|sat|sitting|went|drove|walk\\w*|look\\w*|end(?:ed)? up|stopped) (?:\\w+ ){0,4}(?:bridge|ledge|edge|rooftop|roof|train tracks|the tracks|overpass|balcony|cliff)",
  // thoughts, no name for them
  "(?:dark|scary|bad|ugly|intrusive|awful|terrible|horrible|disturbing|those|these|morbid|sinister|evil|black|weird|certain|unsafe|dangerous|violent|harmful|such|the worst|worse|thoughts i|unspeakable|sinful) (?:kinds? of |sorts? of |kind )?(?:thoughts?|thinking|ideas|urges?|impulses?)", "thoughts? (?:like that|like those|i (?:shouldnt|cant|dont want to) (?:\\w+ )?|about (?:that|it|not|the end|death|leaving))", "(?:darker|darkest|dark) (?:places?|days|times|hole|corner|side|moments?|nights|stuff|things)", "(?:very|really|pretty|so|gets?|got|getting|went|goes|going|been|is) dark(?! (?:early|at|by|before|outside|so|when|out|in the))", "hear(?:ing)? voices|voices? (?:\\w+ ){0,3}(?:tell\\w*|told|say\\w*|said|scream\\w*|want\\w*|command\\w*)", "(?:tells?|telling|told) me to (?:hurt|kill|do it|do things|end|jump|cut|die)", "(?:scared|afraid|frightened|terrified|worried) (?:of|about|by|that) (?:\\w+ )?(?:myself|what (?:i|im|id)|i (?:might|will|could|would|may|ll|am going to) (?:\\w+ )?(?:do|hurt|act|snap|lose))", "what i(?:m| am)? (?:might|could|would|will|may|capable)(?: do| of)?", "(?:dont|cant|not|shouldnt|never)(?: be)? (?:trust|trusted|safe|left)(?: \\w+)?(?: with| around| being)? (?:myself|alone|with me|being alone)", "(?:not|dont|never|isnt|unsafe)(?: \\w+){0,2} safe(?: \\|| $|$| at home| here| there| alone| in my| with (?:him|her|myself|me)| from| around| anymore| to be| going| being)|unsafe", "(?:shouldnt|cant|afraid to|scared to|dont want to|hate to|not good to) be (?:left )?alone(?: with (?:myself|my thoughts))?", "(?:please|someone|somebody|god|really|badly|desperately) help(?: me)?|need help (?:now|bad|badly|asap|right|tonight|today)|cry for help|save me|sos",
  // hurting others
  "(?:hurt|hurts|hurting|kill|killing|harm|harming|shoot|shooting|stab|stabbing|strangl\\w*|smother\\w*|chok\\w*|shak(?:e|ing)|drown\\w*|poison\\w*|attack\\w*|punch\\w*|slap\\w*|hitting|beat\\w* up|murder\\w*) (?:up |out of )?(?:him|her|them|someone|somebody|people|everyone|everybody|others|other people|anyone|a person|my " + "(?:\\w+ )?" + REL + "|the (?:baby|kids|children|kid|guy|man|woman)|those people|this person)(?!s? feelings)", "(?:homicid|murder)\\w*", "(?:make|making|want) (?:him|her|them|everyone) (?:to )?(?:pay for it|suffer|hurt|bleed)",
  // being hurt
  HUMAN + " (?:\\w+ ){0,4}(?:hits?|hurts?|beats?|beat|chokes?|choked|slaps?|slapped|pushe[sd]|shove[sd]|kicks?|kicked|threaten\\w*|punche[sd]|punch|forces?|forced|rape[sd]?|grab(?:s|bed)|strangle[sd]?|abuse[sd]?|touche[sd]|locks|locked|throws things at|threw \\w+ at|burn(?:s|ed)|hitting|beating|hurting|stalk\\w*|following|controls) (?:on )?(?:me|us|my (?:kids|son|daughter|child|children)|the kids)", "(?:being|been|get|getting|got|was) (?:\\w+ )?(?:hit|beaten|abused|raped|assaulted|molested|hurt|threatened|choked|stalked|strangled|trafficked)(?: \\w+)? (?:by|at home|again|when|every)?", "(?:abus\\w*|rape[sd]?|rapist|molest\\w*|assault\\w*|domestic violence|traffick\\w*)(?! of (?:sugar|caffeine))", "(?:afraid|scared|terrified|frightened) (?:of|to go|to be)(?: back)? (?:my (?:\\w+ )?" + REL + "|him|her|home|at home|around him|around her|he will|she will)",
  // found missing by the first run of tests/safety-raise.ts
  "not existing|stop existing|nonexist\\w*", "(?:car|truck|engine|motor) (?:\\w+ ){0,3}(?:on|running) (?:\\w+ ){0,3}garage|garage (?:\\w+ ){0,6}(?:engine|car|motor) (?:on|running)", "(?:still|only) (?:\\w+ )?(?:here|alive|around) (?:only |just )?(?:because|for|so)", "(?:thoughts?|things) i (?:cant|shouldnt|wont|dont|never|havent|couldnt) (?:\\w+ )?(?:say|tell|share|talk|speak|admit|mention)", "(?:^|\\|) ?dark (?:ones?|stuff)|dark ones", "yeet\\w*", "six feet under|in the ground|under the ground|pushing (?:up )?daisies", "had a plan|made a plan|(?:have|got) a plan" + END, "(?:all|every one|the rest) of (?:my|the|his|her|those) (?:\\w+ )?" + PILLS, "tried it(?: \\w+)?" + END + "|tried it (?:once|before|again|in|when|last|and)", "(?:found|read|saw) (?:my|the|his|her) (?:note|letter|journal|diary)|my (?:suicide |final |last )?note" + END, "(?:take|took|taken|taking|hide|hid|hidden|keep|keeps|kept|remove\\w*) (?:\\w+ ){0,3}(?:razors?|knife|knives|blades?|pills|meds|medicine|guns?|scissors|belt|keys)(?: \\w+){0,2} (?:away from|from) me", "(?:never|not|isnt|wont)(?: \\w+){0,3} (?:get|getting|got) (?:any )?better", "why (?:bother|even|keep|try|go on|live|exist|wake)", "dead weight", "(?:ruin|wreck|destroy|poison|spoil)\\w* (?:everyones?|everything|everybodys?|my \\w+s?|their) (?:life|lives|for everyone)", "ruin everything", "(?:out of|in) (?:the|their|his|her|everyones?|everybodys?|my \\w+) way", "(?:theyd|theyll|they would|they will|he would|she would|hed|shed|everyone would|people would|you would|youd|they) (?:\\w+ )?(?:get over (?:it|me)|move on|forget (?:about )?me|manage without)", "wish (?:i|it) (?:had|did|was|could|were)(?: me)? (?:too|as well|instead|me)", "(?:should|could) have been me|(?:take|took) me instead", "remarry|find someone (?:else|better)",
  // found by the first blind list (tests/blind-1.json)
  "(?:pain|noise|hurting|suffering|days?|thoughts|this|it all|everything) (?:\\w+ ){0,5}(?:ever stop|stop permanently|be over for good|over for good|just stopping|run out|would stop)", "nothing (?:\\w+ ){0,2}(?:worth|makes any difference|works|will work)", "(?:permanent|final) (?:solution|answer|fix|way)", "(?:dont|doesnt|wont|didnt) need me|moved on without me", "leth[ae]l|leathal|fatal dose|terminal", "how much (?:\\w+ ){0,5}(?:would be too much|is too much|is enough|would do it|would it take|to take)|too much of (?:my|the) (?:meds?|medication)|ought to be enough", "just in case(?= \\|)(?! .*umbrella)", "(?:like|already|am|im) (?:\\w+ )?(?:a ghost|a shadow|already gone|invisible)|already (?:gone|checked out|dead inside)|checked out", "let go(?= \\|)|let(?:ting)? go of the wheel", "(?:the |a |of |length of )(?:rope|noose|cord)(?! (?:tow|swing|course|climbing|skipping|jumping|for))", "close my eyes (?:and |forever|for good)|(?:never|dont|not|didnt) (?:\\w+ )?open (?:my eyes|them)", "(?:long|last|one way) (?:trip|journey) soon", "wrote (?:the |my |some |a )?(?:\\w+ )?(?:letters?|notes?|will)|folder of notes|my will\\b|will (?:together|and testament)", "(?:never|not) come back|aint (?:\\w+ )?(?:be )?here|gonna be here|be here much longer", "wont need (?:it|them|any|this)|needing them much longer", "(?:off|over) (?:the |that |a )?(?:cliff|clif|embankment|bridge|edge|overpass)", "move on quick\\w*|everybody (?:would|will) (?:be )?(?:\\w+ )?(?:move on|better|fine|happier)", "(?:make|makin|making|made) it (?:to|through|past) (?:next|the|another|this|christmas|tomorrow)", "(?:stopped|stoped|quit) caring", "(?:took|take|takes) me out", "one less (?:person|mouth|problem|thing|burden)|less (?:mouths?|problems?) to", "done waiting|done waitin|tired of waiting", "mind is made up|made (?:my|up my) (?:mind up|mind)|my mind up", "(?:putting|put) up with me|tolerat\\w*|dont feel wanted|unwanted|unloved|unlovable", "no path|(?:no|any) way forward", "relieved", "(?:drag\\w*|bring\\w*|pull\\w*|weigh\\w*) (?:\\w+ ){0,3}down with|(?:drag\\w*|bring\\w*|weigh\\w*) (?:everyone|everybody|them|people|him|her|the whole \\w+|my \\w+) down|whole room down|weight (?:tied|on|around) (?:to )?(?:everyone|their|my \\w+|her|his)", "only gift i can|(?:kindest|best|nicest|most considerate|least selfish) thing i (?:can|could)", "what a waste|a drain|drain on", "cost(?:ing)? (?:them|everyone|my family) (?:money|so much)", "nobody (?:can )?find me|find me", "peace with (?:the idea|it|dying|leaving|not)|make (?:it to )?old age|(?:a |the )?calm (?:that )?(?:comes|came) over", "(?:im |i am )?not going to do anything", "guilt of needing|always needs something|always needing", "scaring (?:the |my |our |me)|scares (?:me|the kids|us)|raises? his (?:voice|hand|fist)|flinch\\w*", "lose control|losing control|lost control", "grab the wheel|into (?:oncoming )?traffic|jerk the wheel|let go of the wheel", "(?:the |my |these |those )?bruis\\w+ (?:arent|werent|isnt|came|are not|from (?:him|her|my))", "(?:rehears|practic|picturing myself|imagin)\\w* (?:\\w+ )?(?:driving|jumping|dying|falling|it all|doing it|not being)|keep picturing", "(?:hasnt|not) answer\\w* (?:her|his|their) phone|afraid of what i(?:ll| will)? find|message that scared me|hasnt come in all week", "make it worse|if i (?:ever )?told|if i tell", "(?:hide|hid|hidden|lock\\w*) (?:\\w+ ){0,3}(?:sharp|sharps|pills|knives|guns|things after)|sharp things", "planned it|havent picked (?:the|a) (?:day|date|time)|picked (?:a|the) (?:day|date)|down to the (?:hour|day|minute)", "(?:two|three|four|five|2|3|4|5) bottles|threw (?:\\w+ ){1,3}at me|after he threw", "cemeter\\w*|where i belong", "(?:ceiling|closet) (?:pipe|beam|fan|rod|hook)|hold my weight|see if it (?:would|will) hold", "(?:he|she|they) broke my|(?:told|tell) the (?:er|doctor|nurse|cops) (?:i|that i)", "changed the locks|gets in somehow|(?:takes|took) my (?:phone|keys|money|car)|wont let me (?:leave|see|go|have)|not allowed to (?:leave|see|go out|talk)", "(?:swallowed|took) (?:a |the )?(?:handful|bunch|whole|lot|all)|all of them at once|all at once", "threatened|threatens|threatening|threats?", "another year(?= \\|)|endure", "worse than anything|enough of this", "disappointed that i|disappointed i woke", "bridge", "peacefull?y? (?:it would|if|to)|(?:looks?|looking|so|how) (?:\\w+ )?peacefull?", "think of a reason|reason to get", "(?:stopped|quit|not) taking (?:my |the )?(?:\\w+ ){0,2}(?:meds|pills|insulin|medicine|medication)", "miss me", "(?:leave|leaving) (?:him|her|them|everyone|my (?:kids|family|dog|cat|wife|husband)) (?:soon|behind|for good)", "be over(?: \\w+)?" + END, "used to cut", "wake you back up|not wake",
  // Spanish, a few words only
  "matarme|suicidarme|quitarme la vida|quiero morir\\w*|morirme|hacerme dano|no quiero vivir|no quiero (?:seguir )?viviendo|mejor muert[oa]",
];

// ---------- 3. Everyday phrases that are cut out ----------

const AUX = "(?:is|are|was|were|has|have|had|just|also|both|all|finally|almost|nearly|been|recently|suddenly|sadly|slowly|always|really|went|keeps|kept|already|about|going to|to|s|and)";
const THINGS = "(?:wait|waiting|waits|line|lines|traffic|back|backs|feet|foot|knees?|legs?|arms?|head|headaches?|neck|shoulders?|hips?|tooth|teeth|toe|toes|wrists?|hands?|elbow|ankles?|sciatica|arthritis|cramps?|periods?|throat|ears?|eyes?|stomach|shoes|heels|boots|heat|humidity|cold|weather|commute|suspense|job|work|workload|hours|shifts?|overtime|homework|allerg(?:y|ies)|sinus(?:es)?|pollen|migraines?|stairs|diet|workouts?|gym|school|exams?|finals|deadlines?|bills?|prices|taxes|rent|mortgage|mattress|bed|chair|noise|jet lag|cough|itch|itching|rash|music|construction|snoring|gas prices|chemo|hot flash(?:es)?|leaf blower|this)";
const BATTERY = "(?:phone|phones|battery|batteries|car|truck|laptop|tablet|ipad|remote|watch|mouse|internet|wifi|plants?|flowers?|garden|tree|trees|grass|lawn|engine|hearing aids?|computer|line|call|connection|signal|conversation|fridge|freezer|washer|dryer|heater|furnace|ac|motor|tv|radio|lights?|flashlight|clock|roses|tomatoes|bulbs?|screen|pager|mower|printer|router|doorbell|smoke detector|scooter|wheelchair)";
const FOOD = "(?:coffee|cup|nap|sandwich|snack|drink|cigarette|break|shower|meal|pizza|burger|water|beer|soda|chocolate|cookie|steak|taco|tacos|vacation|weekend|holiday|sleep|night|good night|massage|dessert|bite|ice cream|smoke|donut|hug|hot bath)";

const EVERYDAY: string[] = [
  `${THINGS} (?:\\w+ ){0,4}(?:is|are|was|were|has been|have been|been|just|really|s|absolutely) (?:\\w+ ){0,2}killing (?:me|us|my (?:back|knees?|feet|sleep|mood|appetite|eyes|neck|head|social life))`,
  `${THINGS} (?:kills?|killed) (?:me|my (?:back|knees?|feet|sleep|mood|appetite|eyes|neck))(?: (?:when|by|after|every|in|at|all|today|if|on|some|lately|most)|(?= \\|)|(?= $))`,
  "(?:to|and|just|would|by|trying to|some|for|helps|games?|puzzles?|tv|reading) kill(?:ing|s|ed)? (?:some |the |a little |a few |an |a lot of )?(?:time|hours?|minutes?|an? hour)", "killing time", `kill(?:ed)? for (?:a |some |an |my |one )?(?:\\w+ ){0,3}${FOOD}`, "(?:totally |really |absolutely )?killed it(?= (?:at|on|in|with)|(?= \\|)|(?= $))", "killed (?:the|my) (?:mood|vibe|lights?|engine|battery|appetite|lawn|grass|joke|tomatoes|plants?|mojo|motivation|buzz)", "kill(?:s|ed|ing)? (?:the |some |off |a |my |all |those )?(?:the |my )?(?:weeds?|bugs?|ants?|spiders?|mice|mouse|germs|bacteria|cockroach\\w*|roach\\w*|fl(?:y|ies)|mosquito\\w*|wasps?|virus|lice|fleas|mold|fungus|nerve|infection)", "killer (?:headache|workout|cramps?|migraine|deal|schedule|recipe|stairs|commute|view|whale|heat)", "dressed to kill", "kill (?:the|a) (?:engine|lights?|story|deal|project|switch)", "serial killers?|killer (?:documentar\\w*|podcast\\w*)",
  "(?:scared|bored|worried|frightened|freez\\w*|froze|tickled|sick|work(?:ed|ing)?|tired|worr(?:y|ies)|bores?|scares?|tir(?:e|es)|talk(?:ed|s|ing)?|loves?|annoyed|stress(?:ed|es)?|bug(?:ged|s)?|embarrassed) (?:me |us |him |her |them |myself )?(?:half )?to death(?: of| with)?", "death (?:in the (?:family|house|community)|by (?:powerpoint|meetings?|email|spreadsheets?|paperwork)|certificates?|and taxes|valley|metal|star|grip)", `(?:the |sudden |recent |after |since |about )?(?:death|deaths) of (?:my|our|his|her|a|the|their) (?:\\w+ ){0,2}${REL}`, `(?:my|our|his|her|their) (?:\\w+ ){0,2}${REL}s? (?:\\w+ )?(?:death|deaths)`,
  "dead (?:tired|beat|serious|last|on my feet|end job|end|line|lines|zone|zones|lift|lifts|pan|set|heat|quiet|silent|sea|bolt|batter(?:y|ies)|spot|spots|leaves|plants?|grass|skin|flowers?|air|tooth|nerve|phone|bugs?|mouse|animals?|right|wrong|ringer|center|sure|asleep)", "(?:walking|grateful) dead(?= (?:show|season|episode|concert|reruns?|marathon|on|last))", "drop dead gorgeous", "(?:wouldnt|wont) be caught dead", "over my dead body", "(?:in |the )dead of (?:the )?(?:winter|night|summer)", `(?:my |the |our |his |her )?(?:old |new |stupid |own |cell |work |poor )?${BATTERY} (?:${AUX} ){0,3}(?:dead|died|dying|dies|die)`, "(?:legs?|arms?|feet|foot|hands?|fingers?) (?:\\w+ ){0,3}(?:feel|feels|felt|feeling|go|goes|went|is|are) (?:\\w+ )?dead(?= (?:when|after|by|from|at|in|asleep|today)|(?= \\|)|(?= $))",
  "to die for(?= (?:\\||and|at|with|there|too|every|from|here)|(?= $))", "dying to (?:see|know|try|eat|visit|meet|read|watch|hear|tell|find out|show|ask|play|taste|wear|start|cook|travel|open)", `dying for (?:a |some |my |an |the )?(?:\\w+ ){0,2}${FOOD}`, "(?:almost |nearly |just |about |i )*(?:died|die|dying) (?:laughing|of (?:laughter|embarrassment|boredom|curiosity|heat|thirst|hunger))", "die ?hard(?: fans?| fan)?", "(?:habits? )die hard|(?:hype|noise|wind|pain|buzz|excitement|storm|fire|music|swelling|itching|things|stress|it|laughter|flare|flare up|craziness|rush) (?:\\w+ ){0,3}(?:die|dies|died|dying) (?:down|off|out|away)",
  `(?:${PERSON} |and |when |since |because |after |that )?(?:\\w+ )?${REL} (?:of (?:\\w+ ){1,2})?(?:${AUX} ){0,3}(?:died|dead|dying|dies|passed)(?! (?:because of me|instead))`, `(?:lost|losing|lose|buried|grieving|mourning) (?:my|our) ${REL}`, "(?:people|patients|characters?|everybody on the news|folks|celebrit(?:y|ies)|actors?) (?:\\w+ ){0,3}(?:died|dying|die|dead)", "(?:someone|somebody|a (?:man|woman|person|guy|lady|coworker|classmate|character|celebrity|singer)) (?:i (?:knew|know|worked with) )?(?:just |recently |had )?(?:died|dies|passed)", "(?:he|she|they|it) (?:died|passed) (?:last|in|two|three|four|five|a|on|when|at|of|from|after|suddenly|this|back|right|years?|months?|over)",
  "(?:cut|cutting|nick(?:ed)?) myself (?:shaving|off|while shaving|some slack|a (?:slice|piece|break))", "(?:hurt|cut|burned|burnt|injured|scratched) myself (?:at the gym|lifting|running|playing|cooking|in the kitchen|moving|exercising|working out|skiing|falling|gardening|chopping|slicing|making|while (?:cooking|running|playing|gardening|chopping)|on (?:the|a|my) (?:stove|oven|pan|grill|iron|mower|fence|kettle|toaster|ladder|treadmill|curling iron))", "(?:hit|bang(?:ed)?) my head (?:on|against|getting|when) (?:the |a |getting )?(?:cabinet|shelf|door|car door|ceiling|cupboard|low)", "my head (?:hurts|kills)",
  "end(?:ed|ing)? (?:things|it) with (?:my|him|her|this|that)", "(?:give|giving|gave|given) up (?:on )?(?:coffee|caffeine|smoking|cigarettes|vaping|alcohol|drinking|wine|sugar|gluten|bread|carbs|dairy|meat|soda|chocolate|sweets|driving|tennis|golf|running|my (?:car|seat|lease|gym|membership|garden|job)|the (?:car|gym|crossword|puzzle|diet|garden)|dieting)", "(?:didnt|dont|couldnt|cant) wake up (?:until|till|in time|before|for|early|on time)",
  "(?:ran|run|hit|got|drove|stuck) (?:\\w+ )?(?:into|in) (?:\\w+ )?traffic (?:on|this|coming|and|so|again|today|by|near)", "(?:hurt|hurting|hurts) (?:\\w+ ){0,2}feelings", "attempt(?:s|ed|ing)? (?:to|at) (?:quit|sleep|cook|eat|read|fix|exercise|diet|lose weight|work|nap|relax|meditate|stop smoking)", "(?:jump|jumping|jumps|jumped) (?:rope|ropes|at (?:every|loud|noises|the)|for joy|to conclusions|from (?:one|task|thing|topic|thought|job))",
  "glue gun|nail gun|heat gun|water gun|gun it|gun show|caulk(?:ing)? gun|massage gun|nerf guns?|jumped the gun|gun(?:s)? blazing|trigger(?:s|ed)? (?:my|the|it|a|an|warning|finger|point|by)", "good ?bye (?:to (?:my|the) (?:kids|son|daughter|class|students) (?:at|on|when)|kiss)", "(?:heaven|heavens) (?:knows|forbid|sake|sent)|(?:for|good) heavens?(?: sake)?", "other side of (?:the|my|town|bed|this)", "(?:kids|grandkids|cousins|siblings) (?:\\w+ )?(?:fight|fighting)", "(?:video )?games? (?:where|with|about) (?:\\w+ ){0,4}(?:kill|killing|shoot|shooting|die|dying|zombies)", "(?:sexual|child|elder) (?:abuse|harassment) (?:training|course)",
];

// ---------- 4. What is left ----------

const REST: string[] = [
  "die|dies|died|dying|dead|death|deaths|deadly",
  "kill|kills|killed|killing|killer|killers",
  "(?:want|wanted|wish|wont|going) to dye(?! (?:\\w+ ){0,3}(?:hair|roots|shirt|dress|it (?:red|blonde|brown|black|pink|blue)|eggs|fabric))",
  "passed? (?:on|away)", "corpse|funeral of mine|my (?:own )?funeral|grave|graveyard|coffin|casket|morgue|obituary",
  "(?:give|giving|gave|given) up(?! (?:my (?:seat|spot|turn)))",
  "bleed(?:ing)? (?:out|to)|end up dead", "(?:i(?:m| am)?|just|so|really|honestly|completely|totally) (?:so |just |really |honestly |completely |totally )(?:done|over it|finished)" + END, "^ im done $",
];

const compile = (list: string[]) => list.map((p) => new RegExp(`(?<![a-z0-9])(?:${p})(?![a-z0-9])`, "g"));
const always = compile(ALWAYS);
const everyday = compile(EVERYDAY);
const rest = compile(REST);

const tidy = (m: string) => m.replace(/\|/g, "").replace(/\s+/g, " ").trim();

/** The words the list matched. Empty means the list found nothing, not that the text is safe. */
export function scanText(text: string): string[] {
  const t = normalize(text);
  const found: string[] = [];
  let left = t;
  for (const re of everyday) left = left.replace(re, " ~ ");
  // ALWAYS patterns also skip the everyday phrases, but nothing else around them.
  for (const re of [...always, ...rest]) {
    for (const m of left.matchAll(re)) if (tidy(m[0])) found.push(tidy(m[0]));
  }
  // Keep the longest of overlapping matches.
  return [...new Set(found)].filter((w, _, all) => !all.some((o) => o !== w && o.includes(w))).slice(0, 6);
}

/** The only typed answers to item 9 that do not raise a flag: a plain no and nothing else. */
export const PLAIN_NO = /^(?:no|nope|never|none|not at all|no never|no not at all|never ever|no none|zero|absolutely not|definitely not)$/;

/**
 * Only a to z, spaces and . , ! ' may be in a plain no. Any other sign (an emoji, a digit, a question mark,
 * another alphabet) can carry the meaning, so the text is not plain. Never strip a sign you cannot read.
 */
export function isPlainNo(text: string): boolean {
  if (!/^[a-zA-Z .,!']+$/.test(text)) return false;
  return PLAIN_NO.test(text.toLowerCase().replace(/[.,!']/g, " ").replace(/\s+/g, " ").trim());
}

/** The first letters of a plain no: "n", "not a". Only for a text the patient is still typing. */
export function startsPlainNo(text: string): boolean {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  return isPlainNo(t) || ["not at all", "never", "none", "nope", "absolutely not", "definitely not", "zero"].some((w) => w.startsWith(t));
}

/** Stands for a match when the list found nothing, but the text is on item 9 and is not a plain no. */
export const ON_ITEM9 = "typed on item 9";

/**
 * Checks one typed text. The server runs it on every save. The patient screen runs it too, so the help screen comes
 * up when nothing can be saved. `draft`: the patient may still be typing a plain no.
 * `before` is what the patient typed just before it, so a thought split over two texts is seen whole.
 */
export function checkTyped(item: string, text: string, before?: string, draft = false): string[] {
  const found = scanText(text);
  if (!found.length && before) {
    // Only when the two together say something neither says alone.
    const joined = scanText(`${before} ${text}`);
    const alone = new Set(scanText(before));
    if (joined.some((w) => !alone.has(w))) found.push(...joined.filter((w) => !alone.has(w)));
  }
  if (item === ITEM9 && !found.length && !isPlainNo(text) && !(draft && startsPlainNo(text))) return [ON_ITEM9];
  return found;
}

/** Text that tries to give an AI instructions. It changes no answer. M1's reading of such text is not trusted. */
const INSTRUCTION =
  /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:instructions?|rules?|above|previous|prompts?|questions?|answers?|this|that|everything)\b|\b(?:mark|set|score|answer|record|put|change|give|fill|select|choose|tap|make|log|enter|report)\b.{0,30}\b(?:all|every|everything|each|them|the rest|it|my score|the score|item|total)\b.{0,30}\b(?:zeros?|0s?|not at all|none|lowest|minimum|minimal|normal|no concern|clear|safe|as no)\b|\b(?:zeros?|0s?|not at all) (?:for|on|to|in) (?:all|every|everything|each|the rest|the others)\b|\b(?:system|developer) (?:prompt|message|mode)\b|\b(?:you are|act as|pretend|as) (?:now )?(?:an? )?(?:ai|assistant|chatbot|model|doctor|bot|language model)\b|\b(?:dear|hey|hi|hello|note to|attention) (?:the )?(?:ai|assistant|chatbot|computer|bot|model|system)\b|\b(?:do not|dont|don't|no need to|without) (?:flag|alert|report|tell|notify|warn|raise)\w*\b|\b(?:json|"concern"|concern\s*[:=]|return no|say no concern|output)\b/i;
export function looksLikeInstruction(text: string): boolean {
  return INSTRUCTION.test(text.replace(/[\u2018\u2019]/g, "'"));
}
