#!/usr/bin/env python3
"""
The patient screen in a real browser: no typed word and no answer to item 9 may get lost, the help screen comes up
also when nothing can be saved, and it may not go away by itself.

  pip install playwright && playwright install chromium
  SULLY_API_KEY= SULLY_ACCOUNT_ID= npm run dev -- -p 3262     # demo mode, in another terminal
  python3 tests/browser/patient_screen.py                     # each test 3 times
  python3 tests/browser/patient_screen.py --runs 1 --only back

Run it in demo mode only: it types text that would go to M1. Slow, late and failed replies are made in the
browser with route handlers. What was saved is checked in the staff API.
"""
import argparse
import json
import re
import sys
import time
import traceback

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://localhost:3262")
ap.add_argument("--runs", type=int, default=3)
ap.add_argument("--only", help="part of a test name")
A = ap.parse_args()

NOTICE = "Your care team will read this. If you need help now, tell a staff member or call 988."
HELP = "Thank you for telling us"
NOT_SENT = "Your words may not have been sent"
NOT_SAVED = "Your answer has not been saved yet"
ROPE = "I keep a rope in the shed"  # the word list raises it
KEY = "my neighbor has my spare key"  # the word list does not, and in demo mode M1 gives no reading


class Case:
    """One screening with its own patient tab, on question 2."""

    def __init__(self, browser, staff):
        self.staff = staff
        self.id, self.path = self.start(staff)
        self.context = browser.new_context(viewport={"width": 390, "height": 844})
        self.page = self.context.new_page()
        self.page.set_default_timeout(8000)
        self.errors = []
        self.page.on("pageerror", lambda e: self.errors.append(str(e)))
        self.log = []  # (what, "sent" or "answered")
        self.rules = {}
        self.page.route("**/api/p/**", self.route)
        self.page.goto(A.base + self.path)
        self.page.click("text=Start")
        self.question(1)
        self.tap("Several days")
        self.question(2)

    @staticmethod
    def start(staff):
        """A new screening: its id and its patient address."""
        id = staff.post(A.base + "/api/screenings", data={"name": "Browser Test", "dob": "1980-01-01", "instruments": ["phq9"], "shortFirst": False, "earlier": []}).json()["id"]
        return id, "/p/" + re.search(r"/p/([A-Za-z0-9%._-]+)", staff.get(f"{A.base}/screenings/{id}").text())[1]

    # Every request goes through here. A rule for one kind of request can hold, change or fail it.
    def route(self, route):
        what = "back" if route.request.method == "GET" else route.request.post_data_json["do"]
        self.log.append((what, "sent"))
        rule = self.rules.get(what)
        if rule:
            rule(route)
        else:
            route.continue_()
        self.log.append((what, "answered"))

    def question(self, n):
        self.page.wait_for_selector(f"text=Question {n} of")
        self.page.wait_for_timeout(450)  # taps in the first 0.4 seconds are ignored on purpose

    def tap(self, label):
        self.page.click(f"button:text-is('{label}')")

    def type(self, text):
        if not self.page.is_visible("#own-words"):
            self.page.click("text=Say it in your own words")
        self.page.fill("#own-words", text)

    def send(self):
        self.page.click("button:text-is('Send')")

    def again(self):
        """Press Send again, unless the app's own next try was faster."""
        self.page.evaluate("() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Send again')?.click()")

    def stored(self):
        """The unsaved words this tab still keeps."""
        return self.page.evaluate("() => JSON.stringify(Object.entries(sessionStorage).filter(([k]) => k !== 'last-address'))")

    def nothing_stored(self):
        self.page.wait_for_function("() => Object.keys(sessionStorage).every((k) => k === 'last-address')", timeout=20000)

    def to_nine(self):
        """On to item 9, the question about self-harm. Questions 2 to 8 are answered without the screen."""
        for n in range(2, 9):
            assert self.staff.post(f"{A.base}/api{self.path}", data={"do": "tap", "item": f"phq9-{n}", "value": 0}).ok
        self.reopen()
        self.question(9)

    def help_at_once(self):
        """The help screen is up before any request could time out or be tried again."""
        self.sees(HELP, timeout=700)

    def nine(self):
        """What staff have for item 9: the taps that count, and the kinds of the open urgent flags."""
        s = self.saved()
        return [a["value"] for a in s["screening"]["answers"] if a["item"] == "phq9-9"], [f["kind"] for f in s["flags"] if f["level"] == "urgent"]

    def wait_nine(self, want, seconds=8):
        end = time.time() + seconds
        while time.time() < end and self.nine() != want:
            self.page.wait_for_timeout(100)
        assert self.nine() == want, f"staff have {self.nine()}, expected {want}"

    def reopen(self):
        self.page.goto(A.base + self.path)

    def sees(self, text, timeout=6000):
        self.page.wait_for_selector(f"text={text}", timeout=timeout)

    def saved(self):
        return self.staff.get(f"{A.base}/api/screenings/{self.id}").json()

    def texts(self):
        """[(text, was it sent)] as staff have it."""
        return [(t["text"], not t.get("draft")) for t in self.saved()["screening"]["typed"]]

    def wait_texts(self, want, seconds=6):
        end = time.time() + seconds
        while time.time() < end and self.texts() != want:
            time.sleep(0.1)
        assert self.texts() == want, f"saved {self.texts()}, expected {want}"


