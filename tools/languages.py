"""What the game knows about each language: real words, plurals and spelling.

Only this file has grammar in it. Puzzles list every accepted form of an answer,
so whatever plays them (terminal or web page) needs no language rules.
"""

import re
import unicodedata
from functools import cache
from os.path import commonprefix
from pathlib import Path

WORDS = Path(__file__).parents[1] / "web" / "words"  # made by make_words.py

FEMININES = Path(__file__).parents[1] / "data" / "feminines.txt"  # also made by make_words.py

# French short forms: "l'amour" and "amour" are the same answer.
# web/rules.js has a copy of this; a test checks that they agree.
ELISION = re.compile(r"^(?:l|d|j|m|t|s|n|c|qu|jusqu|lorsqu|puisqu|quoiqu)'(?=.)")

# Words that can't really finish a sentence, or only finish a different one. Also words
# that point at someone unnamed, such as "them": nobody would guess those. "Everything",
# "nothing" and "himself" stay, because they can be a real answer, even a funny one.
NOT_ENDINGS = {
    "en": set(
        """a an the my your our their and or of to what who whom which very because
        it this that these those for at from with as than if into onto but
        mr mrs ms dr st jr sr prof dept inc ltd vs etc
        i me you he him she her his its we us they them yours hers ours theirs whose
        someone somebody something anyone anybody anything
        one ones own other others another such same each few any many much
        most some both either neither less""".split()
    ),
    # Not "son", "ton", "car" or "or": they are also nouns.
    "fr": set(
        """le la les un une des du de mon ma mes ta tes sa ses notre nos votre vos
        leur leurs ce cet cette ces et ou que qui dont mais ni si a au aux en dans par
        pour avec sans chez entre ca cela ceci celui celle ceux celles y je tu il
        elle on ils se ne tres trop plus comme quand
        elles quel quelle quels quelles quelque quelques chaque aucun aucune selon malgre
        mme mlle mr dr st ste etc
        moi toi lui me te nous vous eux soi quelqu'un quelqu'une autre autres tel telle tels telles
        plusieurs certains certaines chacun chacune
        mien mienne miens miennes tien tienne tiens tiennes sien sienne siens siennes
        lequel laquelle lesquels lesquelles celuici celleci ceuxci cellesci celuila cellela
        ceuxla cellesla""".split()
    ),
}
# Without its accent, each of these is a small word. With it, it's a noun: corn, die, dice.
ACCENTED_NOUNS = {"maïs", "dé", "dés"}


def is_filler(word: str, language: str = "en") -> bool:
    return word.lower() not in ACCENTED_NOUNS and normalise(word, language) in NOT_ENDINGS[language]


def fillers(language: str) -> list[str]:
    """Small words the browser refuses. It doesn't get the ones that may be a noun."""
    return sorted(NOT_ENDINGS[language] - {normalise(noun) for noun in ACCENTED_NOUNS})


def strip_accents(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.replace("œ", "oe").replace("æ", "ae"))
    return "".join(c for c in text if not unicodedata.combining(c))


def normalise(word: str, language: str = "en") -> str:
    """Ignore case, accents and hyphens: "Co-worker" and "coworker" are the same."""
    text = strip_accents(word.strip().lower().replace("’", "'")).replace("-", "")
    return ELISION.sub("", text) if language == "fr" else text


@cache
def words(language: str) -> frozenset[str]:
    """Every real word, normalised."""
    return frozenset(unpack((WORDS / f"{language}.txt").read_text("utf-8")))


# Each line holds how many letters a word shares with the one before, as one
# character, then the rest: "0camp", "4er". It makes the French list 4x smaller.
SHARED = "0123456789abcdefghijklmnopqrstuvwxyz"


def pack(sorted_words: list[str]) -> str:
    lines, previous = [], ""
    for word in sorted_words:
        shared = min(len(commonprefix([previous, word])), len(SHARED) - 1)
        lines.append(SHARED[shared] + word[shared:])
        previous = word
    return "\n".join(lines)


