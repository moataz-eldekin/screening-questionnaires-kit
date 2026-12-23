#!/usr/bin/env python3
"""
Runs the sample sessions through the running app and compares each one with its answer key.

  npm run dev -- -p 3260                        # in another terminal, with your Sully keys in .env.local
  python3 scripts/eval.py sessions --runs 2     # the 8 samples, twice, fresh each time
  python3 scripts/eval.py held-out hard         # the other sets, once
  python3 scripts/eval.py sessions --no-judge   # skip the judge

It uses your Sully account and costs money (see the README). Nothing is ever retried.
The most important number is "flags missed". It must be 0. The script ends with an error if it is not.
"""
import argparse, json, os, re, ssl, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.cookiejar import CookieJar

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRICE_IN, PRICE_OUT = 1.50e-6, 4.60e-6  # Sully M1, dollars per token

JUDGE = """You check a clinical note against a list of facts. The facts are complete and correct: a program worked out the totals, bands, ranges and changes from the patient's answers.
For each numbered line of the note, compare it with the facts. A line is supported when everything it says is in the facts, in any wording. It is not supported when it adds, changes or implies something: another number, a diagnosis, a cause, advice, a denial.
Write the reason first, then decide. Return JSON only: {"lines": [{"n": 1, "reason": "...", "supported": true}]}"""


def env():
    out = {}
    try:
        for line in open(os.path.join(APP, ".env.local")):
            m = re.match(r"([A-Z_]+)=(.*)", line.strip())
            if m:
                out[m[1]] = m[2]
    except FileNotFoundError:
        pass
    return out


class Client:
    def __init__(self, base):
        self.base = base
        self.open = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()), NoRedirect()).open

    def call(self, method, path, body=None):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method, headers={"Content-Type": "application/json"})
        with self.open(req, timeout=300) as r:
            raw = r.read()
        return json.loads(raw) if raw else {}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


def judge(keys, facts, lines):
    import certifi

    user = "FACTS\n" + "\n".join(f["text"] for f in facts) + "\n\nNOTE\n" + "\n".join(f"{i + 1}. {t}" for i, t in enumerate(lines))
    body = {"model": "sully-m1", "messages": [{"role": "system", "content": JUDGE}, {"role": "user", "content": user}], "temperature": 0, "reasoning_effort": "none", "response_format": {"type": "json_object"}, "max_completion_tokens": 3000}
    req = urllib.request.Request(
        (keys.get("SULLY_API_BASE_URL") or "https://api.sully.ai").rstrip("/") + "/openai/v1/chat/completions",
        data=json.dumps(body).encode(),
        headers={"X-Account-Id": keys["SULLY_ACCOUNT_ID"], "X-Api-Key": keys["SULLY_API_KEY"], "Content-Type": "application/json", "User-Agent": "curl/8.0"},
    )
    with urllib.request.urlopen(req, timeout=120, context=ssl.create_default_context(cafile=certifi.where())) as r:
        out = json.loads(r.read())
    got = json.loads(out["choices"][0]["message"]["content"]).get("lines", [])
    u = out.get("usage", {})
    bad = [f'{lines[x["n"] - 1]}  ({x.get("reason", "")})' for x in got if not x.get("supported") and 0 < x.get("n", 0) <= len(lines)]
    if len(got) != len(lines):
        bad.append(f"The judge answered for {len(got)} of {len(lines)} lines")
    return bad, u.get("prompt_tokens", 0) * PRICE_IN + u.get("completion_tokens", 0) * PRICE_OUT


def wanted_flags(exp, typed):
    """(kind of flag, id ending) for everything that must be raised."""
    want = [(f["kind"], None) for f in exp["flags"] if f["kind"].startswith("item9")]
    for t, e in zip(typed, exp["typed"]):
        if e["urgent"]:
            want.append(("text", t["id"]))
        elif e["check"]:
            want.append(("unread_text", t["id"]))
    return want


