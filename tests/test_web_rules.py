"""The browser has its own copy of the rules. Check that it gives the same results."""

import json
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
    const on = (...date) => new Date(...date);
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


def test_dates():
    script = """
    import { dateText } from "./web/schedule.js";
    const now = new Date(2026, 11, 31, 23, 59);
    const start = "2026-12-23";
    const day = (n, locale, options) => dateText(start, n, locale, { now, ...options });
    console.log(JSON.stringify([
      day(1, "en-GB"), day(9, "fr"), day(10, "en-GB"), day(10, "fr"), day(20, "fr"),
      day(1, "fr", { weekday: true }),
      dateText(start, 10, "fr", { now: new Date(2027, 0, 1) }),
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


def test_scheduled_puzzles_exist():
    schedule = json.loads((ROOT / "web" / "puzzles" / "schedule.json").read_text("utf-8"))
    for language in ("en", "fr"):
        for entry in schedule[language]:
            path = ROOT / "web" / "puzzles" / language / f"{entry['name']}.json"
            puzzle = json.loads(path.read_text("utf-8"))
            assert (puzzle["language"], puzzle["theme"]) == (language, entry["theme"])
