import pytest

from game import Answer
from make_puzzle import choose_jackpot, clean, problems, prompt


def test_clean_keeps_accented_words_and_drops_junk():
    words = [("cake", 0.5), ("the", 0.2), ("café", 0.005), ("frien", 0.005)]
    assert [answer.word for answer in clean(words)] == ["cake", "café"]


def test_clean_drops_words_that_point_at_someone_unnamed():
    english = clean([("them", 0.5), ("everything", 0.3), ("himself", 0.2)])
    assert [a.word for a in english] == ["everything", "himself"]
    french = clean([("eux", 0.5), ("autre", 0.3), ("personne", 0.2)], "fr")
    assert [a.word for a in french] == ["personne"]


def test_accents_tell_nouns_from_small_words():
    answers = clean([("maïs", 0.5), ("mais", 0.3), ("dés", 0.1), ("des", 0.1)], "fr")
    assert [a.word for a in answers] == ["maïs", "dés"]


def test_clean_rescales_what_is_left():
    answers = clean([("it", 0.5), ("cake", 0.3), ("pie", 0.2)])
    assert [answer.prob for answer in answers] == pytest.approx([0.6, 0.4])


def test_clean_copes_with_nothing_left():
    assert clean([("the", 0.5), ("a", 0.3)]) == []


def test_misspelled_jackpot_in_a_theme_is_refused():
    words = ["apple"] + [f"word{chr(97 + n)}" for n in range(20)] + ["pelican"]
    answers = [Answer(word, (word,), 0.1) for word in words]
    assert choose_jackpot("A", "pelican", answers) == 21
    with pytest.raises(SystemExit):
        choose_jackpot("A", "pelicna", answers)


def test_problems_flags_obvious_and_narrow_sentences():
    varied = [Answer(f"word{n}", (f"word{n}",), 0.03) for n in range(30)]
    obvious = [Answer("last", ("last",), 0.8), Answer("first", ("first",), 0.1)]
    assert problems(0.5, varied) == []
    assert len(problems(0.5, obvious)) == 3
    assert problems(0.01, varied) == ["rarely ends in one word"]
    assert problems(0.5, []) == ["only 0 decent answers"]


def test_model_reads_the_intro_only_if_there_is_one():
    assert prompt("The bed was full of", None) == "The bed was full of"
    assert prompt("The bed was full of", "A bad hotel.") == "A bad hotel.\n\nThe bed was full of"