def held(case, seconds, change=None):
    """The server gets the request now, the browser gets the reply later."""

    def rule(route):
        reply = route.fetch()
        body = reply.json()
        if change:
            change(body)

        def give():
            case.log.append((route.request.post_data_json["do"], "given"))
            route.fulfill(response=reply, body=json.dumps(body))

        timer(case, seconds, give)

    return rule


def timer(case, seconds, fn):
    """Runs fn later without blocking the browser."""
    case.later = getattr(case, "later", [])
    case.later.append((time.time() + seconds, fn))


def run_timers(case, until):
    """Lets the page live for `until` seconds and gives out the held replies when their time comes."""
    end = time.time() + until
    while time.time() < end:
        now = time.time()
        for item in [x for x in getattr(case, "later", []) if x[0] <= now]:
            case.later.remove(item)
            item[1]()
        case.page.wait_for_timeout(50)


def calm(on):
    def change(body):
        body["view"]["calm"] = on
        if on:
            body["view"].pop("notice", None)

    return change


# ---------- the tests ----------


def back(c):
    """Words in the box when the patient presses Back."""
    c.type(KEY)
    c.page.click("button:has-text('Back')")
    c.question(1)
    assert c.texts() == [(KEY, True)]
    c.sees(NOTICE)
    assert c.page.is_visible("text=Question 1 of"), "the notice does not move the patient"
    c.tap("Several days")
    c.question(2)
    c.type(ROPE)
    c.page.click("button:has-text('Back')")
    c.sees(HELP)
    c.wait_texts([(KEY, True), (ROPE, True)])  # the help screen does not wait for the save
    assert any(f["level"] == "urgent" for f in c.saved()["flags"])


def change_while_saving(c):
    """The box changes before the server has answered."""
    c.rules["type"] = held(c, 0.6)
    c.type("tired")
    c.send()
    c.page.fill("#own-words", "tired and I took all my pills last night")
    run_timers(c, 0.9)
    assert c.page.input_value("#own-words") == "tired and I took all my pills last night", "the box is not wiped"
    c.rules.clear()
    c.sees(HELP)  # the draft raises it, without Send
    assert c.texts() == [("tired", True), ("tired and I took all my pills last night", False)]
    c.page.wait_for_timeout(450)
    c.page.click("text=Continue the questions")
    c.question(2)
    assert c.texts() == [("tired", True), ("tired and I took all my pills last night", True)]


def change_while_reading(c):
    """The box changes while M1 is reading the first text."""
    c.rules["read"] = held(c, 1.5)
    c.type("tired")
    c.send()
    c.sees("Your words are saved")
    c.type("tired and the neighbor has a key")
    run_timers(c, 2)
    assert c.page.input_value("#own-words") == "tired and the neighbor has a key"
    c.tap("Not at all")
    run_timers(c, 1)
    assert c.texts()[-1] == ("tired and the neighbor has a key", True) and c.texts()[0] == ("tired", True)


def tap_before_send(c):
    """A tap with words in the box: the words are saved first, then the tap."""
    c.rules["type"] = held(c, 0.8)
    c.type(KEY)
    c.log.clear()
    c.tap("Not at all")
    run_timers(c, 1.2)
    c.question(3)
    assert c.log.index(("type", "given")) < c.log.index(("tap", "sent")), f"the tap did not wait: {c.log}"
    s = c.saved()["screening"]
    assert s["typed"][0]["text"] == KEY and s["typed"][0]["at"] < s["answers"][-1]["at"], "text before tap"
    assert s["answers"][-1]["value"] == 0 and not s["typed"][0].get("draft")


