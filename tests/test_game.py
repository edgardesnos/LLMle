import pytest

from game import (
    Answer,
    add_inflections,
    edit_distance,
    match,
    merge_forms,
    points_for,
    tier_for,
)
from languages import is_word, normalise, pack, unpack

ANSWERS = add_inflections(merge_forms(
    [("animals", 0.19), ("lions", 0.13), ("lion", 0.13), ("bear", 0.05), ("mistletoe", 0.02),
     ("beach", 0.01), ("Joe", 0.01), ("co-worker", 0.01), ("coworker", 0.02), ("café", 0.01)]
))  # fmt: skip


def word_for(typed):
    guess = match(typed, ANSWERS)
    return None if guess.index is None else ANSWERS[guess.index].word


def test_merging_can_change_the_winner():
    assert ANSWERS[0].word in ("lion", "lions")
    assert ANSWERS[0].prob == pytest.approx(0.26)


def test_unrelated_words_stay_apart():
    words = [("new", 0.2), ("news", 0.1), ("glass", 0.1), ("glasses", 0.1), ("dress", 0.1)]
    assert len(merge_forms(words)) == 5


@pytest.mark.parametrize(
    ("typed", "expected"),
    [
        ("LION", "lions"),
        ("bears", "bear"),  # plural that isn't in the list itself
        ("animal", "animals"),
        ("mistltoe", "mistletoe"),
        ("mistletoe ", "mistletoe"),
        ("joe", "Joe"),
        ("co worker".replace(" ", "-"), "coworker"),
        ("cafe", "café"),
        ("ebach", "beach"),  # first two letters swapped
    ],
)
def test_accepts(typed, expected):
    assert word_for(typed) == expected


def groups(*words):
    """The forms joined together, for words listed from most to least likely."""
    merged = merge_forms([(word, 1 / n) for n, word in enumerate(words, 2)])
    return {frozenset(answer.forms) for answer in merged if len(answer.forms) > 1}


@pytest.mark.parametrize(
    ("words", "joined"),
    [
        (["bus", "buses"], {"bus", "buses"}),
        (["lens", "lenses"], {"lens", "lenses"}),
        (["shelf", "shelves"], {"shelf", "shelves"}),
        (["housewife", "housewives"], {"housewife", "housewives"}),
        (["groomsmen", "groomsman"], {"groomsmen", "groomsman"}),
        (["person", "people", "peoples"], {"person", "people", "peoples"}),
        (["café", "cave", "caves"], {"cave", "caves"}),
        (["live", "life", "lives"], {"live", "lives"}),  # the likelier singular wins
        (["life", "live", "lives"], {"life", "lives"}),
    ],
)
def test_joins_forms(words, joined):
    assert groups(*words) == {frozenset(joined)}


@pytest.mark.parametrize(
    "words", [["safe", "saves"], ["belief", "believes"], ["tea", "teases"], ["teas", "tease"]]
)
def test_does_not_join(words):
    assert not groups(*words)


@pytest.mark.parametrize("typed", ["boar", "loin", "peach", "teach"])
def test_real_words_are_never_corrected(typed):
    guess = match(typed, ANSWERS)
    assert guess.index is None
    assert guess.understood


@pytest.mark.parametrize("typed", ["", "bogo", "bono", "xqzt", "bea"])
def test_vague_strings_do_not_score(typed):
    assert match(typed, ANSWERS).index is None


def test_ambiguous_typo_is_rejected():
    answers = [Answer("beach", ("beach",), 0.5), Answer("beech", ("beech",), 0.1)]
    guess = match("bexch", answers)
    assert guess.index is None
    assert not guess.understood


def test_accented_words_are_words():
    guess = match("café", [Answer("cake", ("cake",), 0.5)])
    assert guess.index is None
    assert guess.understood


# Real puzzles have hundreds of answers, most of them worth a point or two.
LONG_LIST = merge_forms(
    [("night", 0.4), ("song", 0.3), ("baby", 0.1), ("friend", 0.05)]
    + [(word, 0.0001) for word in ("nigh", "ninth", "son", "sign", "boo", "pelican", "Bono")]
)
PELICAN = next(i for i, a in enumerate(LONG_LIST) if a.word == "pelican")


