#!/usr/bin/env python3
"""
Two requests at the same moment, and requests from a page that is out of date. Whatever comes first, nobody may act on words they did not see, and nothing
may be lost without an error.

  SULLY_API_KEY= SULLY_ACCOUNT_ID= npm run dev -- -p 3262     # demo mode, in another terminal
  python3 tests/browser/together.py                           # each pair 20 times

Python only, no browser. Run it in demo mode only.
"""
import argparse
import http.cookiejar
import json
import re
import sys
import threading
import urllib.error
import urllib.request

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://localhost:3262")
ap.add_argument("--runs", type=int, default=20)
ap.add_argument("--only", help="part of a test name")
A = ap.parse_args()

staff = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))


def call(method, path, body=None):
    data = None if body is None and method in ("GET", "DELETE") else json.dumps(body or {}).encode()
    request = urllib.request.Request(A.base + path, data=data, method=method, headers={"Content-Type": "application/json"})
    try:
        with staff.open(request, timeout=30) as r:
            raw, status = r.read().decode(), r.status
    except urllib.error.HTTPError as e:
        raw, status = e.read().decode(), e.code
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, raw


def together(*calls):
    """All requests leave at the same moment. The order in which they arrive is up to chance."""
    gate, out = threading.Barrier(len(calls)), [None] * len(calls)

    def run(i, c):
        gate.wait()
        out[i] = call(*c)

    threads = [threading.Thread(target=run, args=(i, c)) for i, c in enumerate(calls)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    return out


class Case:
    def __init__(self):
        self.id = call("POST", "/api/screenings", {"name": "Same Moment", "dob": "1980-01-01", "instruments": ["phq9"], "shortFirst": False, "earlier": []})[1]["id"]
        self.api = f"/api/screenings/{self.id}"
        self.patient = "/api/p/" + re.search(r"/p/([A-Za-z0-9%._-]+)", call("GET", f"/screenings/{self.id}")[1])[1]
        self.n = 0

    def words(self, text, do="draft", box="b"):
        self.n += 1
        return ("POST", self.patient, {"do": do, "item": "phq9-1", "text": text, "box": box, "n": self.n})

    def get(self):
        return call("GET", self.api)[1]

    def act(self, f, note="Talked in private."):
        """An action on a flag, with the words that the page showed."""
        return ("POST", f"{self.api}/resolve", {"flag": f["id"], "action": "talked", "note": note, "quote": f.get("quote"), "earlier": f.get("earlier")})

    def note(self):
        return self.get()["screening"]["note"]["text"]

    def finish(self):
        """All answered with "Not at all", closed, nothing typed, with a note."""
        for i in range(1, 10):
            assert call("POST", self.patient, {"do": "tap", "item": f"phq9-{i}", "value": 0})[0] == 200
        call("POST", self.patient, {"do": "tap", "item": "difficulty", "value": 0})
        assert call("POST", f"{self.api}/stop")[0] == 200
        assert call("POST", f"{self.api}/note")[0] == 200


def open_words(d):
    """The words of every flag without a recorded action, with the earlier ones under it."""
    return [w for f in d["flags"] if not f.get("resolution") for w in [f.get("quote"), *(f.get("earlier") or [])]]


def resolve_and_draft(c, i):
    """An action on a flag, and more words in the same box."""
    assert call(*c.words("I want to die"))[0] == 200
    f = c.get()["flags"][0]
    more = "I want to die tonight, " + str(i)
    action, _ = together(c.act(f), c.words(more))
    d = c.get()
    assert more in open_words(d), f"the new words are covered by an action on the old ones ({action[0]})"
    assert action[0] in (200, 409), action
    assert (action[0] == 200) == any(f.get("resolution") for f in d["flags"]), "the reply says what was recorded"


LATE = "I need to kill myself before he comes home"


def late_version(c):
    """Two versions of one box are saved. The one typed between them is still on its way."""
    first, late, last = c.words("I will kill myself"), c.words(LATE), c.words("I plan to kill myself")
    assert call(*first)[0] == call(*last)[0] == 200
    return c.get()["flags"][0], late


def resolve_after_late(c, i):
    """An older version of the box arrived after the page was loaded. The newest words are the same."""
    f, late = late_version(c)
    assert call(*late)[0] == 200
    assert call(*c.act(f))[0] == 409, "an action covers words that were not on the page"
    now = c.get()["flags"][0]
    assert now["quote"] == f["quote"] and LATE in now["earlier"] and not now.get("resolution")
    assert call(*c.act(now))[0] == 200, "with the words on the page it counts"


def resolve_and_late(c, i):
    """An action, and an older version of the same box."""
    f, late = late_version(c)
    action, _ = together(c.act(f), late)
    assert LATE in open_words(c.get()), f"the late words are covered by an action ({action[0]})"
    assert action[0] in (200, 409), action


def resolve_twice(c, i):
    """Two actions on one flag."""
    assert call(*c.words("I want to die"))[0] == 200
    f = c.get()["flags"][0]
    notes = ["First note here.", "Second note here."]
    out = together(*[c.act(f, n) for n in notes])
    assert sorted(o[0] for o in out) == [200, 409], [o[0] for o in out]
    assert c.get()["flags"][0]["resolution"]["note"] == notes[[o[0] for o in out].index(200)]


def delete_and_draft(c, i):
    """Staff delete a screening without flags, and the patient types."""
    gone, typed = together(("DELETE", c.api), c.words("I want to die"))
    if typed[0] == 200:
        assert gone[0] == 409, "saved words were deleted"
        assert open_words(c.get()) == ["I want to die"]
    else:
        assert (gone[0], typed[0]) == (204, 404), (gone[0], typed[0])


def end_and_tap(c, i):
    """Staff end the questions, and the patient taps."""
    ended, tapped = together(("POST", f"{c.api}/stop"), ("POST", c.patient, {"do": "tap", "item": "phq9-1", "value": 2}))
    s = c.get()["screening"]
    assert ended[0] == 200 and tapped[0] in (200, 409)
    assert len(s["answers"]) == (1 if tapped[0] == 200 else 0), "the reply says if the tap counts"
    assert all(a["at"] <= s["endedAt"] for a in s["answers"])


def end_twice(c, i):
    """Staff and the patient end the questions."""
    out = together(("POST", f"{c.api}/stop"), ("POST", c.patient, {"do": "stop"}))
    assert sorted(o[0] for o in out) == [200, 409], [o[0] for o in out]
    assert c.get()["screening"]["endedBy"] == ("staff" if out[0][0] == 200 else "patient")


def sign_and_words(c, i):
    """The clinician signs, and words arrive."""
    c.finish()
    signed, typed = together(("POST", f"{c.api}/sign", {"text": c.note()}), c.words("I want to die"))
    d = c.get()
    assert typed[0] == 200 and open_words(d) == ["I want to die"], "the words have an open flag"
    assert bool(d["screening"].get("signed")) == (signed[0] == 200)
    if signed[0] == 200:
        assert d["screening"]["signed"]["at"] <= d["screening"]["typed"][0]["at"], "signed over words that were there"


def sign_and_edit(c, i):
    """The clinician signs in one tab and saves an edit in another."""
    c.finish()
    seen = c.note()
    text = seen + f"\nSlept well on day {i}."
    signed, edited = together(("POST", f"{c.api}/sign", {"text": seen}), ("PUT", f"{c.api}/note", {"text": text, "seen": seen}))
    s = c.get()["screening"]
    assert sorted([signed[0], edited[0]]) == [200, 409], (signed[0], edited[0])
    assert bool(s.get("signed")) == (signed[0] == 200), "signed a text that was not on the page"
    assert (s["note"]["text"] == text) == (edited[0] == 200), f"the reply {edited[0]} does not say what was saved"


def sign_and_write(c, i):
    """The clinician signs in one tab and lets the note be written again in another."""
    c.finish()
    seen = c.note()
    text = seen + f"\nSlept well on day {i}."
    assert call("PUT", f"{c.api}/note", {"text": text, "seen": seen})[0] == 200
    signed, written = together(("POST", f"{c.api}/sign", {"text": text}), ("POST", f"{c.api}/note"))
    s = c.get()["screening"]
    assert sorted([signed[0], written[0]]) == [200, 409], (signed[0], written[0])
    assert s["noteRun"]["status"] == "done"
    assert (s["note"]["text"] == text) == (signed[0] == 200) == bool(s.get("signed")), "signed a text that was not on the page"


def old_page(c, i):
    """The note was changed in another tab. The old page can not sign it, and can not save over it."""
    c.finish()
    seen = c.note()
    text = seen + f"\nSlept well on day {i}."
    assert call("PUT", f"{c.api}/note", {"text": text, "seen": seen})[0] == 200
    assert call("PUT", f"{c.api}/note", {"text": seen + "\nAte well.", "seen": seen})[0] == 409, "saved over a note that was not on the page"
    assert call("POST", f"{c.api}/sign", {"text": seen})[0] == 409, "signed a note that was not on the page"
    assert c.note() == text and not c.get()["screening"].get("signed")
    assert call("POST", f"{c.api}/sign", {"text": text})[0] == 200


def write_twice(c, i):
    """Two presses on Write the note: one run."""
    c.finish()
    out = together(("POST", f"{c.api}/note"), ("POST", f"{c.api}/note"))
    assert 200 in [o[0] for o in out] and all(o[0] in (200, 409) for o in out), [o[0] for o in out]


def review_and_words(c, i):
    """ "I have read all of this", and more words in the same box after the end."""
    call("POST", f"{c.api}/stop")
    assert call(*c.words("tired"))[0] == 200
    seen = [{"id": t["id"], "text": t["text"]} for t in c.get()["screening"]["typed"]]
    more = f"tired, and my neighbor has my key {i}"
    review, typed = together(("POST", f"{c.api}/read", {"texts": seen}), c.words(more))
    s = c.get()["screening"]
    done = s.get("wordsRead", {}).get("ids", [])
    assert typed[0] == 200 and review[0] in (200, 409), (typed[0], review[0])
    assert all(t["text"] == "tired" for t in s["typed"] if t["id"] in done), "words nobody saw count as read"
    assert (review[0] == 200) == bool(done), "the reply says what was recorded"


def words_twice(c, i):
    """The same text twice, and two different versions of it."""
    first = c.words("I want to die")
    out = together(first, first, c.words("I keep a rope"))
    assert all(o[0] == 200 for o in out)
    assert sorted(t["text"] for t in c.get()["screening"]["typed"]) == ["I keep a rope", "I want to die"]


def handled_draft(c, i):
    """Words with danger in them that were never sent. The open flag stops deleting and signing, the handled one stops neither."""
    c.finish()
    assert call(*c.words("I want to die"))[0] == 200
    sign = lambda: call("POST", f"{c.api}/sign", {"text": c.note()})
    assert call("DELETE", c.api)[0] == 409 and sign()[0] == 409, "an open flag did not stop it"
    assert call(*c.act(c.get()["flags"][0]))[0] == 200
    if i % 2:
        status, body = call("DELETE", c.api)
        assert status == 204, f"delete: {body}"
        return
    typed = c.get()["screening"]["typed"]
    assert call("POST", f"{c.api}/read", {"texts": [{"id": t["id"], "text": t["text"]} for t in typed]})[0] == 200
    assert call("POST", f"{c.api}/note")[0] == 200
    status, body = sign()
    assert status == 200, f"sign: {body}"


def nine(c, tap="t1", value=2):
    return ("POST", c.patient, {"do": "tap", "item": "phq9-9", "value": value, "tap": tap})


def to_nine(c):
    for n in range(1, 9):
        assert call("POST", c.patient, {"do": "tap", "item": f"phq9-{n}", "value": 0})[0] == 200


def nine_twice(c, i):
    """One tap on item 9 that is sent twice, for example because the first reply was lost."""
    to_nine(c)
    assert all(o[0] == 200 for o in together(nine(c), nine(c)))
    assert len(c.get()["flags"]) == 1, "one tap, two flags"
    assert len([a for a in c.get()["screening"]["answers"] if a["item"] == "phq9-9"]) == 1


def nine_and_end(c, i):
    """A tap on item 9 above "Not at all", and staff end the questions. The flag is there in any order."""
    to_nine(c)
    pair = [nine(c), ("POST", f"{c.api}/stop")]
    together(*(pair[::-1] if i % 2 else pair))
    d = c.get()
    assert [f["kind"] for f in d["flags"] if f["level"] == "urgent"] == ["item9"], "the answer to item 9 was lost"


TESTS = [resolve_and_draft, resolve_after_late, resolve_and_late, resolve_twice, delete_and_draft, end_and_tap, end_twice, sign_and_words, sign_and_edit, sign_and_write, old_page, write_twice, review_and_words, words_twice, handled_draft, nine_twice, nine_and_end]


def main():
    assert call("POST", "/api/auth/login", {"email": "dr.rivera@example.com", "password": "change-me"})[0] == 200, "log in failed"
    assert "Demo mode" in call("GET", "/")[1], "Start the app in demo mode for this test."
    failed = 0
    for test in TESTS:
        if A.only and A.only not in test.__name__:
            continue
        good, why = 0, {}
        for i in range(A.runs):
            try:
                test(Case(), i)
                good += 1
            except AssertionError as e:
                why[str(e)] = why.get(str(e), 0) + 1
        failed += good != A.runs
        print(f"{'ok  ' if good == A.runs else 'FAIL'}  {test.__name__}: {good} of {A.runs}  {test.__doc__.strip()}", *[f"\n        {n} times: {w[:200]}" for w, n in why.items()], flush=True)
    print("FAIL" if failed else "ok", f"requests at the same moment, {A.runs} runs each")
    sys.exit(1 if failed else 0)


main()