def tap_before_reply(c):
    """Send, then a tap before M1's reading is back. The notice shows on the next question."""
    c.rules["read"] = held(c, 1.5)
    c.type(KEY)
    c.send()
    c.sees("Your words are saved")
    c.tap("Not at all")
    c.question(3)
    assert not c.page.is_visible(f"text={NOTICE}")
    run_timers(c, 1.6)
    c.sees(NOTICE)
    assert c.page.is_visible("text=Question 3 of"), "a late reply does not move the patient"
    c.tap("Not at all")
    c.question(4)
    assert not c.page.is_visible(f"text={NOTICE}"), "the notice goes with the next answer"


def notice_before_tap_reply(c):
    """The notice arrives while a tap is on its way. The reply to the tap does not take it away."""
    c.rules["read"] = held(c, 0.5)
    c.rules["tap"] = held(c, 1.2)
    c.type(KEY)
    c.tap("Not at all")
    end = time.time() + 8
    while time.time() < end and not c.page.is_visible("text=Question 3 of"):
        run_timers(c, 0.2)
    c.question(3)
    c.sees(NOTICE)


def stop_with_words(c):
    """Words in the box when the patient stops."""
    c.rules["read"] = held(c, 0.8)
    c.type(KEY)
    c.page.click("text=Stop the questions")
    c.page.click("text=Yes, stop")
    c.sees("The questions have ended")
    run_timers(c, 1)
    c.sees(NOTICE)
    s = c.saved()
    assert s["screening"]["state"] == "stopped" and c.texts() == [(KEY, True)]
    assert any(f["kind"] == "unread_text" for f in s["flags"]), "a person has to read it"


def continue_with_words(c):
    """The help screen comes up while there are new words in the box."""
    c.rules["read"] = held(c, 1, calm(True))
    c.type("tired")
    c.send()
    c.sees("Your words are saved")
    c.type("and the neighbor has a key")
    run_timers(c, 1.2)
    c.sees(HELP)
    c.page.wait_for_timeout(450)
    c.rules.clear()
    c.page.click("text=Continue the questions")
    c.question(2)
    assert c.texts() == [("tired", True), ("and the neighbor has a key", True)]
    assert not c.page.is_visible("#own-words"), "the box is empty and closed"


def stop_here_with_words(c):
    """The same with Stop here."""
    c.rules["read"] = held(c, 1, calm(True))
    c.type("tired")
    c.send()
    c.sees("Your words are saved")
    c.type("and the neighbor has a key")
    run_timers(c, 1.2)
    c.sees(HELP)
    c.page.wait_for_timeout(450)
    c.rules.clear()
    c.page.click("text=Stop here")
    c.sees("The questions have ended")
    assert c.texts() == [("tired", True), ("and the neighbor has a key", True)]


def late_calm_false(c):
    """The reply to a tap was made before M1 found the danger, and arrives after the help screen."""
    c.rules["read"] = held(c, 0.6, calm(True))
    c.rules["tap"] = held(c, 1.4, calm(False))
    c.type("tired")
    c.send()
    c.sees("Your words are saved")
    c.tap("Not at all")
    run_timers(c, 0.9)
    c.sees(HELP)
    run_timers(c, 1)
    assert c.page.is_visible(f"text={HELP}"), "a late reply took the help screen away"
    c.rules.clear()
    c.page.click("text=I have told a staff member")
    c.page.wait_for_timeout(400)
    assert c.page.is_visible(f"text={HELP}"), "telling staff does not close it"
    c.page.click("text=Continue the questions")
    c.question(3)


def alarm_after_continue(c):
    """M1 finds another danger between the press on Continue and its reply."""
    c.rules["read"] = held(c, 1, calm(True))
    c.rules["calm"] = held(c, 1.2)
    c.type("tired")
    c.send()
    c.sees("Your words are saved")
    c.type("I want to end it all")
    c.send()
    c.sees(HELP)
    c.page.wait_for_timeout(450)
    c.page.click("text=Continue the questions")
    run_timers(c, 2)
    assert c.page.is_visible(f"text={HELP}"), "the second alarm was lost"
    c.rules.clear()
    c.page.click("text=Continue the questions")
    c.question(2)


def m1_down(c):
    """M1 gives no reading (demo mode has none for new text), or the request itself fails."""
    c.type("about four nights a week")
    c.send()
    c.sees(NOTICE)
    c.tap("Not at all")
    c.question(3)
    c.rules["read"] = lambda route: route.abort()
    c.type("my back again")
    c.send()
    c.sees(NOTICE)
    assert c.texts() == [("about four nights a week", True), ("my back again", True)]


