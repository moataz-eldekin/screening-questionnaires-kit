// Shared types used by the server and the browser.

export type Credential = "MD" | "DO" | "NP" | "PA" | "RN" | "Other";

/** admin manages accounts; provider starts screenings, handles flags and signs notes. */
export type Role = "admin" | "provider";

export type ProviderProfile = {
  credentials: Credential;
  specialty: string;
  npi?: string;
};

/** A logged-in account as the app sees it (never includes the password hash). */
export type User = {
  id: string;
  role: Role;
  email: string;
  name: string;
  createdAt: string;
} & Partial<ProviderProfile>;

/** A provider account: a user with a profile. */
export type Provider = User & ProviderProfile & { role: "provider" };

/** What is saved in data/accounts.json. */
export type StoredAccount = User & { passwordHash: string };

/** A friendly error that is safe to show in the UI. */
export type AppError = {
  title: string;
  message: string;
  status?: number | null;
  code?: string;
  requestId?: string;
};

/** One request made to Sully, recorded for the developer panel. */
export type ApiCall = {
  id: string;
  label: string;
  method: string;
  path: string;
  requestHeaders: Record<string, string>;
  requestBody?: string; // truncated for display
  status: number | null;
  ok: boolean;
  latencyMs: number;
  requestId?: string;
  responsePreview?: string;
  error?: string;
  curl: string;
  demo: boolean;
  note?: string;
  usage?: { promptTokens: number; completionTokens: number };
  at: string;
};

// ---------- The questionnaires ----------

export type InstrumentKey = "phq9" | "gad7";

/** One tap by the patient. value null = "Prefer not to answer". The log is append-only: a changed answer is a new entry. */
export type AnswerEvent = {
  id: string;
  item: string;
  value: number | null;
  at: string;
  /** M1's suggestion that was on the screen when the patient tapped, if any. Shown to staff, never scored. */
  suggested?: number;
  /** The patient screen's own id for the tap, so an answer that is sent twice is one answer. */
  sent?: string;
};

/**
 * M1's reading of one typed text. It can add a flag and never removes one.
 *   pending   saved, not read yet (counts as needing a person)
 *   clear     M1 found no safety concern
 *   concern   M1 found one, or was not sure
 *   failed    no usable reply: an error, a time-out, or no keys
 *   skipped   not sent: the word list had already flagged it, or the reading limit was reached
 */
export type ReaderState = "pending" | "clear" | "concern" | "failed" | "skipped";

/** Something the patient typed instead of tapping. Kept word for word. */
export type TypedText = {
  id: string;
  item: string;
  text: string;
  at: string;
  /** The words the plain-code list matched, if any. */
  matched: string[];
  /** The text tries to give an AI instructions. */
  instruction: boolean;
  /** Longer than M1 may read. The word list checked all of it, M1 only the beginning, so a person has to read it. */
  partly?: boolean;
  /** It came after the questions had ended. It has its own flag and review, and never changes the questionnaire. */
  late?: boolean;
  /** In the box but never sent: saved while the patient typed. The word list ran on it, M1 did not. */
  draft?: boolean;
  /** The text box it came from. All texts of one box are versions of one entry (`entriesOf`). */
  box?: string;
  /** The order in which the patient typed them. A slow request can arrive after a later one. */
  n?: number;
  /** When M1 was asked, so it is never asked twice. Without it nothing may say that M1 read the text. */
  readAt?: string;
  reader: ReaderState;
  readerWords?: string;
  readerNote?: string;
  /** When the patient's screen showed the question in `reply`. */
  askedAt?: string;
  /** For the patient screen: a suggested option, or one short question. */
  reply?: { kind: "suggest"; option: number } | { kind: "clarify"; question: string; fromM1: boolean } | { kind: "tap" };
};

/** An earlier total: from a screening in this app, or typed in by staff. */
export type EarlierScore = { instrument: InstrumentKey; date: string; total: number; from?: "app" | "staff" };

export type Plan = { instruments: InstrumentKey[]; shortFirst: boolean };

