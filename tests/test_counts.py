"""The totals of visits and games: what the server accepts and what the report makes of it."""

import json
from datetime import date

import pytest

from show_counts import report, returning
from test_web_rules import run_node

SCHEDULE = {
    "start": "2026-12-24",
    "en": [{"name": "a", "edition": "111111"}, {"name": "b", "edition": "222222"}, {"name": "c", "edition": "333333"}],
    "fr": [{"name": "x", "edition": "444444"}],
}  # fmt: skip


def read(*messages):
    """What the server would add up on 25 December 2026, when puzzle b came out."""
    return run_node(f"""
        import {{ readMessage }} from "./functions/api/count.js";
        const now = new Date("2026-12-25T12:00:00Z");
        const read = (message) => readMessage(message, {json.dumps(SCHEDULE)}, now);
        console.log(JSON.stringify({json.dumps(messages)}.map(read)));
    """)


def test_messages_the_game_sends():
    game = {"language": "en", "puzzle": "b@222222"}
    visit, answer, finish, share, past = read(
        {"event": "visit", "language": "fr", "step": -1},
        {**game, "event": "answer", "step": 10, "points": 150},
        {**game, "event": "finish", "points": 640},
        {**game, "event": "share"},
        {**game, "event": "again", "puzzle": "a@111111"},
    )
    empty = {"day": "2026-12-25", "puzzle": "", "step": 0, "tier": "", "points": 0}
    assert visit == {**empty, "event": "visit", "language": "fr", "step": -1}
    assert answer == {**empty, **game, "event": "answer", "step": 10, "tier": "jackpot", "points": 150}
    assert finish == {**empty, **game, "event": "finish", "points": 640}
    assert share == {**empty, **game, "event": "share"}
    assert past == {**empty, "event": "again", "language": "en", "puzzle": "a@111111"}


def test_made_up_messages_are_refused():
    good = {"event": "answer", "language": "en", "puzzle": "a@111111", "step": 1, "points": 50}
    changes = [
        {"event": "hack"}, {"event": ["share"]}, {"language": "de"}, {"language": "fr"}, {"puzzle": "zzz"},
        {"puzzle": "c@333333"}, {"puzzle": "a"}, {"step": 0}, {"step": 11}, {"step": 1.5}, {"step": "1"},
        {"points": 120}, {"points": -1}, {"points": None}, {"event": "finish"}, {"event": "share"},
        {"event": "visit"}, {"event": "finish", "step": 0, "points": 1501},
    ]  # fmt: skip
    assert read(good)[0]
    assert read(None, 3, "text", [], {}, *({**good, **change} for change in changes)) == [None] * 23


def test_visits_are_counted_once_a_day():
    script = """
        globalThis.localStorage = { getItem: () => null };
        const { nextVisit } = await import("./web/count.js");
        const seen = [];
        let store = {};
        for (const [day, isOld] of [[100, false], [100, true], [101, true], [131, true], [140, true], [496, true]]) {
          const visit = nextVisit(store, day, isOld);
          seen.push(visit && visit.step);
          if (visit) store = visit.seen;
        }
        const old = nextVisit({}, 100, true);
        const later = [105, 496].map((day) => nextVisit(old.seen, day, true).step);
        console.log(JSON.stringify([seen, old.step, later]));
    """
    assert run_node(script) == [[0, None, 1, 31, 31, 0], -1, [-1, 0]]


def test_switching_off_reaches_other_tabs_and_never_counts_a_day_twice():
    script = """
        const kept = {};
        globalThis.localStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => (kept[k] = v) };
        globalThis.location = { hostname: "llmle.pages.dev" };
        Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true });
        const sent = [];
        globalThis.fetch = async (_, { body }) => sent.push(JSON.parse(body).event);
        const tabs = [await import("./web/count.js?a"), await import("./web/count.js?b")];
        tabs[0].countVisit("en", false);
        tabs[0].setCounted(false);
        tabs[1].count({ event: "share" });
        const off = [tabs[1].isCounted(), kept["llmle-count"]];
        tabs[1].setCounted(true);
        tabs[0].countVisit("en", true);
        tabs[0].count({ event: "share" });
        localStorage.setItem = () => { throw new Error("full"); };
        tabs[0].setCounted(false);
        console.log(JSON.stringify([sent, off, tabs[0].isCounted()]));
    """
    assert run_node(script) == [["visit", "share"], [False, '{"off":true}'], False]


def row(day, event, n, points=0, step=0, language="en", puzzle="a@111111"):
    return {"day": day, "event": event, "language": language, "puzzle": "" if event == "visit" else puzzle,
            "step": step, "tier": "", "n": n, "points": points}  # fmt: skip


def test_report():
    today = date(2026, 12, 25)
    assert report([], today) == "Nothing has been counted yet."
    shown = report([
        row("2026-12-24", "visit", 8), row("2026-12-24", "visit", 2, step=-1),
        row("2026-12-24", "answer", 6, 300, step=1), row("2026-12-24", "answer", 4, 40, step=2),
        row("2026-12-24", "finish", 2, 1101), row("2026-12-25", "share", 1),
    ], today)  # fmt: skip
    lines = [line.split() for line in shown.splitlines()]
    assert ["2026-12-24", "10", "8", "6", "2", "550", "0", "0", "-", "0", "0"] in lines
    assert ["2026-12-25", "0", "0", "0", "0", "-", "0", "0", "-", "1", "0"] in lines
    assert "en a 6 2 550 2 (10 pts) 2 (4 left)".split() in lines
    assert "Too early to tell." in shown


def test_puzzles_keep_games_finished_on_a_later_day_and_tell_editions_apart():
    rows = [
        row("2026-12-24", "answer", 1, 50, step=1), row("2026-12-25", "answer", 1, 50, step=2),
        row("2026-12-25", "answer", 1, 50, step=1, puzzle="a@999999"),
    ]  # fmt: skip
    shown = report(rows, date(2026, 12, 25), days=1)
    assert "en a@111111 1 0 - 1 (50 pts) 2 (1 left)" in " ".join(shown.split())
    assert "en a@999999" in shown


@pytest.mark.parametrize("day, counted", [("2026-12-25", "No"), ("2026-12-26", "Yes")])
def test_people_who_come_back_count_once_that_day_is_over(day, counted):
    rows = [row("2026-12-24", "visit", 4), row("2026-12-25", "visit", 1, step=1)]
    shown = returning(rows, date.fromisoformat(day))
    assert ("25%" in shown) == (counted == "Yes")