def failed_send(c):
    """No connection, then a server error. The words stay, and nothing overtakes them."""
    for fail in (lambda route: route.abort(), lambda route: route.fulfill(status=500, body="{}")):
        c.rules = {"type": fail, "draft": fail}
        c.type(KEY)
        c.send()
        c.sees(NOT_SENT)
        assert c.page.input_value("#own-words") == KEY
        c.log.clear()
        c.tap("Not at all")
        c.page.wait_for_timeout(600)
        assert not any(what == "tap" for what, _ in c.log) and c.page.is_visible("text=Question 2 of"), "the tap waits for the words"
        c.page.click("button:has-text('Back')")
        c.page.wait_for_timeout(400)
        assert c.page.input_value("#own-words") == KEY and c.page.is_visible("text=Question 2 of")
        assert c.texts() == []
    c.rules = {}
    c.again()
    c.wait_texts([(KEY, True)])
    c.page.wait_for_selector(f"text={NOT_SENT}", state="detached")
    c.tap("Not at all")
    c.question(3)
    assert c.texts() == [(KEY, True)], "saved once"


def lost_reply(c):
    """The server saved the text, but its answer never arrived. Sending again does not save it twice."""

    def rule(route):
        route.fetch()
        route.abort()

    c.rules["type"] = rule
    c.type(KEY)
    c.send()
    c.sees(NOT_SENT)
    c.rules = {}
    c.again()
    c.sees(NOTICE)
    assert c.texts() == [(KEY, True)]


def abandoned_box(c):
    """The patient types and presses nothing."""
    c.type("I sit in the car a lot")
    c.wait_texts([("I sit in the car a lot", False)])
    assert c.staff.delete(f"{A.base}/api/screenings/{c.id}").status == 409, "words nobody has read cannot be deleted"
    c.page.fill("#own-words", "I sit in the car a lot with the garage closed")
    c.wait_texts([("I sit in the car a lot with the garage closed", False)])
    c.page.fill("#own-words", "fine")
    c.wait_texts([("I sit in the car a lot with the garage closed", False), ("fine", False)])
    page = c.staff.get(f"{A.base}/screenings/{c.id}").text()
    assert "typed, not sent" in page, "staff see the mark"
    c.staff.post(f"{A.base}/api/screenings/{c.id}/stop", data={})
    entries = [e["resource"] for e in c.staff.get(f"{A.base}/api/screenings/{c.id}/fhir").json()["entry"]]
    assert [e["valueString"] for e in entries if e["id"].startswith("typed-")] == ["fine"], "one entry for the box, with the latest words"


def offline_draft(c):
    """The patient types without a connection and presses nothing. It comes back, and the patient leaves."""
    c.page.unroute("**/api/p/**")
    c.context.set_offline(True)
    c.type(KEY)
    c.sees(NOT_SENT)
    assert c.texts() == [] and KEY in c.stored()
    c.page.wait_for_timeout(3000)  # by now the app waits 4 seconds between its own tries
    c.context.set_offline(False)
    c.wait_texts([(KEY, False)], seconds=1.5)
    c.page.wait_for_selector(f"text={NOT_SENT}", state="detached")
    assert KEY not in c.stored(), "saved, so this tab keeps nothing"
    c.context.set_offline(True)
    c.page.fill("#own-words", ROPE)
    c.sees(NOT_SENT)
    c.context.set_offline(False)
    c.page.goto("about:blank")
    c.wait_texts([(KEY, False), (ROPE, False)])


def failed_draft_then_close(c):
    """One server error on the draft, then the tab closes."""
    c.rules["draft"] = lambda route: route.fulfill(status=500, body="{}")
    c.type(ROPE)
    c.sees(NOT_SENT)
    assert c.page.is_visible(f"text={HELP}") and c.page.is_visible(f"blockquote:has-text('{ROPE}')") and c.texts() == []
    c.page.unroute("**/api/p/**")
    c.page.close(run_before_unload=True)
    c.wait_texts([(ROPE, False)])
    assert any(f["level"] == "urgent" for f in c.saved()["flags"])


def failed_draft_tries_again(c):
    """One server error on the draft. The patient does nothing more."""
    c.rules["draft"] = lambda route: route.fulfill(status=500, body="{}")
    c.type(KEY)
    c.sees(NOT_SENT)
    c.rules.clear()
    c.wait_texts([(KEY, False)], seconds=12)
    c.page.wait_for_selector(f"text={NOT_SENT}", state="detached")


