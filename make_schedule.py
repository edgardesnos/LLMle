"""Plan which puzzle appears on which day.

    uv run make_schedule.py

Reads data/calendar.toml and writes web/puzzles/schedule.json. Special days get their own
puzzle, and the other days take the everyday puzzles in the order they are listed. Finished
special days that the everyday puzzles don't reach yet go under "later", for all-days.html.
"""

import hashlib
import json
import sys
import tomllib
from datetime import UTC, date, datetime, timedelta
from itertools import zip_longest
from pathlib import Path

ROOT = Path(__file__).parent
CALENDAR = ROOT / "data" / "calendar.toml"
PUZZLES = ROOT / "web" / "puzzles"
LANGUAGES = ("en", "fr")


def plan(start: date, everyday: list[str], special: dict[date, str]) -> list[str]:
    """One puzzle per day from `start`, until a day has nothing to show."""
    days = []
    waiting = iter(everyday)
    while True:
        day = start + timedelta(days=len(days))
        name = special.get(day) or next(waiting, None)
        if name is None:
            return days
        days.append(name)


def special_days(calendar: dict, language: str) -> dict[date, str]:
    """Puzzle for each special day. An empty name is a day that still needs one."""
    days = {}
    for entry in calendar["special"]:
        if language in entry:
            if entry["date"] in days:
                raise SystemExit(f"Two special days for {language} on {entry['date']}")
            days[entry["date"]] = entry[language]
    return days


def edition(puzzle: dict) -> str:
    """Changes when the sentences do, so saved words never end up in new sentences."""
    text = [puzzle.get("intro"), *(r["sentence"] for r in puzzle["rounds"])]
    return hashlib.sha256(json.dumps(text).encode()).hexdigest()[:6]


def check(everyday: list[str], special: dict[date, str], start: date) -> None:
    names = everyday + [name for name in special.values() if name]
    if repeated := {name for name in names if names.count(name) > 1}:
        raise SystemExit(f"Listed twice: {', '.join(sorted(repeated))}")
    if early := [str(day) for day in special if day < start]:
        raise SystemExit(f"Special days before the start: {', '.join(early)}")


def check_history(old: dict, new: dict, today: date) -> None:
    """Refuse a plan that changes a puzzle that is already out. Links and scores use it."""
    if old["start"] != new["start"]:
        return  # a new start is a deliberate reset
    out = (today - date.fromisoformat(new["start"])).days + 1
    for language in LANGUAGES:
        names = [[entry["name"] for entry in plan[language][: max(out, 0)]] for plan in (old, new)]
        for day, (before, after) in enumerate(zip_longest(*names), 1):
            if before is not None and before != after:
                raise SystemExit(f"{language} day {day} is already out as {before}, not {after}")


def entry_for(language: str, name: str) -> dict[str, str]:
    puzzle = json.loads((PUZZLES / language / f"{name}.json").read_text("utf-8"))
    return {"name": name, "theme": puzzle["theme"], "edition": edition(puzzle)}


def as_lines(entries: list[dict[str, str]], indent: str) -> str:
    """One puzzle per line, so changes are easy to read in git."""
    lines = [f"\n{indent}  {json.dumps(entry, ensure_ascii=False)}" for entry in entries]
    return "[" + ",".join(lines) + (f"\n{indent}]" if lines else "]")


def main() -> None:
    today = datetime.now(UTC).date()  # days change at midnight UTC, as in web/schedule.js
    sys.stdout.reconfigure(encoding="utf-8")
    calendar = tomllib.loads(CALENDAR.read_text("utf-8"))
    start = calendar["start"]
    schedule = {"start": start.isoformat()}
    later = {}
    for language in LANGUAGES:
        everyday = calendar["everyday"][language]
        special = special_days(calendar, language)
        check(everyday, special, start)
        names = plan(start, everyday, special)
        if not names:
            raise SystemExit(f"No puzzle for the first day in {language}")
        schedule[language] = [entry_for(language, name) for name in names]

        end = start + timedelta(days=len(names) - 1)
        later[language] = [
            {"date": day.isoformat(), **entry_for(language, name)}
            for day, name in sorted(special.items())
            if name and day > end
        ]
        print(f"{language}: {len(names)} days, until {end:%d %B %Y}")
        for entry in calendar["special"]:
            if language not in entry:
                continue
            if not entry[language]:
                if today <= entry["date"] <= end + timedelta(days=60):
                    print(f"   needs a puzzle: {entry['date']} {entry['day']}")
            elif entry["date"] > end:
                print(f"   ready, but the puzzles run out before {entry['date']} {entry['day']}")

    target = PUZZLES / "schedule.json"
    if target.exists():
        check_history(json.loads(target.read_text("utf-8")), schedule, today)
    lists = [f'  "{code}": {as_lines(schedule[code], "  ")}' for code in LANGUAGES]
    waiting = [f'    "{code}": {as_lines(later[code], "    ")}' for code in LANGUAGES]
    lists.append('  "later": {\n' + ",\n".join(waiting) + "\n  }")
    text = f'{{\n  "start": "{schedule["start"]}",\n' + ",\n".join(lists) + "\n}\n"
    target.write_text(text, "utf-8", newline="\n")


if __name__ == "__main__":
    main()
