import pytest

from game import Answer
from languages import feminines
from make_puzzle import choose_jackpot, clean, combine, problems, prompt, split_choice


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


def test_split_choice():
    assert split_choice("Il cache {un/une}") == ("Il cache ", ["un", "une"])
    assert split_choice("Il parle d'{un/une}") == ("Il parle d'", ["un", "une"])
    assert split_choice("Il cache des") == ("Il cache des", [])


def test_a_word_is_as_likely_as_its_article_times_the_word_after_it():
    un = (0.6, [("chat", 0.5), ("élève", 0.5)], 0.2)
    une = (0.2, [("vache", 0.75), ("élève", 0.25)], 0.2)
    words, mass, which = combine([un, une])
    assert dict(words) == pytest.approx({"chat": 0.375, "élève": 0.4375, "vache": 0.1875})
    assert mass == pytest.approx(0.2)
    assert which == {"chat": 0, "élève": 0, "vache": 1}


def test_the_article_shown_is_the_one_that_fits_the_word():
    _, _, which = combine([(0.9, [("hyène", 0.1)], 0.2), (0.1, [("hyène", 0.4)], 0.2)])
    assert which == {"hyène": 1}


def test_both_genders_of_a_noun_are_one_answer_only_where_both_fit():
    words = [("rivale", 0.4), ("rival", 0.3), ("porte", 0.2), ("port", 0.1)]
    both = clean(words, "fr", genders=True)
    assert [(a.word, round(a.prob, 2)) for a in both] == [("rivale", 0.7), ("porte", 0.2), ("port", 0.1)]
    assert {"rival", "rivale", "rivales", "rivaux"} <= set(both[0].forms)
    assert len(clean(words, "fr")) == 4


def test_the_other_gender_counts_even_if_the_model_never_said_it():
    (answer,) = clean([("sorcière", 1.0)], "fr", genders=True)
    assert {"sorcier", "sorciers", "sorciere", "sorcieres"} <= set(answer.forms)
    (answer,) = clean([("voisins", 1.0)], "fr", genders=True)
    assert set(answer.forms) == {"voisin", "voisins", "voisine", "voisines"}


def test_pairs_leave_out_things_and_words_that_only_differ_by_an_accent():
    known = feminines()
    assert (known["rivale"], known["mariee"], known["lionne"]) == ("rival", "marie", "lion")
    assert not {"pommee", "droguee", "limousine", "vue", "marine", "porte"} & known.keys()
