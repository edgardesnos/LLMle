"""Show how many people visit and play, from the totals the site keeps.

    uv run tools/show_counts.py            the last 14 days
    uv run tools/show_counts.py --days 60
    uv run tools/show_counts.py --local    the test database of `npx wrangler pages dev`

It needs Node.js and `npx wrangler login`. web/count.js says what is counted.
"""

import argparse
import json
import shutil
import subprocess
import sys
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).parents[1]
DATABASE = "llmle-counts"
RETURNS = [1, 2, 7, 14, 30]  # days after the first visit


def fetch(local: bool) -> list[dict]:
    npx = shutil.which("npx") or sys.exit("This needs Node.js.")
    query = "SELECT * FROM counts"
    where = "--local" if local else "--remote"
    found = subprocess.run(
        [npx, "wrangler", "d1", "execute", DATABASE, where, "--json", "--command", query],
        capture_output=True, text=True, encoding="utf-8", cwd=ROOT,
    )  # fmt: skip
    if found.returncode:
        sys.exit(f"Cloudflare gave no totals:\n{found.stdout}{found.stderr}")
    return json.loads(found.stdout)[0]["results"]


def total(rows: list[dict], what: str = "n", **wanted) -> int:
    return sum(row[what] for row in rows if all(row[k] == v for k, v in wanted.items()))


def average(rows: list[dict], **wanted) -> str:
    n = total(rows, **wanted)
    return f"{total(rows, 'points', **wanted) / n:.0f}" if n else "-"


def table(head: list[str], lines: list[list]) -> str:
    """Columns as wide as they need to be, with the first one on the left."""
    cells = [[str(cell) for cell in line] for line in [head, *lines]]
    widths = [max(map(len, column)) for column in zip(*cells)]
    return "\n".join(
        "  ".join(c.rjust(w) if i else c.ljust(w) for i, (c, w) in enumerate(zip(line, widths)))
        for line in cells
    )


def by_day(rows: list[dict], today: date, days: int) -> str:
    lines = []
    for back in range(days):
        day = str(today - timedelta(back))
        here = [row for row in rows if row["day"] == day]
        line = [day, total(here, event="visit"), total(here, event="visit", step=0)]
        for language in ("en", "fr"):
            started = total(here, event="answer", step=1, language=language)
            finished = total(here, event="finish", language=language)
            line += [started, finished, average(here, event="finish", language=language)]
        lines.append([*line, total(here, event="share"), total(here, event="again")])
    head = ["Day", "Visitors", "New"]
    head += ["EN started", "finished", "score", "FR started", "finished", "score", "Shared", "Replayed"]
    return table(head, lines)


def by_puzzle(rows: list[dict], since: str) -> str:
    """
    Every puzzle that was played `since` a day, the most played first. With all its games, or
    one that was finished on a later day would be cut in two.
    """
    lines = []
    played = {(r["language"], r["puzzle"]) for r in rows if r["event"] == "answer" and r["day"] >= since}
    editions = Counter((language, puzzle.split("@")[0]) for language, puzzle in played)
    for language, puzzle in played:
        name = puzzle.split("@")[0]
        here = [r for r in rows if (r["language"], r["puzzle"]) == (language, puzzle)]
        reached = Counter()
        for row in here:
            if row["event"] == "answer":
                reached[row["step"]] += row["n"]
        points = {step: total(here, "points", event="answer", step=step) / n for step, n in reached.items()}
        hardest = min(points, key=points.get)
        # Where most people stopped: the biggest fall from one sentence to the next
        falls = {step: reached[step] - reached[step + 1] for step in range(1, 10)}
        worst = max(falls, key=falls.get)
        lines.append([
            f"{language} {name if editions[language, name] == 1 else puzzle}",  # it was remade
            reached[1],
            total(here, event="finish"),
            average(here, event="finish"),
            f"{hardest} ({points[hardest]:.0f} pts)",
            f"{worst} ({falls[worst]} left)" if falls[worst] > 0 else "-",
        ])  # fmt: skip
    lines.sort(key=lambda line: (-line[1], line[0]))
    return table(["Puzzle", "Started", "Finished", "Score", "Hardest sentence", "Most stop after"], lines)


def returning(rows: list[dict], today: date) -> str:
    """Of the people who first came at least `after` days ago, how many came that many days later."""
    visits = [row for row in rows if row["event"] == "visit"]
    lines = []
    for after in RETURNS:
        latest = str(today - timedelta(after + 1))  # that later day must be over
        new = sum(row["n"] for row in visits if row["step"] == 0 and row["day"] <= latest)
        back = sum(row["n"] for row in visits if row["step"] == after and row["day"] < str(today))
        if new:
            lines.append([f"{after} day{'s' * (after > 1)} later", back, new, f"{100 * back / new:.0f}%"])
    return table(["Came back", "People", "Out of", ""], lines) if lines else "Too early to tell."


def report(rows: list[dict], today: date, days: int = 14) -> str:
    if not rows:
        return "Nothing has been counted yet."
    first = date.fromisoformat(min(row["day"] for row in rows))
    days = min(days, (today - first).days + 1)
    since = str(today - timedelta(days - 1))
    return "\n\n".join([
        f"DAY BY DAY (UTC, today isn't over)\n{by_day(rows, today, days)}",
        f"PUZZLES PLAYED IN THESE DAYS (with all their games)\n{by_puzzle(rows, since)}",
        f"PEOPLE WHO COME BACK (since {first})\n{returning(rows, today)}",
    ])  # fmt: skip


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    parser.add_argument("--days", type=int, default=14)
    parser.add_argument("--local", action="store_true")
    options = parser.parse_args()
    print(report(fetch(options.local), datetime.now(UTC).date(), options.days))