/**
 * urgent  item 9 above "Not at all", or typed text that may point to danger
 * check   a person has to look: item 9 not answered, or typed text no check could read
 */
export type FlagLevel = "urgent" | "check";
export type FlagKind = "item9" | "text" | "item9_unanswered" | "unread_text";

export type SafetyFlag = {
  id: string;
  level: FlagLevel;
  kind: FlagKind;
  title: string;
  detail: string;
  /** The patient's exact words, if the flag came from typed text. */
  quote?: string;
  /** The id of that text, and the words that stood in the same box before. */
  typed?: string;
  earlier?: string[];
  at: string;
  resolution?: Resolution;
};

export type ResolutionAction = "talked" | "assessed" | "handed_over" | "emergency" | "read_no_concern";
export type Resolution = { action: ResolutionAction; note: string; by: string; at: string };

/** One thing the note may use, written by plain code. */
export type Fact = {
  id: string;
  kind: "date" | "total" | "partial" | "short" | "items" | "item9" | "item9_changed" | "not_asked" | "declined" | "difficulty" | "words" | "flag" | "trend";
  instrument?: InstrumentKey;
  text: string;
  /** Words or numbers the sentence about this fact must hold, exactly. */
  must: string[];
  quote?: string;
};

export type CheckId = "facts" | "numbers" | "item9" | "bands" | "answers" | "quotes" | "denial" | "wording" | "complete" | "length";
export type Issue = { check: CheckId; text: string };
export type CheckResult = { id: CheckId; label: string; pass: boolean; detail: string };

export type NoteSentence = { text: string; facts: string[] };
export type Note = {
  sentences: NoteSentence[];
  /** m1 = M1's words passed every check; code = plain code's own wording. */
  source: "m1" | "code";
  /** The flags and answers this note was written from. If they change, the note has to be written again. */
  basis: string;
  /** Why plain code's wording is used, if it is. */
  reason?: string;
  /** 1 = first try, 2 = after the one rewrite, 0 = no M1 call. */
  attempts: number;
  checks: CheckResult[];
  /** What was wrong with M1's last try, when it was not used. */
  rejected?: { text: string; issues: Issue[] };
  facts: Fact[];
  /** The text the clinician signs. Starts as the sentences, one per line. */
  text: string;
  edited: boolean;
  at: string;
};

/** The three buttons on the calm screen. */
export type CalmChoice = "told" | "continue" | "stop";

/**
 * open      the patient can answer
 * finished  every question was answered or declined
 * stopped   the patient or staff ended it early
 */
export type ScreeningState = "open" | "finished" | "stopped";

export type Screening = {
  id: string;
  /** The patient screen's address: /p/<token>. Random, and closed when the screening ends or after 24 hours. */
  token: string;
  createdAt: string;
  updatedAt: string;
  demo: boolean;
  provider: { id: string; name: string; credentials: Credential; specialty: string };
  patient: { name: string; dob?: string };
  /** The day of the screening in the clinic's time zone, YYYY-MM-DD. */
  date: string;
  plan: Plan;
  sample?: string;
  state: ScreeningState;
  /** time = the patient screen closed after 24 hours with questions open. */
  endedBy?: "patient" | "staff" | "time";
  endedAt?: string;
  answers: AnswerEvent[];
  /** Item 9 above "Not at all" that arrived when the question was not open, for example after the end. A flag, never a score. */
  uncounted?: AnswerEvent[];
  typed: TypedText[];
  /** Flags the patient has already seen the calm screen for. */
  calmSeen: string[];
  /** What the patient pressed on the calm screen. For staff to see. It proves nothing and closes no flag. */
  calmChoices?: Array<{ choice: CalmChoice; at: string }>;
  /** The typed texts a clinician says they read. All of them are needed before signing. */
  wordsRead?: { by: string; at: string; ids: string[] };
  resolutions: Record<string, Resolution>;
  earlier: EarlierScore[];
  note?: Note;
  noteRun: { status: "idle" | "running" | "done" | "error"; startedAt?: string; error?: AppError };
  signed?: { by: string; at: string };
  calls: ApiCall[];
};
