"""The browser has its own copy of the rules. Check that it gives the same results."""

import json
import os
import random
import shutil
import subprocess
from pathlib import Path

import pytest

from game import Answer, match, points_for

ROOT = Path(__file__).parents[1]
PUZZLES = sorted((ROOT / "web" / "puzzles").glob("*/*.json"))
SCRIPT = """
import { readFileSync } from "node:fs";
import { match, score, unpack } from "./web/rules.js";
const read = (path) => readFileSync(path, "utf-8");
const { puzzle: path, typed } = JSON.parse(read(0));
const puzzle = JSON.parse(read(path));
const words = unpack(read(`web/words/${puzzle.language}.txt`));
const results = puzzle.rounds.map((round, i) => typed[i].map((text) => {
  const guess = match(text, round, words, puzzle.language);
  return [guess.index, guess.corrected, guess.understood, score(guess, round).points];
}));
console.log(JSON.stringify(results));
"""


def attempts(answers, rng):
    """Right answers, typos of them and nonsense."""
    typed = ["", "bogo", "bono", "baba", "xqzt", "l'eau", "T-Shirt", "éléphant", "l", "-"]
    for answer in answers[:25] + rng.sample(answers, 10):
        word = answer.word
        i = rng.randrange(len(word))
        typed += [word, word[:i] + word[i + 1 :], word[:i] + rng.choice("aestrn") + word[i:]]
        typed.append(word[:i] + word[i : i + 2][::-1] + word[i + 2 :])
    return typed


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node.js")
@pytest.mark.parametrize("path", PUZZLES, ids=lambda path: path.stem)
def test_browser_rules_agree(path):
    puzzle = json.loads(path.read_text("utf-8"))
    rng = random.Random(path.stem)
    typed, expected = [], []
    for data in puzzle["rounds"]:
        answers = [Answer(word, tuple(forms), prob) for word, forms, prob in data["answers"]]
        typed.append(attempts(answers, rng))
        results = []
        for text in typed[-1]:
            guess = match(text, answers, data["jackpot"], puzzle["language"])
            points = 0
            if guess.index == data["jackpot"]:
                points = 150
            elif guess.index is not None:
                points = points_for(guess.index, answers[guess.index].prob, answers[0].prob)
            results.append([guess.index, guess.corrected, guess.understood, points])
        expected.append(results)
    found = subprocess.run(
        ["node", "--input-type=module", "-e", SCRIPT],
        input=json.dumps({"puzzle": str(path), "typed": typed}),
        capture_output=True, text=True, encoding="utf-8", cwd=ROOT, check=True,
    )  # fmt: skip
    assert json.loads(found.stdout) == expected


def test_schedule():
    script = """
    import { readFileSync } from "node:fs";
    import { dayNumber, todaysNumber } from "./web/schedule.js";
    const on = (...date) => new Date(Date.UTC(...date));
    const plan = { start: "2026-12-20", en: ["a", "b", "c"], fr: ["d"] };
    console.log(JSON.stringify([
      dayNumber("2026-12-20", on(2026, 11, 20, 0, 1)),
      dayNumber("2026-12-20", on(2026, 11, 21, 23, 59)),
      dayNumber("2026-03-01", on(2026, 3, 1, 12)),
      todaysNumber(plan, "en", on(2026, 11, 19)),
      todaysNumber(plan, "en", on(2026, 11, 22)),
      todaysNumber(plan, "en", on(2027, 5, 1)),
      todaysNumber(plan, "fr", on(2026, 11, 22)),
    ]));
    """
    if not shutil.which("node"):
        pytest.skip("needs Node.js")
    found = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        capture_output=True, text=True, cwd=ROOT, check=True,
    )  # fmt: skip
    assert json.loads(found.stdout) == [1, 2, 32, 1, 3, 3, 1]


def test_links():
    script = """
    import { askedNumber, dayText } from "./web/schedule.js";
    const asked = (start, ...links) => links.map((link) => askedNumber(start, link));
    console.log(JSON.stringify([
      dayText("2026-12-13", 1), dayText("2026-12-13", 20),
      asked("2026-12-13", "?lang=fr&day=2026-12-13", "?day=2027-01-01", "?day=2026-12-01"),
      asked("2026-12-13", "?n=1", "?lang=en&n=2"),
      asked("2026-12-13", "", "?n=0", "?n=x", "?day=", "?day=tomorrow",
            "?day=2026-11-45", "?day=2026-02-30"),
    ]));
    """
    if not shutil.which("node"):
        pytest.skip("needs Node.js")
    found = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        capture_output=True, text=True, encoding="utf-8", cwd=ROOT, check=True,
    )  # fmt: skip
    days = ["2026-12-13", "2027-01-01"]
    assert json.loads(found.stdout) == [*days, [1, 20, -11], [11, 12], [None] * 7]


