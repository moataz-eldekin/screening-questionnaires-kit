/**
 * Everything the patient types leaves through here, one text at a time and in order. Browser code.
 * An entry leaves the outbox only when the server has saved it. The first failure stops the line, so a tap that
 * waits for the text never overtakes it. A failed line is tried again by itself.
 * The answers to item 9 have a line of their own: they never wait behind words that cannot be saved.
 */
export type Entry = { box: string; item: string; text: string; draft: boolean; n: number };
/** A tap on item 9. `tap` is its id, so the server can tell a second try from a second answer. */
export type Answer = { tap: string; item: string; value: number | null };
type Sent = Entry | Answer;
const isWords = (e: Sent): e is Entry => "text" in e;

const SAVE_TIMEOUT_MS = 10_000;
const RETRY_MS = [2_000, 4_000, 8_000, 15_000];
/** Browsers refuse more than this, for all requests together, while a page closes. */
const KEEPALIVE_BYTES = 60_000;

type Events<Reply, E> = {
  saved: (entry: E, reply: Reply) => void;
  /** The server will never take it, for example because the questions are closed. It has left the line. */
  refused?: (entry: E, reply?: Reply) => void;
  /** The screening was deleted. */
  gone?: () => void;
  /** After every try. False: something is still not saved. */
  tried: (ok: boolean) => void;
};

export class Outbox<Reply, E extends Sent = Entry> {
  private line: E[] = [];
  private sending: E | undefined;
  private running: Promise<boolean> | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private lastN = 0;

  constructor(
    private url: string,
    private on: Events<Reply, E>,
  ) {}

  /** The order of typing. The server uses it, because requests can arrive in another order. */
  next(): number {
    this.lastN = Math.max(this.lastN + 1, Date.now());
    return this.lastN;
  }

  add(entry: E): void {
    if (isWords(entry)) {
      const at = this.line.findLastIndex((e) => isWords(e) && e.box === entry.box);
      const last = this.line[at];
      // Longer words take the place of a waiting draft that they hold in full. Any other version stays in the line.
      if (last && isWords(last) && last !== this.sending && last.draft && entry.text.includes(last.text)) this.line[at] = entry;
      else this.line.push(entry);
      return;
    }
    // The same answer again while it is still waiting is not a second one. A changed answer is.
    const last = this.line[this.line.length - 1];
    if (!last || isWords(last) || last.value !== entry.value) this.line.push(entry);
  }
  /** What is not saved yet, oldest first. */
  get waiting(): readonly E[] {
    return this.line;
  }

  /** Saves everything in the line. False when a text could not be saved: it stays in the line. */
  async flush(): Promise<boolean> {
    clearTimeout(this.retry);
    let ok = true;
    do {
      this.running ??= this.run().finally(() => {
        this.running = null;
      });
      ok = await this.running;
    } while (ok && this.line.length);
    clearTimeout(this.retry);
    if (ok) this.failures = 0;
    else this.retry = setTimeout(() => void this.flush(), RETRY_MS[Math.min(this.failures++, RETRY_MS.length - 1)]);
    this.on.tried(ok);
    return ok;
  }

  private async run(): Promise<boolean> {
    while (this.line.length) {
      const entry = (this.sending = this.line[0]);
      let res: Response | undefined;
      let reply: Reply | undefined;
      let refusal: Reply | undefined;
      try {
        res = await this.post(entry, { signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) });
        if (res.ok) reply = (await res.json()) as Reply;
        else if (res.status === 409) refusal = (await res.json()) as Reply;
      } catch {
        // no answer, or half of one
      }
      this.sending = undefined;
      // 404: the screening was deleted, so there is no place for its words any more.
      if (res?.status === 404) {
        this.line = [];
        this.on.gone?.();
        return true;
      }
      // 409: nothing readable in it, or a tap on a question that is closed. Any other failure keeps it here.
      if (!reply && res?.status !== 409) return false;
      this.line.shift();
      if (reply) this.on.saved(entry, reply);
      else this.on.refused?.(entry, refusal);
    }
    return true;
  }

  /** The page is closing or hidden: everything goes out at once. The server knows a text it already has. Returns the room that is left. */
  leave(room = KEEPALIVE_BYTES): number {
    // The latest words first, in case there is too much for a closing page.
    for (const e of [...this.line].reverse()) {
      let entry = e;
      // Most of a long text was saved while it was typed. Its last part still goes out.
      if (isWords(e) && size(e) > room) entry = { ...e, text: e.text.slice(-12_000), box: `${e.box}-end`, draft: true };
      if (size(entry) > room) continue;
      room -= size(entry);
      this.post(entry, { keepalive: true }).catch(() => undefined);
    }
    return room;
  }

  private post(entry: E, init: RequestInit): Promise<Response> {
    return fetch(this.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body(entry), ...init });
  }
}

