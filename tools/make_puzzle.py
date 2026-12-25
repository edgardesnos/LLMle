"""Turn a theme file into a playable puzzle.

    uv run tools/make_puzzle.py data/themes/road-trip.toml            # write the puzzle
    uv run tools/make_puzzle.py data/themes/road-trip.toml --preview  # only show answers

A theme names a model and lists sentences without their last word. Give each one a
`jackpot` from the candidates that --preview shows, or leave it out to get a random
candidate. A French theme also has `language = "fr"`, and its sentences may end in a choice
of articles, as in "Il cache {un/une}". Then words of both genders count, each as likely as
its article times the word after it. Puzzles go to
web/puzzles/<language>/<theme file name>.json. To give one a day, add it to
data/calendar.toml and run tools/make_schedule.py.
"""

import argparse
import hashlib
import json
import random
import re
import sys
import tomllib
from pathlib import Path

from game import Answer, add_inflections, match, merge_forms, points_for
from languages import fillers, is_filler, is_word, normalise

ROOT = Path(__file__).parents[1]
PUZZLES = ROOT / "web" / "puzzles"
# Model output is slow to make and never changes for the same input, so keep it.
# Delete this folder after changing word_ranker.py.
CACHE = ROOT / "data" / "cache"

# A deep search: a word that is missing from the ranking scores zero in the game.
SEARCH = {"min_prob": 1e-5, "max_branches": 1000}
# Several times faster and good enough to choose between drafts.
QUICK_SEARCH = {"min_prob": 3e-4, "max_branches": 190, "max_pieces": 4}

# Places (after merging) where a jackpot is unlikely but still findable.
JACKPOT_RANKS = range(14, 40)
# Below this the model rarely ends the sentence in one word. The answers may be
# fillers or adjectives, so read them closely.
MIN_ONE_WORD_MASS = 0.05
# A sentence is fun when many different words score, not when one word is obvious.
# Below this many decent answers, or above this share for the top one, a miss is
# punished too hard.
DECENT_POINTS = 14
MIN_DECENT = 20
MAX_TOP = 0.4
MIN_SECOND = 55  # points for the runner-up, or only the top answer pays well


class CachedRanker:
    """Ranks sentences, loading the model only if one isn't in the cache."""

    def __init__(self, model: str, search: dict = SEARCH):
        self.model = model
        self.search = search
        self.ranker = None

    def _load(self):
        if self.ranker is None:
            from word_ranker import WordRanker  # slow to import

            self.ranker = WordRanker(self.model)
        return self.ranker

    def _cached(self, key: list, compute):
        key = json.dumps(key)
        path = CACHE / f"{hashlib.sha256(key.encode()).hexdigest()[:16]}.json"
        if not path.exists():
            found = compute()
            CACHE.mkdir(parents=True, exist_ok=True)
            # Written in two steps, so stopping halfway can't leave a broken file.
            partial = path.with_suffix(".tmp")
            partial.write_text(json.dumps(found), "utf-8")
            partial.replace(path)
        return json.loads(path.read_text("utf-8"))

    def rank(self, sentence: str) -> tuple[list[tuple[str, float]], float]:
        def compute():
            ranking = self._load().rank(sentence, **self.search)
            return [[[w.word, w.prob] for w in ranking.words], ranking.one_word_mass]

        words, mass = self._cached([self.model, sentence, self.search], compute)
        return [(word, prob) for word, prob in words], mass

    def endings_probs(self, stem: str, endings: list[str]) -> list[float]:
        key = [self.model, "endings", stem, endings]
        return self._cached(key, lambda: self._load().endings_probs(stem, endings))


def split_choice(text: str) -> tuple[str, list[str]]:
    """ "Il cache {un/une}" gives "Il cache " and both articles. Most sentences have none."""
    if not (found := re.fullmatch(r"(.*)\{(.+/.+)\}", text)):
        return text, []
    return found[1], found[2].split("/")


def combine(
    parts: list[tuple[float, list[tuple[str, float]], float]],
) -> tuple[list[tuple[str, float]], float, dict[str, int]]:
    """Join the rankings after each article: (its chance, its words, its one-word mass).

    Also gives the article that suits each word best, as its place in `parts`. The article's
    own chance doesn't count there, or a likely "un" would give "un hyène".
    """
    total = sum(chance * mass for chance, _, mass in parts)
    probs: dict[str, float] = {}
    best: dict[str, tuple[float, int]] = {}
    for which, (chance, words, mass) in enumerate(parts):
        for word, prob in words:
            share = chance * mass * prob / total
            probs[word] = probs.get(word, 0.0) + share
            fit = mass * prob
            if fit > best.get(word, (0.0, which))[0]:
                best[word] = (fit, which)
    words = sorted(probs.items(), key=lambda item: item[1], reverse=True)
    return words, total / sum(p[0] for p in parts), {w: which for w, (_, which) in best.items()}