def test_dates():
    script = """
    import { dateText } from "./web/schedule.js";
    const now = new Date(Date.UTC(2026, 11, 31, 23, 59));
    const start = "2026-12-23";
    const day = (n, locale, options) => dateText(start, n, locale, { now, ...options });
    console.log(JSON.stringify([
      day(1, "en-GB"), day(9, "fr"), day(10, "en-GB"), day(10, "fr"), day(20, "fr"),
      day(1, "fr", { weekday: true }),
      dateText(start, 10, "fr", { now: new Date(Date.UTC(2027, 0, 1)) }),
    ]));
    """
    if not shutil.which("node"):
        pytest.skip("needs Node.js")
    found = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        capture_output=True, text=True, encoding="utf-8", cwd=ROOT, check=True,
    )  # fmt: skip
    assert json.loads(found.stdout) == [
        "23 December", "31 décembre", "1 January 2027", "1er janvier 2027", "11 janvier 2027",
        "Mercredi 23 décembre", "1er janvier",
    ]  # fmt: skip


def run_node(script, **env):
    if not shutil.which("node"):
        pytest.skip("needs Node.js")
    found = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        capture_output=True, text=True, encoding="utf-8", cwd=ROOT, check=True, env=os.environ | env,
    )  # fmt: skip
    return json.loads(found.stdout)


def test_titles():
    script = """
    import { titleFor } from "./web/rules.js";
    const totals = [0, 99, 100, 249, 250, 399, 400, 549, 550, 699, 700, 849, 850, 1000, 1001, 1500];
    console.log(JSON.stringify(totals.map((total) => titleFor(total, 1000))));
    """
    assert run_node(script) == [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7]


def test_every_language_has_every_title():
    script = """
    import { TEXT } from "./web/text.js";
    console.log(JSON.stringify([
      TEXT.en.titles.length, TEXT.fr.titles.length,
      Object.keys(TEXT.en).filter((name) => !(name in TEXT.fr)),
      Object.keys(TEXT.fr).filter((name) => !(name in TEXT.en)),
    ]));
    """
    assert run_node(script) == [8, 8, [], []]


def test_streak():
    script = """
    import { extendStreak, streakDays } from "./web/schedule.js";
    const after = (...days) => days.reduce(extendStreak, undefined);
    console.log(JSON.stringify([
      after(10).days, after(10, 10).days, after(10, 11, 12).days, after(10, 11, 13).days,
      after(10, 11, 10).days,  // the clock was put back
      streakDays(undefined, 12), streakDays(after(11, 12), 12), streakDays(after(11, 12), 13),
      streakDays(after(11, 12), 14),
    ]));
    """
    assert run_node(script) == [1, 1, 3, 1, 2, 0, 2, 2, 0]


def test_longest_streak():
    script = """
    import { extendStreak, longestStreak } from "./web/schedule.js";
    const after = (...days) => longestStreak(days.reduce(extendStreak, undefined));
    const old = { last: 20, days: 4 };  // saved before the longest was kept
    console.log(JSON.stringify([
      after(), after(10), after(10, 11, 12, 20), after(10, 20, 21, 22),
      longestStreak(old), longestStreak(extendStreak(old, 21)), longestStreak(extendStreak(old, 30)),
    ]));
    """
    assert run_node(script) == [0, 1, 3, 3, 4, 5, 4]


def test_stats():
    script = """
    import { summary } from "./web/stats.js";
    const game = (...points) => points.map((n) => ({
      points: n, tier: n === 150 ? "jackpot" : n === 100 ? "bullseye" : n ? "good" : "miss",
    }));
    const { tiers, ...rest } = summary([game(100, 40, 0), game(150, 41, 0)]);
    console.log(JSON.stringify([rest, tiers.jackpot, tiers.miss, tiers.great, summary([]).best]));
    """
    totals = {"played": 2, "average": 166, "best": 191, "scores": [140, 191]}
    assert run_node(script) == [totals, 1, 2, 0, 0]


def test_stats_find_older_games():
    script = """
    import { savedGame } from "./web/stats.js";
    const find = (...ids) => savedGame(Object.fromEntries(ids.map((id) => [id, true])), "fr/ski@c");
    console.log(JSON.stringify([
      find("fr/ski@c", "fr/ski@b"), find("fr/ski@a", "fr/ski@b"), find("fr/ski", "fr/ski@b"),
      find("fr/ski"), find("en/ski", "fr/ski-club@a") ?? null,
    ]));
    """
    assert run_node(script) == ["fr/ski@c", "fr/ski@b", "fr/ski@b", "fr/ski", None]


