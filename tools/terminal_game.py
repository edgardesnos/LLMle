"""Play LLMle in the terminal (Windows only for now).

    uv run tools/terminal_game.py                  # choose a puzzle
    uv run tools/terminal_game.py road-trip        # play one by name
    uv run tools/terminal_game.py --seconds 20     # change the timer
"""

import argparse
import json
import math
import os
import sys
import time
from pathlib import Path

from game import (
    JACKPOT,
    JACKPOT_POINTS,
    MISS,
    Answer,
    Guess,
    Tier,
    match,
    points_for,
    tier_for,
)
from languages import is_filler, is_word, words

try:
    import msvcrt
except ImportError:
    sys.exit("The terminal version needs Windows, because it reads keys while a timer runs.")

PUZZLES = Path(__file__).parents[1] / "web" / "puzzles"
MAX_TYPED = 24
BAR_WIDTH = 24

BOLD, DIM, RED, GREEN, YELLOW, CYAN, RESET = (
    f"\033[{code}m" for code in (1, 2, 31, 32, 33, 36, 0)
)
CLEAR_LINE = "\r\033[K"
# Second halves of arrow, Home, Delete, F11 and similar keys, alone or with Ctrl.
SPECIAL_KEYS = set("GHIKMOPQRSstuw\x84\x85\x86\x87\x88\x89\x8a\x8b\x8c\x8d\x91\x92\x93")


def read_key() -> str | None:
    """The next key if one is waiting. Arrow and function keys are ignored."""
    if not msvcrt.kbhit():
        return None
    key = msvcrt.getwch()
    if key == "\x00":
        msvcrt.getwch()  # second half of a function key
        return None
    if key == "\xe0" and msvcrt.kbhit():  # a special key, or a pasted "à"
        second = msvcrt.getwch()
        if second in SPECIAL_KEYS:
            return None
        msvcrt.ungetwch(second)
    if key == "\x03":
        raise KeyboardInterrupt
    return key


def wait_for_enter(prompt: str) -> None:
    print(f"{DIM}{prompt}{RESET}", end="", flush=True)
    while read_key() != "\r":
        time.sleep(0.02)
    print(CLEAR_LINE, end="")


def ask(answers: list[Answer], jackpot: int, seconds: float, language: str = "en") -> Guess:
    """Let the player type until they enter a real word or the time runs out.

    Whatever is typed when time runs out counts as the answer.
    """
    while msvcrt.kbhit():
        read_key()  # keys pressed before the sentence appeared don't count
    typed, note, shown = "", "", None
    deadline = time.monotonic() + seconds
    while (left := deadline - time.monotonic()) > 0:
        clock = f"{RED if left <= 5 else CYAN}{math.ceil(left):3}s{RESET}"
        line = f"{CLEAR_LINE}{clock}  > {BOLD}{typed}{RESET}{note and f'   {YELLOW}{note}{RESET}'}"
        if line != shown:
            print(line, end="", flush=True)
            shown = line
        key = read_key()
        if key is None:
            time.sleep(0.02)
        elif key == "\r":
            guess = match(typed, answers, jackpot, language)
            filler = guess.index is None and is_filler(typed, language)
            if guess.understood and not filler:
                print()
                return guess
            if filler:
                note = f'Small words like "{typed}" don\'t count'
                continue
            note = "I don't know that word, check the spelling" if typed else ""
        elif key == "\b":
            typed, note = typed[:-1], ""
        elif key == "\x7f":  # Ctrl+Backspace
            typed, note = "", ""
        elif (key.isalpha() or key in "-'’") and len(typed) < MAX_TYPED:
            typed, note = typed + key, ""
    print(f"{CLEAR_LINE}{RED}Time's up!{RESET}  {typed}")
    return match(typed, answers, jackpot, language)


def score(guess: Guess, answers: list[Answer], jackpot: int) -> tuple[int, Tier]:
    if guess.index is None:
        return 0, MISS
    if guess.index == jackpot:
        return JACKPOT_POINTS, JACKPOT
    points = points_for(guess.index, answers[guess.index].prob, answers[0].prob)
    return points, tier_for(points)


def percent(prob: float) -> str:
    return f"{prob:.0%}" if prob >= 0.0995 else f"{prob:.1%}" if prob >= 0.0005 else "<0.1%"