def clean(
    words: list[tuple[str, float]], language: str = "en", genders: bool = False
) -> list[Answer]:
    """Drop junk, join word forms and keep answers worth at least one point."""
    kept = []
    for word, prob in words:
        form = normalise(word, language)
        if is_filler(word, language) or len(form) < 2 or form.endswith("'s"):
            continue
        # Rare unknown strings are cut-off words such as "frien". Common ones are
        # real words missing from the dictionary, such as British spellings.
        if prob >= 0.01 or is_word(word, language):
            kept.append((word, prob))
    # Rescaled, so the shares of the answers that remain still add up to 100%.
    total = sum(prob for _, prob in kept)
    answers = merge_forms(((word, prob / total) for word, prob in kept), language, genders)
    if not answers:
        return []
    top = answers[0].prob
    answers = [a for i, a in enumerate(answers) if points_for(i, a.prob, top) >= 1]
    return add_inflections(answers, language, genders)


def jackpot_candidates(answers: list[Answer]) -> list[str]:
    return [answers[i].word for i in JACKPOT_RANKS if i < len(answers)]


def choose_jackpot(
    sentence: str, wanted: str | None, answers: list[Answer], language: str = "en"
) -> int:
    if wanted is None:
        candidates = jackpot_candidates(answers)
        if not candidates:
            raise SystemExit(f"Too few answers for a jackpot: {sentence!r}")
        # Seeded, so rebuilding a puzzle doesn't change it.
        wanted = random.Random(sentence).choice(candidates)
    guess = match(wanted, answers, language=language)
    index = guess.index
    if index is None or guess.corrected or index < JACKPOT_RANKS.start:
        options = ", ".join(jackpot_candidates(answers))
        raise SystemExit(f"Jackpot {wanted!r} doesn't suit {sentence!r}. Try: {options}")
    return index


def decent_answers(answers: list[Answer]) -> int:
    points = [points_for(i, a.prob, answers[0].prob) for i, a in enumerate(answers)]
    return sum(p >= DECENT_POINTS for p in points)


def problems(mass: float, answers: list[Answer]) -> list[str]:
    """Reasons a sentence may not be fun. Only advice: the author decides."""
    found = []
    if mass < MIN_ONE_WORD_MASS:
        found.append("rarely ends in one word")
    if answers and answers[0].prob > MAX_TOP:
        found.append(f"top answer too obvious ({answers[0].prob:.0%})")
    if len(answers) > 1:
        second = points_for(1, answers[1].prob, answers[0].prob)
        if second < MIN_SECOND:
            found.append(f"nothing close to the top answer (second gets {second})")
    if (decent := decent_answers(answers)) < MIN_DECENT:
        found.append(f"only {decent} decent answers")
    return found


def preview(sentence: str, mass: float, answers: list[Answer]) -> None:
    print(f"\n{sentence} ___  [{decent_answers(answers)} decent answers]")
    if warnings := problems(mass, answers):
        print("  WEAK:    " + ", ".join(warnings))
    print("  top:     " + ", ".join(f"{a.word} {a.prob:.0%}" for a in answers[:8]))
    print("  jackpot: " + ", ".join(jackpot_candidates(answers)))


def prompt(sentence: str, intro: str | None) -> str:
    """What the model reads. The page shows the intro too, so nothing is hidden."""
    return f"{intro}\n\n{sentence}" if intro else sentence


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("theme", type=Path, help="theme file (.toml)")
    parser.add_argument("--preview", action="store_true", help="show answers, write nothing")
    parser.add_argument("--quick", action="store_true", help="faster preview, for drafts")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    theme = tomllib.loads(args.theme.read_text("utf-8"))
    language = theme.get("language", "en")
    intro = theme.get("intro")  # a line the model reads before every sentence
    if args.quick and not args.preview:
        parser.error("--quick is only for --preview")
    ranker = CachedRanker(theme["model"], QUICK_SEARCH if args.quick else SEARCH)
    rounds = []
    for entry in theme["sentence"]:
        stem, endings = split_choice(entry["text"])
        text = stem + "/".join(endings)  # what the page shows before the blank
        if endings:
            chances = ranker.endings_probs(prompt(stem, intro), endings)
            ranked = [ranker.rank(prompt(stem + ending, intro)) for ending in endings]
            words, mass, which = combine([(p, *r) for p, r in zip(chances, ranked)])
        else:
            words, mass = ranker.rank(prompt(text, intro))
        answers = clean(words, language, genders=bool(endings))
        if args.preview:
            preview(text, mass, answers)
            continue
        if warnings := problems(mass, answers):
            print(f"Weak: {text} ___ ({', '.join(warnings)})")
        data = {
            "sentence": text,
            "jackpot": choose_jackpot(text, entry.get("jackpot"), answers, language),
            "answers": [[a.word, list(a.forms), round(a.prob, 10)] for a in answers],
        }
        if endings:  # so the page can finish the sentence with each word's own article
            data |= {"stem": stem, "endings": endings}
            data["which"] = [which[a.word] for a in answers]
        rounds.append(data)
    if args.preview:
        return

    out = PUZZLES / language / f"{args.theme.stem}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    puzzle = {
        "theme": theme["name"],
        "model": theme["model_name"],
        "language": language,
        "fillers": fillers(language),
        "rounds": rounds,
    }
    if intro:
        puzzle["intro"] = intro
    out.write_text(json.dumps(puzzle, ensure_ascii=False, separators=(",", ":")), "utf-8")
    print(f"Saved {len(rounds)} rounds to {out}")


if __name__ == "__main__":
    main()