def test_heights_beside_the_score_chart():
    script = """
        import { heights } from "./web/stats.js";
        console.log(JSON.stringify([1, 90, 400, 680, 965, 1500].map(heights)));
    """
    assert run_node(script) == [
        [0], [0, 25, 50, 75], [0, 200, 400], [0, 200, 400, 600], [0, 250, 500, 750], [0, 500, 1000, 1500],
    ]  # fmt: skip


def test_countdown_and_months():
    script = """
    import { calendarDay, monthText, untilTomorrow } from "./web/schedule.js";
    const now = new Date(Date.UTC(2026, 11, 31, 18, 17, 50));
    console.log(JSON.stringify([
      untilTomorrow(now), untilTomorrow(new Date(Date.UTC(2026, 11, 31, 23, 59, 59, 500))),
      calendarDay(new Date(Date.UTC(2027, 0, 1, 0, 1))) - calendarDay(now),
      monthText("2026-12-23", 10, "fr", now), monthText("2026-12-23", 1, "en-GB", now),
    ]));
    """
    assert run_node(script) == ["5:42:10", "0:00:01", 1, "Janvier 2027", "December"]


@pytest.mark.parametrize("zone", ["UTC", "Europe/Paris", "America/Los_Angeles", "Pacific/Auckland"])
def test_the_new_puzzle_comes_at_the_same_moment_everywhere(zone):
    script = """
    import { dateText, dayNumber, midnightHere, monthText, untilTomorrow } from "./web/schedule.js";
    const start = "2026-12-23";
    const at = ["2026-12-31T23:59:59Z", "2027-01-01T00:00:00Z"].map((time) => new Date(time));
    console.log(JSON.stringify([
      new Date(at[0]).getTimezoneOffset(),
      ...at.map((now) => [
        dayNumber(start, now), untilTomorrow(now), dateText(start, 10, "en-GB", { now }),
        monthText(start, 9, "en-GB", now), midnightHere("en-GB", now),
      ]),
    ]));
    """
    offset, *found = run_node(script, TZ=zone)
    hours = {"UTC": 0, "Europe/Paris": 1, "America/Los_Angeles": -8, "Pacific/Auckland": 13}
    assert offset == -60 * hours[zone]  # or this test proves nothing
    here = {0: "", 1: "01:00", -8: "16:00", 13: "13:00"}[hours[zone]]
    assert found == [
        [9, "0:00:01", "1 January 2027", "December", here],
        [10, "24:00:00", "1 January", "December 2026", here],
    ]


def test_sentences_with_a_choice_of_article():
    script = """
    import { articleOf, upTo, withoutArticle } from "./web/rules.js";
    const smell = {
      sentence: "Ça sent le/la", stem: "Ça sent ", endings: ["le", "la"], which: [0, 1],
    };
    const plain = { sentence: "Il cache des" };
    console.log(JSON.stringify([
      upTo(smell, 0), upTo(smell, 1), upTo(smell, null), upTo(plain, 0),
      articleOf(smell, 0), articleOf(plain, 0),
      withoutArticle("La mort", smell), withoutArticle("lard", smell), withoutArticle("la", smell),
      withoutArticle("son ", smell), withoutArticle("à la menthe", smell),
      withoutArticle("des os", plain), withoutArticle("une odeur", smell),
    ]));
    """
    assert run_node(script) == [
        "Ça sent le", "Ça sent la", "Ça sent le/la", "Il cache des", "le", "",
        "mort", "lard", "la", "son ", "menthe", "des os", "odeur",
    ]  # fmt: skip


def test_all_days_puts_waiting_puzzles_on_their_date():
    script = """
    import { allDays } from "./web/schedule.js";
    const later = { en: [{ date: "2027-02-02", name: "c" }] };
    const plan = { start: "2026-12-23", en: [{ name: "a" }, { name: "b" }], fr: [{ name: "d" }], later };
    const list = (language) => allDays(plan, language).map((e) => [e.n, e.name, e.scheduled]);
    console.log(JSON.stringify([list("en"), list("fr")]));
    """
    assert run_node(script) == [[[1, "a", True], [2, "b", True], [42, "c", False]], [[1, "d", True]]]


def test_scheduled_puzzles_exist():
    schedule = json.loads((ROOT / "web" / "puzzles" / "schedule.json").read_text("utf-8"))
    for language in ("en", "fr"):
        for entry in schedule[language] + schedule["later"][language]:
            path = ROOT / "web" / "puzzles" / language / f"{entry['name']}.json"
            puzzle = json.loads(path.read_text("utf-8"))
            assert (puzzle["language"], puzzle["theme"]) == (language, entry["theme"])