def show_result(
    guess: Guess, answers: list[Answer], jackpot: int, points: int, tier: Tier, language: str
) -> None:
    if guess.corrected:
        print(f"{DIM}Read as \"{answers[guess.index].word}\".{RESET}")
    colour = GREEN if points >= 55 else YELLOW if points else RED
    print(f"\n{tier.square} {colour}{BOLD}{tier.name}!  {points} point{'' if points == 1 else 's'}{RESET}")
    if guess.index is None and is_filler(guess.typed, language):
        print(f"{DIM}Small words like \"{guess.typed}\" don't count.{RESET}")
    elif guess.index is None and guess.typed and is_word(guess.typed, language):
        print(f"{DIM}The AI didn't think of \"{guess.typed}\".{RESET}")

    print()
    rows = list(range(min(5, len(answers))))
    if guess.index is not None and guess.index not in rows:
        rows.append(guess.index)
    for i in rows:
        answer = answers[i]
        bar = "█" * max(1, round(BAR_WIDTH * answer.prob / answers[0].prob))
        style = BOLD + GREEN if i == guess.index else ""
        you = "  < you" if i == guess.index else ""
        print(
            f"{style}{i + 1:5}. {answer.word:<16}{percent(answer.prob):>6}  "
            f"{bar:<{BAR_WIDTH}}{you}{RESET}"
        )
    print(f"\n   {JACKPOT.square} The jackpot was \"{answers[jackpot].word}\".\n")


def play(puzzle: dict, seconds: float) -> None:
    rounds, language = puzzle["rounds"], puzzle["language"]
    print(f"\n{BOLD}LLMle: {puzzle['theme']}{RESET}")
    print(f"Today's AI is {puzzle['model']}. Finish each sentence with the word it would use.")
    print(
        f"The AI's favourite word scores 100. Each sentence also hides an unlikely jackpot "
        f"word worth {JACKPOT_POINTS}.\nYou have {seconds:g} seconds per sentence.\n"
    )
    wait_for_enter("Press Enter to start")

    total, squares = 0, ""
    for number, data in enumerate(rounds, 1):
        answers = [Answer(word, tuple(forms), prob) for word, forms, prob in data["answers"]]
        print(f"{DIM}{number}/{len(rounds)}{RESET}  {BOLD}{data['sentence']} ______.{RESET}\n")
        guess = ask(answers, data["jackpot"], seconds, language)
        points, tier = score(guess, answers, data["jackpot"])
        total += points
        squares += tier.square
        show_result(guess, answers, data["jackpot"], points, tier, language)
        last = number == len(rounds)
        wait_for_enter(f"Total {total}. Press Enter for " + ("your result" if last else "the next"))

    print(f"{'─' * 40}\n{BOLD}LLMle: {puzzle['theme']}{RESET}")
    print(f"{total}/{100 * len(rounds)}  vs {puzzle['model']}\n{squares}\n")


def choose_puzzle(name: str | None) -> Path:
    paths = {path.stem: path for path in sorted(PUZZLES.glob("*/*.json"))}
    if not paths:
        sys.exit("No puzzles yet. docs/making-puzzles.md explains how to make one.")
    if name is not None:
        if name not in paths:
            sys.exit(f"No puzzle called {name!r}. Choose from: {', '.join(paths)}")
        return paths[name]
    names = list(paths)
    print()
    for i, stem in enumerate(names, 1):
        print(f"  {i}. {json.loads(paths[stem].read_text('utf-8'))['theme']}")
    while True:
        choice = input("\nWhich puzzle? ").strip()
        if choice.isdigit() and 1 <= int(choice) <= len(names):
            return paths[names[int(choice) - 1]]
        print(f"Type a number from 1 to {len(names)}.")


def positive_seconds(text: str) -> float:
    seconds = float(text)
    if not 1 <= seconds <= 3600:
        raise argparse.ArgumentTypeError("must be from 1 to 3600")
    return seconds


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("puzzle", nargs="?", help="puzzle name, such as road-trip")
    parser.add_argument(
        "--seconds", type=positive_seconds, default=15, help="time per sentence (default 15)"
    )
    args = parser.parse_args()

    sys.stdout.reconfigure(encoding="utf-8")
    os.system("")  # switches on colour codes in older Windows consoles
    try:
        path = choose_puzzle(args.puzzle)
        puzzle = json.loads(path.read_text("utf-8"))
        words(puzzle["language"])  # load the list now, not during the first timer
        play(puzzle, args.seconds)
    except (KeyboardInterrupt, EOFError):
        print(f"{RESET}\n\nBye!")


if __name__ == "__main__":
    main()
