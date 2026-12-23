/**
 * Everything the patient types leaves through here, one text at a time and in order. Browser code.
 * An entry leaves the outbox only when the server has saved it. The first failure stops the line, so a tap that
 * waits for the text never overtakes it. A failed line is tried again by itself.
 */
export type Entry = { box: string; item: string; text: string; draft: boolean; n: number };

const SAVE_TIMEOUT_MS = 10_000;
const RETRY_MS = [2_000, 4_000, 8_000, 15_000];
/** Browsers refuse more than this, for all requests together, while a page closes. */
const KEEPALIVE_BYTES = 60_000;

type Events<Reply> = {
  saved: (entry: Entry, reply: Reply) => void;
  /** After every try. False: something is still not saved. */
  tried: (ok: boolean) => void;
};

export class Outbox<Reply> {
  private line: Entry[] = [];
  private sending: Entry | undefined;
  private running: Promise<boolean> | null = null;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private failures = 0;
  private lastN = 0;

  constructor(
    private url: string,
    private on: Events<Reply>,
  ) {}

  /** The order of typing. The server uses it, because requests can arrive in another order. */
  next(): number {
    this.lastN = Math.max(this.lastN + 1, Date.now());
    return this.lastN;
  }

  add(entry: Entry): void {
    const last = this.line.findLast((e) => e.box === entry.box);
    // Longer words take the place of a waiting draft that they hold in full. Any other version stays in the line.
    if (last && last !== this.sending && last.draft && entry.text.includes(last.text)) this.line[this.line.indexOf(last)] = entry;
    else this.line.push(entry);
  }
  /** What is not saved yet, oldest first. */
  get waiting(): readonly Entry[] {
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
      try {
        res = await this.post(entry, { signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) });
        if (res.ok) reply = (await res.json()) as Reply;
      } catch {
        // no answer, or half of one
      }
      this.sending = undefined;
      // 409: nothing readable in it. Any other failure keeps the words here.
      if (!reply && res?.status !== 409) return false;
      this.line.shift();
      if (reply) this.on.saved(entry, reply);
    }
    return true;
  }

  /** The page is closing or hidden: everything goes out at once. The server knows a text it already has. */
  leave(): void {
    let room = KEEPALIVE_BYTES;
    // The latest words first, in case there is too much for a closing page.
    for (const e of [...this.line].reverse()) {
      let entry = e;
      // Most of a long text was saved while it was typed. Its last part still goes out.
      if (size(entry) > room) entry = { ...e, text: e.text.slice(-12_000), box: `${e.box}-end`, draft: true };
      if (size(entry) > room) continue;
      room -= size(entry);
      this.post(entry, { keepalive: true }).catch(() => undefined);
    }
  }

  private post(entry: Entry, init: RequestInit): Promise<Response> {
    return fetch(this.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body(entry), ...init });
  }
}

const body = ({ draft, ...entry }: Entry) => JSON.stringify({ do: draft ? "draft" : "type", ...entry });
const size = (entry: Entry) => new Blob([body(entry)]).size;

// ---------- Words that survive a reload ----------

/** What the server does not have yet: the line, and the words still in the box. Kept in this tab, for this address only. */
export type Unsaved = { line: Entry[]; box?: { box: string; item: string; text: string } };
const place = (token: string) => `unsaved:${token}`;

export function keepUnsaved(token: string, what: Unsaved | undefined): void {
  try {
    if (what && (what.line.length || what.box)) sessionStorage.setItem(place(token), JSON.stringify(what));
    else sessionStorage.removeItem(place(token));
  } catch {
    // No storage, or it is full. The words are still in memory and on their way.
  }
}
export function readUnsaved(token: string): Unsaved | undefined {
  try {
    const raw = sessionStorage.getItem(place(token));
    return raw ? (JSON.parse(raw) as Unsaved) : undefined;
  } catch {
    return undefined;
  }
}