def unpack(text: str) -> list[str]:
    found, previous = [], ""
    for line in text.split("\n"):
        previous = previous[: SHARED.index(line[0])] + line[1:]
        found.append(previous)
    return found


def is_word(word: str, language: str = "en") -> bool:
    known = words(language)
    if normalise(word, language) in known:
        return True
    # "ex-boyfriend" and "x-ray" aren't listed, but their parts are real.
    first, *rest = [normalise(part, language) for part in word.split("-")]
    return bool(rest) and (len(first) == 1 or first in known) and all(p in known for p in rest)


def singulars(word: str, language: str = "en") -> set[str]:
    """Possible singulars of a normalised word. Some guesses won't be real words,
    so only use them to compare against words that are known to exist."""
    found = {"en": _english_singulars, "fr": _french_singulars}[language](word)
    return {s for s in found if len(s) >= 3}


@cache
def plurals(language: str) -> dict[str, list[str]]:
    """The other direction: real words that each singular could turn into."""
    found: dict[str, list[str]] = {}
    for word in sorted(words(language)):
        for singular in singulars(word, language):
            found.setdefault(singular, []).append(word)
    return found


ENGLISH_IRREGULAR = {
    "men": "man",
    "women": "woman",
    "children": "child",
    "people": "person",
    "feet": "foot",
    "teeth": "tooth",
    "geese": "goose",
    "mice": "mouse",
}
# British spellings count as the same word as the American ones the models prefer.
BRITISH = {
    "grey": "gray",
    "mould": "mold",
    "mouldy": "moldy",
    "moustache": "mustache",
    "mum": "mom",
    "pyjamas": "pajamas",
    "pyjama": "pajama",
    "doughnut": "donut",
    "aeroplane": "airplane",
    "jewellery": "jewelry",
    "sulphur": "sulfur",
    "tyre": "tire",
    "plough": "plow",
    "sceptic": "skeptic",
    "defence": "defense",
    "offence": "offense",
    "licence": "license",
    # Not British, but also second spellings.
    "barbeque": "barbecue",
    "bandana": "bandanna",
    "camomile": "chamomile",
    "cypher": "cipher",
    "grandad": "granddad",
    "guerilla": "guerrilla",
    "jailor": "jailer",
    "mezcal": "mescal",
    "racoon": "raccoon",
    "teepee": "tepee",
    "verandah": "veranda",
    "yoghurt": "yogurt",
}
BRITISH_ENDINGS = [
    (re.compile(r"(?<=\w\w)our(?=s?$|ed$|ing$|ite|ful|less|hood)"), "or"),  # colour, neighbour
    (re.compile(r"(?<=\w\w)([tb])re(?=s?$)"), r"\1er"),  # theatre, fibre
    (re.compile(r"(?<=\w\w\w)is(?=e[sd]?$|ing$|ation)"), "iz"),  # organise
    (re.compile(r"ys(?=e[sd]?$|ing$)"), "yz"),  # analyse
    (re.compile(r"ogue(?=s?$)"), "og"),  # catalogue
    # traveller, but not filler: the word before the ending needs two syllables
    (re.compile(r"([aeiou][^aeiou]+[aeiou])ll(?=ed$|ing$|er$|ers$)"), r"\1l"),
]


def _american(word: str) -> set[str]:
    """The American spelling, if this word is a British one."""
    if word in BRITISH:
        return {BRITISH[word]}
    if word.endswith("s") and word[:-1] in BRITISH:  # racoons
        return {BRITISH[word[:-1]] + "s"}
    if word in ("timbre", "outre"):  # not timber, outer
        return set()
    return ({pattern.sub(new, word) for pattern, new in BRITISH_ENDINGS} - {word}) & words("en")
# Listed because most "-ves" words don't work this way: caves/cave, saves/save.
F_NOUNS = """calf dwarf elf half hoof knife leaf life loaf scarf self sheaf shelf thief
wharf wife wolf""".split()
F_PLURALS = {noun.removesuffix("e").removesuffix("f") + "ves": noun for noun in F_NOUNS}
# Look like plurals of another word but mean something else.
ENGLISH_NOT_PLURALS = {"news", "goods", "glasses", "customs", "does", "lens", "pants", "yes"}


