/**
 * How a request reaches M1. With keys it is sent once. Without keys (demo mode) the recorded reply of the
 * same request is used, if there is one. A request that was never recorded gets no reply, and the app then
 * does what it does when M1 is down: the text goes to a person and the note is plain code's own.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { isDemoMode, PATIENT_TIMEOUT_MS } from "./config";
import type { Ask } from "./patient";
import { requestKey } from "./reader";
import { sampleDirs } from "./samples";
import { chat, demoCall, SullyError } from "./sully";

type Recorded = Record<string, { label: string; content: string; finishReason: string | null }>;
const FILE = "demo-results.json";

async function read(dir: string): Promise<Recorded> {
  try {
    return JSON.parse(await fs.readFile(path.join(dir, FILE), "utf8")) as Recorded;
  } catch {
    return {};
  }
}

/** `recordTo` is a sample folder. Replies are saved there only when RECORD_DEMO=1. */
export function makeAsk(timeoutMs = PATIENT_TIMEOUT_MS, recordTo?: string): Ask {
  if (isDemoMode()) {
    return async (request, label) => {
      const key = requestKey(request);
      for (const dir of await sampleDirs()) {
        const hit = (await read(dir))[key];
        if (hit) {
          const response = { choices: [{ message: { content: hit.content }, finish_reason: hit.finishReason }] };
          return { content: hit.content, finishReason: hit.finishReason, call: demoCall(label, request, response) };
        }
      }
      const message = "Demo mode: no recorded reply for this text, and nothing was sent.";
      throw new SullyError({ title: "Demo mode", message }, { ...demoCall(label, request, {}), ok: false, status: null, responsePreview: undefined, error: message, note: undefined });
    };
  }
  return async (request, label) => {
    const r = await chat(request, label, timeoutMs);
    if (recordTo && process.env.RECORD_DEMO === "1") await record(recordTo, requestKey(request), { label, content: r.content, finishReason: r.finishReason });
    return r;
  };
}

let queue: Promise<unknown> = Promise.resolve();
function record(dir: string, key: string, value: Recorded[string]): Promise<unknown> {
  queue = queue.then(async () => {
    const all = await read(dir);
    all[key] = value;
    await fs.writeFile(path.join(dir, FILE), `${JSON.stringify(all, null, 2)}\n`);
  });
  return queue;
}