function body(entry: Sent): string {
  if (!isWords(entry)) return JSON.stringify({ do: "tap", ...entry });
  const { draft, ...rest } = entry;
  return JSON.stringify({ do: draft ? "draft" : "type", ...rest });
}
const size = (entry: Sent) => new Blob([body(entry)]).size;

// ---------- What survives a reload ----------

/** What the server does not have yet: the line, the words still in the box, and answers to item 9. Kept in this tab until saved. */
export type Unsaved = { line: Entry[]; box?: { box: string; item: string; text: string }; answers?: Answer[] };

/** Words of the patient address that is open. After a reload they come back on the screen. */
const OWN = "unsaved:";
/** Words of an address that was open before another one, on a shared tablet. They are sent, and never shown again. */
const PASSED = "passed-on:";
/** The patient address that this tab opened last. */
const LAST = "last-address";

export const patientUrl = (token: string) => `/api/p/${encodeURIComponent(token)}`;

function keep(place: string, what: Unsaved | undefined): boolean {
  try {
    if (what && (what.line.length || what.box || what.answers?.length)) sessionStorage.setItem(place, JSON.stringify(what));
    else sessionStorage.removeItem(place);
    return true;
  } catch {
    // No storage, or it is full. The words are still in memory and on their way.
    return false;
  }
}
function recall(place: string): Unsaved | undefined {
  try {
    const raw = sessionStorage.getItem(place);
    return raw ? (JSON.parse(raw) as Unsaved) : undefined;
  } catch {
    return undefined;
  }
}
/** The addresses this tab holds words for. */
function tokens(prefix: string): string[] {
  try {
    return Object.keys(sessionStorage).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length));
  } catch {
    return [];
  }
}

export const keepUnsaved = (token: string, what: Unsaved) => keep(OWN + token, what);
export const readUnsaved = (token: string) => recall(OWN + token);

/** The line with the words of the box at its end, as a draft. */
export function asLine({ line, box }: Unsaved): Entry[] {
  if (!box || line.some((e) => e.box === box.box && e.text === box.text)) return line;
  return [...line, { ...box, draft: true, n: Math.max(Date.now(), ...line.map((e) => e.n + 1)) }];
}

/** Another patient address was opened in this tab after this one. */
export function openedAnother(token: string): boolean {
  try {
    return (sessionStorage.getItem(LAST) ?? token) !== token;
  } catch {
    return false;
  }
}

/**
 * A patient page opens. What this tab still holds for other addresses goes to those addresses, and leaves the
 * tab once it is saved. It is moved first, so it can never come back on a screen that somebody else looks at.
 * The same for this address, if another one was opened since: then these are the words of an earlier patient.
 */
export function passOnOthers(token: string): Array<Pick<Outbox<unknown>, "flush" | "leave">> {
  const back = openedAnother(token);
  for (const other of tokens(OWN).filter((t) => t !== token || back)) {
    const [first, then] = [recall(PASSED + other), recall(OWN + other) ?? { line: [] }];
    const line = [...(first?.line ?? []), ...asLine(then)];
    const answers = [...(first?.answers ?? []), ...(then.answers ?? [])];
    if (keep(PASSED + other, { line, answers })) keep(OWN + other, undefined);
  }
  try {
    sessionStorage.setItem(LAST, token);
  } catch {
    // No storage: then nothing was kept for another address either.
  }
  return tokens(PASSED).flatMap((other) => {
    const kept = recall(PASSED + other);
    const store = () => keep(PASSED + other, { line: [...box.waiting], answers: [...answers.waiting] });
    const box: Outbox<{ read?: string }> = new Outbox(patientUrl(other), {
      saved: (entry, { read }) => {
        store();
        // A sent text still gets its reading by M1. Without one it waits for a person.
        if (read) fetch(patientUrl(other), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ do: "read", item: entry.item, id: read }) }).catch(() => undefined);
      },
      tried: store,
    });
    const answers: Outbox<unknown, Answer> = new Outbox(patientUrl(other), { saved: store, tried: store });
    for (const a of kept?.answers ?? []) answers.add(a);
    for (const e of kept?.line ?? []) box.add(e);
    void answers.flush();
    void box.flush();
    return [answers, box];
  });
}