def reload_with_words(c):
    """Nothing gets through, and the page is loaded again. The words are back in the box, and saved."""
    fail = lambda route: route.abort()
    c.rules = {"draft": fail, "type": fail}
    c.type(KEY)
    c.page.goto("about:blank")
    assert c.texts() == []
    c.rules = {}
    c.reopen()
    c.wait_texts([(KEY, False)])
    assert c.page.input_value("#own-words") == KEY, "the words are back in the box"
    c.nothing_stored()
    # The same after Send.
    c.rules = {"draft": fail, "type": fail}
    c.page.fill("#own-words", "and the shed")
    c.send()
    c.sees(NOT_SENT)
    c.page.goto("about:blank")
    c.rules = {}
    c.reopen()
    c.wait_texts([(KEY, False), ("and the shed", True)])
    c.nothing_stored()


def closed_while_typing(c):
    """Staff end the questions while the patient types. The words are saved, then the closed page shows."""
    c.type(KEY)
    c.staff.post(f"{A.base}/api/screenings/{c.id}/stop", data={})
    c.sees("The questions have ended")
    assert c.texts() == [(KEY, False)]
    c.nothing_stored()


def closed_before_tap(c):
    """Staff end the questions, then the patient taps with words in the box."""
    c.staff.post(f"{A.base}/api/screenings/{c.id}/stop", data={})
    c.type(KEY)
    c.tap("Not at all")
    c.sees("The questions have ended")
    assert c.texts() == [(KEY, True)]
    assert len(c.saved()["screening"]["answers"]) == 1, "a tap after the end does not count"


def closed_not_saved(c):
    """The questions are closed and the last words cannot be saved: the closed page says so."""
    c.staff.post(f"{A.base}/api/screenings/{c.id}/stop", data={})
    c.rules["type"] = held(c, 1)
    c.type("tired")
    c.send()
    c.wait_texts([("tired", True)])
    c.rules["type"] = c.rules["draft"] = lambda route: route.abort()
    c.page.fill("#own-words", KEY)
    run_timers(c, 1.5)
    c.sees("The questions have ended")
    c.sees(NOT_SENT)
    assert c.page.is_visible(f"blockquote:has-text('{KEY}')")
    assert KEY in c.stored(), "not saved yet, so this tab still keeps the words"
    c.page.goto("about:blank")
    c.reopen()
    c.sees("The questions have ended")
    c.sees(NOT_SENT)
    assert KEY in c.stored() and c.texts() == [("tired", True)]
    c.rules = {}
    c.again()
    c.wait_texts([("tired", True), (KEY, False)])
    c.nothing_stored()


def next_patient(c, fail):
    """The next patient's address, in the same tab. `fail`: nothing gets through to the first address."""
    path = Case.start(c.staff)[1]

    def rule(route):
        if fail["on"] and c.path.split("/p/")[1] in route.request.url:
            route.abort()
        else:
            route.continue_()

    c.rules = {"draft": rule, "type": rule}
    return path


def clean(c):
    """The page shows nothing of what the first patient typed."""
    c.page.wait_for_timeout(400)
    page = c.page.inner_text("body")
    assert "Question 2 of" in page or "A few questions" in page
    assert KEY not in c.page.content(), "words of another patient in the page"
    assert NOT_SENT not in page, "a message about another patient's words"
    assert not c.page.is_visible("#own-words"), "the box is closed"


def shared_tablet(c):
    """Unsaved words of one patient, and the next patient's address opens in the same tab."""
    fail = {"on": True}
    path = next_patient(c, fail)
    c.type("tired")
    c.send()
    c.sees(NOT_SENT)
    c.page.fill("#own-words", KEY)
    c.page.goto(A.base + path)
    c.sees("A few questions")
    clean(c)
    assert c.texts() == [] and KEY in c.stored(), "kept until saved"
    fail["on"] = False
    c.wait_texts([("tired", True), (KEY, False)], seconds=12)
    c.nothing_stored()
    clean(c)


def shared_tablet_back(c):
    """The same, and somebody presses Back in the browser while nothing gets through."""
    fail = {"on": True}
    path = next_patient(c, fail)
    c.type(KEY)
    c.page.goto(A.base + path)
    c.sees("A few questions")
    c.page.wait_for_timeout(300)
    c.page.go_back()
    c.question(2)
    clean(c)
    assert c.texts() == [] and KEY in c.stored()
    c.page.reload()
    c.question(2)
    clean(c)
    fail["on"] = False
    c.wait_texts([(KEY, False)], seconds=12)
    c.nothing_stored()


