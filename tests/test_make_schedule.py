import json
from datetime import date

import pytest

from make_schedule import as_lines, check, check_history, edition, plan, special_days

START = date(2026, 12, 24)


def test_special_days_take_their_date_and_the_rest_fills_up():
    special = {date(2026, 12, 25): "christmas", date(2026, 12, 27): "boxing-day"}
    assert plan(START, ["a", "b", "c"], special) == ["a", "christmas", "b", "boxing-day", "c"]


def test_plan_stops_at_the_first_empty_day():
    special = {date(2026, 12, 25): "christmas", date(2027, 2, 14): "valentine"}
    assert plan(START, ["a"], special) == ["a", "christmas"]


def test_special_day_without_a_puzzle_gets_an_everyday_one():
    assert plan(START, ["a", "b"], {date(2026, 12, 25): ""}) == ["a", "b"]


def test_adding_everyday_puzzles_never_moves_earlier_ones():
    special = {date(2026, 12, 25): "christmas", date(2026, 12, 28): "party"}
    short = plan(START, ["a", "b"], special)
    assert plan(START, ["a", "b", "c", "d"], special)[: len(short)] == short


def test_puzzles_that_are_out_cannot_move():
    def schedule(*names, start="2026-12-24"):
        return {"start": start, "en": [{"name": n} for n in names], "fr": []}

    old = schedule("a", "b", "c")
    check_history(old, schedule("a", "b", "x", "c"), date(2026, 12, 25))
    with pytest.raises(SystemExit, match="2026-12-25 is already out as b"):
        check_history(old, schedule("a", "x", "b"), date(2026, 12, 25))
    # Earlier days may be added, as long as every date keeps its puzzle.
    check_history(old, schedule("y", "z", "a", "b", start="2026-12-22"), date(2026, 12, 25))
    with pytest.raises(SystemExit, match="2026-12-24 is already out as a"):
        check_history(old, schedule("y", "a", "b", start="2026-12-22"), date(2026, 12, 25))


def test_two_special_days_on_one_date_are_refused():
    days = [{"date": START, "en": "a"}, {"date": START, "fr": "b"}, {"date": START, "en": "c"}]
    assert special_days({"special": days[:2]}, "en") == {START: "a"}
    with pytest.raises(SystemExit, match="Two special days for en"):
        special_days({"special": days}, "en")


def test_mistakes_in_the_calendar_are_refused():
    with pytest.raises(SystemExit, match="Listed twice: a"):
        check(["a", "b"], {START: "a"}, START)
    with pytest.raises(SystemExit, match="before the start"):
        check(["a"], {date(2026, 12, 23): "b"}, START)


def test_new_sentences_make_a_new_edition():
    def puzzle(intro, *sentences):
        return {"intro": intro, "rounds": [{"sentence": s, "answers": []} for s in sentences]}

    assert edition(puzzle("a", "b", "c")) == edition(puzzle("a", "b", "c"))
    editions = {edition(p) for p in (puzzle("a", "b", "c"), puzzle("x", "b", "c"), puzzle("a", "b"))}
    assert len(editions) == 3


def test_written_schedule_is_valid_json_with_one_puzzle_per_line():
    entries = [{"name": "noël"}, {"name": "b"}]
    text = as_lines(entries, "  ")
    assert json.loads(text) == entries
    assert text.count("\n") == 3
    assert as_lines([], "  ") == "[]"