def _english_singulars(word: str) -> set[str]:
    if american := _american(word):
        return american.union(*map(_english_singulars, american))  # neighbours, neighbor
    if word in ENGLISH_IRREGULAR:
        return {ENGLISH_IRREGULAR[word]}
    if len(word) > 5 and word.endswith("men"):  # groomsmen
        return {word[:-3] + "man"}
    if word.endswith("children"):  # grandchildren
        return {word[:-3]}
    if word in ENGLISH_NOT_PLURALS or not word.endswith("s") or word.endswith("ss"):
        return set()
    found = {word[:-1]}
    if word.endswith("ies"):
        found.add(word[:-3] + "y")
    for plural, noun in F_PLURALS.items():
        if word.endswith(plural):  # also bookshelves, housewives
            found.add(word.removesuffix(plural) + noun)
    if word.endswith(("ches", "shes", "sses", "xes", "zes", "oes")):
        found.add(word[:-2])
    elif word.endswith("ses") and word[:-1] not in words("en"):
        found.add(word[:-2])  # buses, but not teases, which would give "teas"
    return found


@cache
def feminines() -> dict[str, str]:
    """French feminine forms and their masculine, normalised: "voisine" gives "voisin"."""
    return dict(line.split(" ") for line in FEMININES.read_text("utf-8").split("\n"))


@cache
def masculines() -> dict[str, list[str]]:
    """The other direction: "voisin" gives "voisine" and "voisines"."""
    found: dict[str, list[str]] = {}
    for feminine, masculine in feminines().items():
        found.setdefault(masculine, []).append(feminine)
    return found


def other_genders(form: str) -> set[str]:
    """French forms of the same noun in the other gender, normalised."""
    masculine = feminines().get(form)
    return {masculine} if masculine else set(masculines().get(form, ()))


FRENCH_IRREGULAR = {
    "yeux": "oeil",
    "cieux": "ciel",
    "messieurs": "monsieur",
    "mesdames": "madame",
    "mesdemoiselles": "mademoiselle",
    # Second spellings, not plurals
    "cacahouete": "cacahuete",
    "cacahouetes": "cacahuete",
    "mcdo": "macdo",
    "mcdos": "macdo",
    "streamer": "streameur",
    "streamers": "streameur",
    "youtuber": "youtubeur",
    "youtubers": "youtubeur",
}
AIL_NOUNS = {"trav", "cor", "vitr", "em", "b", "soupir", "vent"}  # travail, corail, bail
# Losing the last letter gives an unrelated word: "bras" (arm), "bra".
FRENCH_NOT_PLURALS = set(
    """fils mars bras pas fois mois bois temps corps cours cas vers tas jus plus dos avis
    ours fonds poids lis mets sens gens souris paris permis pris mis assis sous dans sans
    tous marais palais gris mais pois trois discours concours parcours secours univers las
    gras os as bis lys puis mieux deux faux doux roux vieux creux ris abus refus us
    vis pus tors divers tapis vernis congres frais revers pres apres heros taux houx
    venus tracas embarras lilas suis luis fuis nuis couscous""".split()
)


def _french_singulars(word: str) -> set[str]:
    if word in FRENCH_IRREGULAR:
        return {FRENCH_IRREGULAR[word]}
    if word in FRENCH_NOT_PLURALS or word.endswith("ss"):
        return set()
    if word.endswith("s"):
        return {word[:-1]}
    if word.endswith("eaux"):
        return {word[:-1]}
    if word.endswith("aux"):  # chevaux, travaux, tuyaux
        stem = word[:-3]
        return {stem + ("ail" if stem in AIL_NOUNS else "al"), word[:-1]}
    if word.endswith(("eux", "oux")):  # jeux, bijoux
        return {word[:-1]}
    return set()