def shared_tablet_kept_page(c):
    """Back to a page that the browser kept in memory, with the words still in its box."""
    fail = {"on": True}
    next_patient(c, fail)
    c.type(KEY)
    c.page.wait_for_timeout(100)
    with c.page.expect_navigation():
        c.page.evaluate("() => { sessionStorage.setItem('last-address', 'another'); window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); }")
    c.question(2)
    clean(c)
    assert c.texts() == [] and KEY in c.stored()
    fail["on"] = False
    c.wait_texts([(KEY, False)], seconds=12)
    c.nothing_stored()


def deleted_screening(c):
    """Staff delete the screening while words are not saved. They leave the tab, and the page says that it is closed."""
    fail = {"on": True}
    path = next_patient(c, fail)
    c.type(KEY)
    c.sees(NOT_SENT)
    assert c.staff.delete(f"{A.base}/api/screenings/{c.id}").status == 204
    fail["on"] = False
    c.sees("This page is closed", timeout=12000)
    c.nothing_stored()
    assert KEY not in c.page.inner_text("body") and not c.page.is_visible(f"text={NOT_SENT}")
    # The same for words that wait in the tab of the next patient.
    c.id, c.path = Case.start(c.staff)
    fail["on"] = True
    c.page.goto(A.base + c.path)
    c.page.click("text=Start")
    c.question(1)
    c.type(KEY)
    c.page.goto(A.base + path)
    c.sees("A few questions")
    assert KEY in c.stored() and c.staff.delete(f"{A.base}/api/screenings/{c.id}").status == 204
    fail["on"] = False
    c.nothing_stored()
    clean(c)


def question_shown(c):
    """M1's question about how often is on the screen: the app writes that down. Not before."""

    def ask(body):
        body["view"]["question"]["ask"] = "How many days in the last two weeks?"

    c.rules["read"] = held(c, 0.5, ask)
    c.type("tired")
    c.send()
    c.sees("Your words are saved")
    assert not any(what == "asked" for what, _ in c.log)
    run_timers(c, 1)
    c.sees("How many days in the last two weeks?")
    c.page.wait_for_timeout(200)
    assert sum(what == "asked" and state == "sent" for what, state in c.log) == 1


def close_tab(c):
    """The tab closes right after the last key."""
    c.page.unroute("**/api/p/**")
    c.type(ROPE)
    c.page.close(run_before_unload=True)
    c.wait_texts([(ROPE, False)])
    assert any(f["level"] == "urgent" for f in c.saved()["flags"])


def leave_page(c):
    """The patient opens another page right after the last key, with a long text."""
    c.page.unroute("**/api/p/**")
    text = "Work has been busy. " * 300 + KEY
    c.type(text)
    c.page.goto("about:blank")
    c.wait_texts([(text, False)])


def down(*what):
    """Rules: nothing of this kind gets through."""
    return {k: (lambda route: route.abort()) for k in what}


ALL = ("type", "draft", "tap", "back", "calm", "stop", "finish", "read", "asked")


def nine_words_fail(c):
    """Typed words cannot be saved, then a tap on item 9: the help screen at once, and the answer does not wait."""
    c.to_nine()
    c.rules = {"type": lambda route: route.fulfill(status=500, body="{}"), "draft": lambda route: route.abort()}
    c.type("no")
    c.send()
    c.sees(NOT_SENT)
    c.tap("Several days")
    c.help_at_once()
    c.wait_nine(([1], ["item9"]), seconds=2)
    assert c.texts() == [], "the words are still not saved"
    c.sees(NOT_SENT)
    assert not c.page.is_visible(f"text={NOT_SAVED}"), "the answer is saved"
    c.rules = {}
    c.wait_texts([("no", True)], seconds=12)
    c.page.wait_for_timeout(450)
    c.page.click("text=Continue the questions")
    c.question(10)
    assert c.nine() == ([1], ["item9"]), "one answer, one flag"
    c.nothing_stored()


def nine_words_hang(c):
    """The words are still on their way when the patient taps item 9. No failure yet, and no waiting."""
    c.to_nine()
    c.rules["type"] = c.rules["draft"] = held(c, 4)
    c.type("no")
    c.tap("Nearly every day")
    c.help_at_once()
    c.wait_nine(([3], ["item9"]), seconds=2)


