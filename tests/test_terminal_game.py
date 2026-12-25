import sys

import pytest

if sys.platform != "win32":
    pytest.skip("the terminal version is Windows only", allow_module_level=True)

import terminal_game
from game import JACKPOT, MISS, add_inflections, merge_forms

ANSWERS = add_inflections(
    merge_forms([("text", 0.5), ("email", 0.3), ("phone", 0.05), ("pigeon", 0.001)])
)


class FakeConsole:
    """Feeds key presses to the game. The clock moves 0.1s each time it is read."""

    def __init__(self, monkeypatch, keys, stale=""):
        self.waiting = list(stale)
        self.keys = list(keys)
        self.now = 0.0
        monkeypatch.setattr(terminal_game, "msvcrt", self)
        monkeypatch.setattr(terminal_game.time, "monotonic", self.clock)
        monkeypatch.setattr(terminal_game.time, "sleep", lambda _: None)

    def clock(self):
        self.now += 0.1
        if self.now > 0.15 and self.keys and not self.waiting:
            self.waiting.append(self.keys.pop(0))
        return self.now

    def kbhit(self):
        return bool(self.waiting)

    def getwch(self):
        return self.waiting.pop(0)

    def ungetwch(self, key):
        self.waiting.insert(0, key)


def ask(monkeypatch, keys, seconds=15, **kwargs):
    FakeConsole(monkeypatch, keys, **kwargs)
    guess = terminal_game.ask(ANSWERS, len(ANSWERS) - 1, seconds)
    return None if guess.index is None else ANSWERS[guess.index].word


def test_types_and_submits(monkeypatch):
    assert ask(monkeypatch, "email\r") == "email"


def test_backspace(monkeypatch):
    assert ask(monkeypatch, "emaik\bl\r") == "email"


def test_ctrl_backspace_clears_the_word(monkeypatch):
    assert ask(monkeypatch, "phone\x7femail\r") == "email"


def test_unknown_word_can_be_retyped(monkeypatch):
    assert ask(monkeypatch, "xqzt\r\b\b\b\btext\r") == "text"


def test_real_word_is_final(monkeypatch):
    assert ask(monkeypatch, "boat\r" + "\b" * 4 + "text\r") is None


def test_timeout_submits_what_was_typed(monkeypatch):
    assert ask(monkeypatch, "phone", seconds=3) == "phone"
    assert ask(monkeypatch, "", seconds=1) is None


def test_early_key_presses_are_dropped(monkeypatch):
    assert ask(monkeypatch, "text\r", stale="zz\r") == "text"


def test_early_arrow_key_does_not_stop_the_clearing(monkeypatch):
    assert ask(monkeypatch, "text\r", stale="\xe0Hzz\r") == "text"


def test_special_keys_and_typed_accents(monkeypatch):
    console = FakeConsole(monkeypatch, "", stale="a\xe0Kb\x00;c\xe0vd\xe0")
    keys = []
    while console.kbhit():
        keys.append(terminal_game.read_key())
    assert keys == ["a", None, "b", None, "c", "\xe0", "v", "d", "\xe0"]


def test_timer_starts_at_the_full_time(monkeypatch, capsys):
    ask(monkeypatch, "text\r", seconds=15)
    assert " 15s" in capsys.readouterr().out


@pytest.mark.parametrize("seconds", ["0", "-5", "inf", "nan"])
def test_bad_timer_is_refused(seconds):
    with pytest.raises(terminal_game.argparse.ArgumentTypeError):
        terminal_game.positive_seconds(seconds)


def test_ctrl_c_quits(monkeypatch):
    with pytest.raises(KeyboardInterrupt):
        ask(monkeypatch, "te\x03")


def test_score():
    assert terminal_game.score(terminal_game.match("text", ANSWERS), ANSWERS, 3)[0] == 100
    pigeons = terminal_game.match("pigeons", ANSWERS)
    assert terminal_game.score(pigeons, ANSWERS, 3) == (150, JACKPOT)
    assert terminal_game.score(terminal_game.match("boat", ANSWERS), ANSWERS, 3) == (0, MISS)
