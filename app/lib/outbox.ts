/**
 * Everything the patient types leaves through here, one text at a time and in order. Browser code.
 * An entry leaves the outbox only when the server has saved it. The first failure stops the line, so a tap that
 * waits for the text never overtakes it.
 */
export type Entry = { box: string; item: string; text: string; draft: boolean };

const SAVE_TIMEOUT_MS = 10_000;
/** Browsers refuse a bigger request while a page closes. */
const KEEPALIVE_BYTES = 60_000;

export class Outbox<Reply> {
  private line: Entry[] = [];
  private running: Promise<boolean> | null = null;

  constructor(
    private url: string,
    private onSaved: (entry: Entry, reply: Reply) => void,
  ) {}

  add(entry: Entry): void {
    this.line.push(entry);
  }
  /** The oldest text that is not saved yet. */
  get waiting(): Entry | undefined {
    return this.line.find((e) => !e.draft);
  }

  /** Saves everything in the line. False when a sent text could not be saved: it stays in the line. */
  async flush(): Promise<boolean> {
    do {
      this.running ??= this.run().finally(() => {
        this.running = null;
      });
      if (!(await this.running)) return false;
    } while (this.line.length);
    return true;
  }

  private async run(): Promise<boolean> {
    while (this.line.length) {
      const entry = this.line[0];
      let res: Response | undefined;
      try {
        res = await this.post(entry, { signal: AbortSignal.timeout(SAVE_TIMEOUT_MS) });
      } catch {
        // no answer
      }
      const reply = res?.ok ? ((await res.json().catch(() => undefined)) as Reply | undefined) : undefined;
      // 409: nothing readable in it. Any other failure keeps the words here. A draft is still in the box.
      if (!reply && res?.status !== 409 && !entry.draft) return false;
      this.line.shift();
      if (reply) this.onSaved(entry, reply);
    }
    return true;
  }

  /** The page is closing or hidden: everything goes out at once. The server knows a text it already has. */
  leave(box?: Entry): void {
    for (const e of box ? [...this.line, box] : this.line) {
      const big = new Blob([body(e)]).size > KEEPALIVE_BYTES;
      // Most of a long text was saved while it was typed. Its last part still goes out.
      this.post(big ? { ...e, text: e.text.slice(-12_000), box: `${e.box}-end`, draft: true } : e, { keepalive: true }).catch(() => undefined);
    }
  }

  private post(entry: Entry, init: RequestInit): Promise<Response> {
    return fetch(this.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: body(entry), ...init });
  }
}

const body = ({ draft, ...entry }: Entry) => JSON.stringify({ do: draft ? "draft" : "type", ...entry });