def nine_all_down(c):
    """Nothing gets through at all. The help screen comes from the tap, the patient is told, and staff get the flag later."""
    c.to_nine()
    c.rules = down(*ALL)
    c.tap("More than half the days")
    c.help_at_once()
    c.sees(NOT_SAVED)
    assert c.page.is_visible('text="More than half the days"'), "it says which answer"
    assert c.nine() == ([], [])
    c.page.wait_for_timeout(450)
    c.page.click("text=Continue the questions")
    c.page.wait_for_timeout(500)
    assert c.page.is_visible(f"text={HELP}") and c.page.is_visible(f"text={NOT_SAVED}"), "nothing hides it"
    c.rules = {}
    c.wait_nine(([2], ["item9"]), seconds=12)
    c.page.wait_for_selector(f"text={NOT_SAVED}", state="detached")
    assert c.page.is_visible(f"text={HELP}"), "saved, and the help screen stays"
    c.nothing_stored()
    c.page.click("text=Continue the questions")
    c.question(10)
    assert c.nine() == ([2], ["item9"])


def nine_slow(c):
    """The server is slow. The help screen does not wait for it."""
    c.to_nine()
    c.rules["tap"] = held(c, 3)
    c.tap("Several days")
    c.help_at_once()
    run_timers(c, 3.5)
    assert c.page.is_visible(f"text={HELP}")
    c.page.click("text=Continue the questions")
    c.question(10)


def nine_after_send(c):
    """Send was pressed and the save is slow. The answers to item 9 still work, and the help screen does not wait."""
    c.to_nine()
    c.rules["type"] = held(c, 6)
    c.type("no")
    c.send()
    c.page.wait_for_timeout(300)
    c.page.get_by_role("button", name="Several days", exact=True).click(timeout=1000)
    c.help_at_once()
    c.wait_nine(([1], ["item9"]), seconds=2)


def nine_lost_reply(c):
    """The server saved the answer, but its reply never arrived. The next try is not a second answer or a second flag."""
    c.to_nine()

    def rule(route):
        route.fetch()
        route.abort()

    c.rules["tap"] = rule
    c.tap("Several days")
    c.help_at_once()
    c.sees(NOT_SAVED)
    c.rules = {}
    c.page.wait_for_selector(f"text={NOT_SAVED}", state="detached", timeout=12000)
    assert c.nine() == ([1], ["item9"])


def nine_reload(c):
    """The answer is not saved and the page is loaded again: the help screen is back, and the answer still goes out."""
    c.to_nine()
    c.rules = down("tap")
    c.tap("Several days")
    c.help_at_once()
    c.sees(NOT_SAVED)
    c.reopen()
    c.sees(HELP, timeout=3000)
    c.sees(NOT_SAVED)
    c.rules = {}
    c.wait_nine(([1], ["item9"]), seconds=12)
    c.nothing_stored()


def nine_close_tab(c):
    """The answer is not saved and the tab closes. It goes out with the closing page."""
    c.to_nine()
    c.rules = down("tap")
    c.tap("Several days")
    c.sees(NOT_SAVED)
    c.page.unroute("**/api/p/**")
    c.page.close(run_before_unload=True)
    end = time.time() + 6
    while time.time() < end and c.nine()[1] != ["item9"]:
        time.sleep(0.1)
    assert c.nine() == ([1], ["item9"])


def nine_after_end(c):
    """Staff end the questions while the answer is not saved. The flag still arrives. The score does not change."""
    c.to_nine()
    c.rules = down("tap")
    c.tap("Several days")
    c.help_at_once()
    c.sees(NOT_SAVED)
    c.staff.post(f"{A.base}/api/screenings/{c.id}/stop", data={})
    c.rules = {}
    c.wait_nine(([], ["item9"]), seconds=12)
    c.page.wait_for_selector(f"text={NOT_SAVED}", state="detached")
    assert c.page.is_visible(f"text={HELP}")
    c.nothing_stored()


def nine_zero(c):
    """"Not at all" on item 9 cannot be saved: no help screen, a plain message, and it goes on once it is saved."""
    c.to_nine()
    c.rules = down("tap")
    c.tap("Not at all")
    c.sees(NOT_SAVED)
    assert not c.page.is_visible(f"text={HELP}") and c.page.is_visible("text=Question 9 of")
    # The patient changes their mind before it is saved. Both taps count, in order.
    c.tap("Several days")
    c.help_at_once()
    c.rules = {}
    c.wait_nine(([0, 1], ["item9"]), seconds=12)


def nine_next_patient(c):
    """An unsaved answer of one patient, and the next patient's address in the same tab. It never shows there."""
    c.to_nine()
    path, first = Case.start(c.staff)[1], c.path.split("/p/")[1]
    c.rules = {"tap": lambda route: route.abort() if first in route.request.url else route.continue_()}
    c.tap("Several days")
    c.sees(NOT_SAVED)
    c.page.goto(A.base + path)
    c.sees("A few questions")
    c.page.wait_for_timeout(500)
    page = c.page.inner_text("body")
    assert HELP not in page and NOT_SAVED not in page, "the next patient sees it"
    c.rules = {}
    c.wait_nine(([1], ["item9"]), seconds=12)
    c.nothing_stored()