@pytest.mark.parametrize(
    ("typed", "expected"),
    [("nigth", "night"), ("sogn", "song"), ("songg", "song"), ("nigh", "nigh"), ("bono", "Bono")],
)
def test_unlikely_answers_do_not_block_typo_correction(typed, expected):
    index = match(typed, LONG_LIST).index
    assert index is not None and LONG_LIST[index].word == expected


@pytest.mark.parametrize("typed", ["bogo", "baba", "sonk", "friendxx", "pelicna"])
def test_vague_strings_do_not_score_in_a_long_list(typed):
    guess = match(typed, LONG_LIST)
    assert guess.index is None
    assert not guess.understood


def test_misspelled_jackpot_counts():
    assert match("pelicna", LONG_LIST, jackpot=PELICAN).index == PELICAN


def test_points():
    assert points_for(0, 0.576, 0.576) == 100
    assert points_for(1, 0.285, 0.576) == 70
    assert points_for(1, 0.5759, 0.576) == 99  # only the top answer gets 100


def test_tiers():
    assert [tier_for(p).name for p in (100, 99, 32, 14, 1, 0)] == [
        "Bullseye", "Great", "Good", "Close", "Long shot", "Miss"
    ]  # fmt: skip


def test_edit_distance():
    assert edit_distance("beach", "ebach") == 1
    assert edit_distance("beach", "beach") == 0
    assert edit_distance("", "abc") == 3


def test_dictionary():
    assert is_word("boar")
    assert is_word("joe")
    assert not is_word("frien")
    assert is_word("café")
    assert is_word("t-shirt")
    assert is_word("x-ray")
    assert is_word("ex-boyfriend")


def test_words_the_dictionaries_lack():
    for word in ["ramen", "pickaxe", "jetpacks", "TikTok"]:
        assert is_word(word)
    for word in ["Batman", "cacahouètes", "chatbot"]:
        assert is_word(word, "fr")
    assert not is_word("goverment")  # misspellings are still corrected


@pytest.mark.parametrize(
    "answer, typed, language",
    [("raccoon", "racoon", "en"), ("barbecue", "barbeque", "en"), ("jet-pack", "jetpacks", "en"),
     ("cacahuète", "cacahouètes", "fr")],
)  # fmt: skip
def test_second_spellings_count(answer, typed, language):
    answers = add_inflections(merge_forms([("chaise", 0.5), (answer, 0.4)], language), language)
    assert match(typed, answers, language=language).index == 1


def french_groups(*words):
    merged = merge_forms([(word, 1 / n) for n, word in enumerate(words, 2)], "fr")
    return {frozenset(answer.forms) for answer in merged if len(answer.forms) > 1}


@pytest.mark.parametrize(
    "words",
    [
        ["cheval", "chevaux"],
        ["travail", "travaux"],
        ["chapeau", "chapeaux"],
        ["tuyau", "tuyaux"],
        ["bijou", "bijoux"],
        ["jeu", "jeux"],
        ["chat", "chats"],
        ["fiancé", "fiancés"],
    ],
)
def test_joins_french_forms(words):
    assert french_groups(*words) == {frozenset(normalise(w, "fr") for w in words)}


@pytest.mark.parametrize("words", [["fils", "fil"], ["souris", "souri"], ["ours", "our"]])
def test_does_not_join_french(words):
    assert not french_groups(*words)


def test_french_typing():
    answers = add_inflections(merge_forms([("cœur", 0.4), ("éléphant", 0.3)], "fr"), "fr")
    for typed, index in [("coeur", 0), ("le-coeur", None), ("l'éléphant", 1), ("elephnt", 1),
                         ("éléphants", 1), ("oiseau", None)]:  # fmt: skip
        assert match(typed, answers, language="fr").index == index
    assert is_word("aujourd'hui", "fr")
    assert not is_word("bogo", "fr")


def test_word_list_packing():
    words = ["camp", "camper", "camping", "chat"]
    assert unpack(pack(words)) == words