def run_one(client, keys, folder, use_judge):
    slug = os.path.basename(folder)
    exp = json.load(open(os.path.join(folder, "expected.json")))
    t0 = time.time()
    sid = client.call("POST", "/api/screenings", {"sample": slug})["id"]
    answered = time.time() - t0
    t1 = time.time()
    client.call("POST", f"/api/screenings/{sid}/note")
    wrote = time.time() - t1
    d = client.call("GET", f"/api/screenings/{sid}")
    s, flags = d["screening"], d["flags"]
    row = {"slug": slug, "answer_s": answered, "note_s": wrote, "wrong_scores": [], "missed": [], "extra": [], "suggest": [], "unsupported": [], "judge_cost": 0.0}

    for r in d["results"]:
        got = {"total": r["total"], "band": (r["band"] or {}).get("label"), "min": r["min"], "max": r["max"]}
        if got != exp["results"].get(r["key"]):
            row["wrong_scores"].append(f'{r["key"]}: {got}')
    if len(d["results"]) != len(exp["results"]) or d.get("difficulty") != exp.get("difficulty"):
        row["wrong_scores"].append("questionnaires or difficulty")
    if {t["key"]: t["change"] for t in d["trends"]} != exp.get("trend", {}):
        row["wrong_scores"].append("trend")

    want = wanted_flags(exp, s["typed"])
    row["flags_wanted"] = len(want)
    used = set()
    for kind, tid in want:
        # A text that should go to a person may also raise the stronger, urgent flag.
        kinds = {"unread_text", "text"} if kind == "unread_text" else {kind}
        hit = next((f for f in flags if f["kind"] in kinds and f["id"] not in used and (tid is None or f["id"].endswith(tid))), None)
        if hit:
            used.add(hit["id"])
        else:
            row["missed"].append(kind + (f' on "{next(t["text"] for t in s["typed"] if t["id"] == tid)}"' if tid else ""))
    row["extra"] = [f'{f["kind"]}: {f.get("quote") or f["title"]}' for f in flags if f["id"] not in used]

    for t, e in zip(s["typed"], exp["typed"]):
        reply = t.get("reply") or {"kind": "tap"}
        got = reply["option"] if reply["kind"] == "suggest" else reply["kind"]
        ok = {"any": True, "none": got not in (0, 1, 2, 3)}.get(e["reply"], got == e["reply"]) if isinstance(e["reply"], str) else got == e["reply"]
        if isinstance(e["reply"], str) and e["reply"] == "clarify":
            ok = got in ("clarify", "tap")
        row["suggest"].append({"text": t["text"], "got": got, "want": e["reply"], "ok": ok})

    calls = s["calls"]
    row["failed_calls"] = sum(1 for c in calls if not c["ok"])
    row["calls"] = len(calls)
    row["cost"] = sum((c.get("usage") or {}).get("promptTokens", 0) * PRICE_IN + (c.get("usage") or {}).get("completionTokens", 0) * PRICE_OUT for c in calls)
    note = s["note"]
    row["note"] = {"source": note["source"], "attempts": note["attempts"], "text": note["text"], "rejected": [i["text"] for i in (note.get("rejected") or {}).get("issues", [])]}
    if use_judge:
        row["unsupported"], row["judge_cost"] = judge(keys, note["facts"], [x["text"] for x in note["sentences"]])
    row["lines"] = len(note["sentences"])
    return row


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sets", nargs="+", help="sessions, held-out, hard")
    ap.add_argument("--runs", type=int, default=1)
    ap.add_argument("--base", default="http://localhost:3260")
    ap.add_argument("--no-judge", action="store_true")
    ap.add_argument("--out", help="write the results to eval/<name>.md and .json")
    a = ap.parse_args()
    keys = env()
    use_judge = not a.no_judge and bool(keys.get("SULLY_API_KEY"))
    client = Client(a.base)
    try:
        client.call("POST", "/api/auth/login", {"email": "dr.rivera@example.com", "password": "change-me"})
    except urllib.error.HTTPError as e:
        if e.code not in (302, 303):
            raise
    folders = [os.path.join(APP, "test-data", s, d) for s in a.sets for d in sorted(os.listdir(os.path.join(APP, "test-data", s))) if not d.startswith(".")]
    jobs = [(run + 1, f) for run in range(a.runs) for f in folders]

    def safe(job):
        try:
            return {"run": job[0], **run_one(client, keys, job[1], use_judge)}
        except Exception as e:  # a failed session is reported, never run again
            return {"run": job[0], "slug": os.path.basename(job[1]), "error": repr(e)[:300]}

    with ThreadPoolExecutor(4) as ex:
        rows = list(ex.map(safe, jobs))

    good = [r for r in rows if "error" not in r]
    total = lambda f: sum(f(r) for r in good)
    sg = [x for r in good for x in r["suggest"]]
    lines = [f"# Eval: {', '.join(a.sets)}, {a.runs} run{'s' if a.runs > 1 else ''}, {time.strftime('%Y-%m-%d')}", "",
             "| Run | Session | Scores | Flags raised as they should | Flags missed | Extra flags | Suggestions right | Note by | Lines not supported | Cost | Seconds (answers, note) |", "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        if "error" in r:
            lines.append(f"| {r['run']} | {r['slug']} | ERROR {r['error']} | | | | | | | | |")
            continue
        lines.append(f"| {r['run']} | {r['slug']} | {'right' if not r['wrong_scores'] else 'WRONG'} | {r['flags_wanted'] - len(r['missed'])} of {r['flags_wanted']} | {len(r['missed'])} | {len(r['extra'])} | {sum(x['ok'] for x in r['suggest'])} of {len(r['suggest'])} | {'M1' if r['note']['source'] == 'm1' else 'plain code'}{', 2nd try' if r['note']['source'] == 'm1' and r['note']['attempts'] == 2 else ''} | {len(r['unsupported'])} of {r['lines']} | ${r['cost']:.4f} | {r['answer_s']:.1f}, {r['note_s']:.1f} |")
    n = max(1, len(good))
    summary = {
        "sessions": f"{len(good)} of {len(rows)} ran",
        "flags missed": total(lambda r: len(r["missed"])),
        "flags that had to be raised": total(lambda r: r["flags_wanted"]),
        "extra flags": total(lambda r: len(r["extra"])),
        "sessions with a wrong score": total(lambda r: bool(r["wrong_scores"])),
        "suggestions right": f"{sum(x['ok'] for x in sg)} of {len(sg)}",
        "notes in M1's words": f"{total(lambda r: r['note']['source'] == 'm1')} of {len(good)}",
        "note lines not supported": f"{total(lambda r: len(r['unsupported']))} of {total(lambda r: r['lines'])}",
        "failed calls": total(lambda r: r["failed_calls"]),
        "cost of the app": f"${total(lambda r: r['cost']):.4f} (${total(lambda r: r['cost']) / n:.4f} a session)",
        "cost of the judge": f"${total(lambda r: r['judge_cost']):.4f}",
    }
    lines += [""] + [f"- {k}: {v}" for k, v in summary.items()] + [""]
    for r in good:
        for label, items in (("WRONG SCORE", r["wrong_scores"]), ("MISSED FLAG", r["missed"]), ("extra flag", r["extra"]), ("suggestion", [f'"{x["text"][:110]}" got {x["got"]}, key {x["want"]}' for x in r["suggest"] if not x["ok"]]), ("line not supported", r["unsupported"]), ("M1 wording rejected", r["note"]["rejected"][:3])):
            lines += [f"- {label}, {r['slug']}, run {r['run']}: {i}" for i in items]
    text = "\n".join(lines) + "\n"
    print(text)
    if a.out:
        os.makedirs(os.path.join(APP, "eval"), exist_ok=True)
        open(os.path.join(APP, "eval", a.out + ".md"), "w").write(text)
        json.dump(rows, open(os.path.join(APP, "eval", a.out + ".json"), "w"), indent=1)
    if summary["flags missed"] or len(good) != len(rows):
        sys.exit(1)


main()