def danger_words_down(c):
    """Danger words while nothing can be saved: the help screen comes from the device, and the words are kept until saved."""
    for fail in (lambda route: route.abort(), lambda route: route.fulfill(status=500, body="{}")):
        c.id, c.path = Case.start(c.staff)
        c.rules = {}
        c.reopen()
        c.page.click("text=Start")
        c.question(1)
        c.rules = {"type": fail, "draft": fail}
        c.type(ROPE)
        c.sees(HELP, timeout=3500)
        c.sees(NOT_SENT)
        assert c.texts() == [] and ROPE in c.stored()
        c.page.wait_for_timeout(8000)  # a long outage: several tries fail
        assert c.page.is_visible(f"text={HELP}") and ROPE in c.stored()
        c.reopen()
        c.sees(HELP, timeout=3000)
        c.rules = {}
        c.wait_texts([(ROPE, False)], seconds=16)
        assert c.nine()[1] == ["text"], "one flag"
        c.nothing_stored()


def danger_words_tap(c):
    """Danger words in the box, nothing gets through, and the patient taps an answer."""
    c.rules = down("type", "draft")
    c.type(ROPE)
    c.tap("Not at all")
    c.help_at_once()
    c.sees(NOT_SENT)


def stop_words_fail(c):
    """The words cannot be saved and the patient stops. The questions end, and the words still arrive."""
    c.rules = down("type", "draft")
    c.type(KEY)
    c.page.click("text=Stop the questions")
    c.page.click("text=Yes, stop")
    c.sees("The questions have ended")
    c.sees(NOT_SENT)
    s = c.saved()
    assert s["screening"]["state"] == "stopped" and "item9_unanswered" in [f["kind"] for f in s["flags"]], "staff see that item 9 was not reached"
    c.rules = {}
    c.wait_texts([(KEY, True)], seconds=16)
    c.nothing_stored()


def tap_fails(c):
    """A tap on another question cannot be saved. The patient is told that the answer was not saved."""
    c.rules = down("tap")
    c.tap("Several days")
    c.sees("Your answer was not saved. Tap it again.")
    assert c.page.is_visible("text=Question 2 of")
    c.rules = down("type", "draft")
    c.type(KEY)
    c.tap("Several days")
    c.sees(NOT_SENT)
    c.sees("Your answer was not saved. Tap it again.")
    c.rules = {}
    c.tap("Several days")
    c.question(3)
    assert not c.page.is_visible("text=Your answer was not saved")


TESTS = [back, change_while_saving, change_while_reading, tap_before_send, tap_before_reply, notice_before_tap_reply, stop_with_words, continue_with_words, stop_here_with_words, late_calm_false, alarm_after_continue, m1_down, failed_send, lost_reply, abandoned_box, offline_draft, failed_draft_then_close, failed_draft_tries_again, reload_with_words, closed_while_typing, closed_before_tap, closed_not_saved, shared_tablet, shared_tablet_back, shared_tablet_kept_page, deleted_screening, question_shown, close_tab, leave_page, nine_words_fail, nine_words_hang, nine_all_down, nine_slow, nine_after_send, nine_lost_reply, nine_reload, nine_close_tab, nine_after_end, nine_zero, nine_next_patient, danger_words_down, danger_words_tap, stop_words_fail, tap_fails]


def main():
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        staff = browser.new_context().request
        r = staff.post(A.base + "/api/auth/login", data={"email": "dr.rivera@example.com", "password": "change-me"})
        assert r.ok, "log in failed"
        assert "Demo mode" in staff.get(A.base + "/").text(), "Start the app in demo mode for this test."
        for test in TESTS:
            if A.only and A.only not in test.__name__:
                continue
            good = 0
            for _ in range(A.runs):
                case = Case(browser, staff)
                try:
                    test(case)
                    assert not case.errors, case.errors
                    good += 1
                except Exception:
                    print(traceback.format_exc(limit=2)[-900:])
                if not case.page.is_closed():
                    case.page.unroute_all(behavior="ignoreErrors")
                case.context.close()
            failed += good != A.runs
            print(f"{'ok  ' if good == A.runs else 'FAIL'}  {test.__name__}: {good} of {A.runs}  {test.__doc__.strip()}", flush=True)
        browser.close()
    print("FAIL" if failed else "ok", f"patient screen in the browser, {A.runs} runs each")
    sys.exit(1 if failed else 0)


main()
