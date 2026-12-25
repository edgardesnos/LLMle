"""Game rules: which words count as the same answer, typo handling and points.

The web page has its own copy of match(), points_for() and tier_for() in
web/rules.js. Change both together: tests/test_web_rules.py checks they agree.
"""

import math
from collections.abc import Iterable
from dataclasses import dataclass, replace

from languages import feminines, is_word, normalise, other_genders, plurals, singulars, words

JACKPOT_POINTS = 150
# Typos are only corrected towards answers worth at least this much. With hundreds
# of answers per sentence, almost any short string is close to an unlikely one.
MIN_TYPO_POINTS = 5

@dataclass(frozen=True)
class Answer:
    word: str  # the form the model prefers, for display
    forms: tuple[str, ...]  # every form that counts, normalised
    prob: float


@dataclass(frozen=True)
class Tier:
    name: str
    square: str
    min_points: int


JACKPOT = Tier("JACKPOT", "💎", JACKPOT_POINTS)
BULLSEYE = Tier("Bullseye", "🎯", 100)
MISS = Tier("Miss", "⬛", 0)
TIERS = [
    BULLSEYE,
    Tier("Great", "🟩", 55),
    Tier("Good", "🟨", 32),
    Tier("Close", "🟧", 14),
    Tier("Long shot", "🟥", 1),
    MISS,
]


def merge_forms(
    ranking: Iterable[tuple[str, float]], language: str = "en", genders: bool = False
) -> list[Answer]:
    """Join singular, plural and hyphenated forms, most likely answer first.

    Without this, "lion" and "lions" split their points and can both lose to a
    word the model likes less. `genders` also joins "rival" and "rivale", for French
    sentences that can end in either.
    """
    pairs = feminines() if genders else {}
    ranking = [(word, normalise(word, language), prob) for word, prob in ranking]
    known: dict[str, float] = {}
    for _, form, prob in ranking:
        known[form] = known.get(form, 0.0) + prob
    groups: dict[str, list[tuple[str, str, float]]] = {}
    for word, form, prob in ranking:
        # "lives" could be "life" or "live": take the likelier. Repeat for chains
        # such as peoples, people, person.
        key = form
        while options := (singulars(key, language) | {pairs.get(key)}) & known.keys():
            key = max(options, key=lambda option: (known[option], option))
        groups.setdefault(key, []).append((word, form, prob))
    answers = []
    for group in groups.values():
        best = max(group, key=lambda item: item[2])[0]
        forms = tuple(sorted({form for _, form, _ in group}))
        answers.append(Answer(best, forms, sum(prob for _, _, prob in group)))
    return sorted(answers, key=lambda a: a.prob, reverse=True)


def add_inflections(
    answers: list[Answer], language: str = "en", genders: bool = False
) -> list[Answer]:
    """Accept a singular, plural or other gender that the model itself didn't come up with.

    A form that fits two answers goes to the likelier one.
    """
    taken = {form for answer in answers for form in answer.forms}
    completed = []
    for answer in answers:
        extra = set()
        forms = set(answer.forms)
        if genders:  # first the other gender, so that it gets its plural below
            for form in answer.forms:
                forms |= singulars(form, language) & words(language)
            forms |= set().union(*map(other_genders, forms))
            extra = forms - set(answer.forms)
        for form in forms:
            extra |= set(plurals(language).get(form, ()))
            extra |= singulars(form, language) & words(language)
        extra -= taken
        taken |= extra
        completed.append(replace(answer, forms=tuple(sorted({*answer.forms, *extra}))))
    return completed


def points_for(rank: int, prob: float, top_prob: float) -> int:
    """100 for the top answer (rank 0), less the further a word falls behind it."""
    if rank == 0:
        return 100
    return min(99, round(100 * math.sqrt(prob / top_prob)))


def tier_for(points: int) -> Tier:
    return next(tier for tier in TIERS if points >= tier.min_points)


def edit_distance(a: str, b: str) -> int:
    """Edits between two words, counting two swapped letters as one."""
    rows = [list(range(len(b) + 1))]
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            cost = min(rows[-1][j] + 1, row[-1] + 1, rows[-1][j - 1] + (x != y))
            if i > 1 and j > 1 and x == b[j - 2] and a[i - 2] == y:
                cost = min(cost, rows[-2][j - 2] + 1)
            row.append(cost)
        rows.append(row)
    return rows[-1][-1]


def typo_limit(length: int) -> int:
    if length < 4:
        return 0
    return 1 if length < 8 else 2


@dataclass(frozen=True)
class Guess:
    """What the player's text was understood as."""

    typed: str
    index: int | None = None  # position in the answers, None if not among them
    corrected: bool = False
    understood: bool = True  # False: not a word we know, so let them try again


def typo_distance(text: str, form: str) -> int | None:
    """Edits needed to turn `text` into `form`, or None if that is too much."""
    shorter = min(len(text), len(form))
    limit = typo_limit(shorter)
    same_start = form[0] == text[0] or form[:2] == text[1::-1]
    if not same_start or abs(len(form) - len(text)) > limit:
        return None
    # A wrong letter in a four-letter word leaves too little to go on: "baba"
    # could be "baby" or "bath". Swapped, missing and extra letters are fine.
    if shorter == 4 and len(text) == len(form) and sorted(text) != sorted(form):
        return None
    distance = edit_distance(text, form)
    return distance if distance <= limit else None


def match(
    typed: str,
    answers: list[Answer],
    jackpot: int | None = None,
    language: str = "en",
) -> Guess:
    """Find the answer a player meant.

    A real word is never "corrected" into a different one, and a misspelling that
    is equally close to two answers is rejected, so a vague string can't score.
    Unlikely answers need the right spelling, except the jackpot.
    """
    text = normalise(typed, language)
    if not text:
        return Guess(typed, understood=False)

    for i, answer in enumerate(answers):
        if text in answer.forms:
            return Guess(typed, i)

    if is_word(typed, language):
        return Guess(typed)

    close: dict[int, int] = {}
    for i, answer in enumerate(answers):
        if i != jackpot and points_for(i, answer.prob, answers[0].prob) < MIN_TYPO_POINTS:
            continue
        distances = [d for form in answer.forms if (d := typo_distance(text, form)) is not None]
        if distances:
            close[i] = min(distances)
    if close:
        nearest = min(close.values())
        candidates = [i for i, distance in close.items() if distance == nearest]
        if len(candidates) == 1:
            return Guess(typed, candidates[0], corrected=True)
    return Guess(typed, understood=False)
