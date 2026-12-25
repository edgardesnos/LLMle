"""Write the list of real words the game knows in each language.

    uv run tools/make_words.py

The game needs it to tell a real word that missed from a typing mistake. The
sources are spelling dictionaries, which store stems plus rules for endings, so
this spells out every form and saves them in web/words/. It also lists which French
words are the feminine of another, such as "voisine" and "voisin", in data/feminines.txt.
"""

from pathlib import Path

import spylls.hunspell
from spylls.hunspell import Dictionary

from languages import BRITISH, FEMININES, WORDS, normalise, pack, singulars, words

DICTIONARIES = Path(__file__).parents[1] / "data" / "dictionaries"
SOURCES = {
    "en": [
        Path(spylls.hunspell.__file__).parent / "data" / "en" / "en_US",
        DICTIONARIES / "en_GB" / "en_GB",
    ],
    "fr": [DICTIONARIES / "fr" / "fr"],
}


# Things, not women: the dictionary files them with a masculine that means something else.
NOT_FEMININES = set(
    """agrafeuse aubaine baie baladeuse balayeuse baleiniere barbotine basse berceuse betonniere
    betonneuse bonne boulette boutonniere cafetiere calculatrice capitale carriere centrale
    centrifugeuse chartreuse chevaliere chorale commune conduite cordee coulee courante couverte
    couveuse dechiqueteuse droite eolienne excavatrice fondue foreuse fraiseuse friteuse fumee garconniere glaciere gourde grenadine guepiere
    imprimeuse jambiere jumelles laveuse lessiveuse lezarde limousine liseuse locomotrice loupiote mandarine
    matelote meuleuse miniere mitrailleuse moissonneuse motrice mutuelle nouvelle onduleuse paire
    pelerine pelleteuse perceuse photocopieuse plaine planche plane plante plate poiree poivriere
    ponceuse portiere poudreuse poulaine poulette ronde sabliere saline sauciere secheuse soupiere
    souriciere sousmarine sucriere tabatiere theiere tondeuse tourterelle tractrice trancheuse traverse
    tronconneuse veilleuse verriere visseuse vue""".split()
)
# Real pairs that the dictionary keeps apart, or that feminine_pairs() skips.
MORE_FEMININES = {
    "compagne": "compagnon", "copine": "copain", "divorcee": "divorce", "duchesse": "duc",
    "ecossaise": "ecossais", "heroine": "heros", "hotesse": "hote", "invitee": "invite", "lionne": "lion", "louve": "loup", "mariee": "marie", "naufragee": "naufrage", "pecheuse": "pecheur",
    "renarde": "renard", "traitresse": "traitre",
}  # fmt: skip


def with_suffixes(word: str, flags: set[str], rules: dict, depth: int = 2) -> dict[str, bool]:
    """Forms of a word, and whether each may also take a prefix."""
    forms = {}
    for flag in flags & rules.keys():
        for rule in rules[flag]:
            if word.endswith(rule.strip) and rule.cond_regexp.search(word):
                form = word.removesuffix(rule.strip) + rule.add
                forms[form] = rule.crossproduct or forms.get(form, False)
                if depth > 1 and rule.flags:
                    forms |= with_suffixes(form, rule.flags, rules, depth - 1)
    return forms


def spell_out(source: Path) -> set[str]:
    dictionary = Dictionary.from_files(str(source))
    rules = dictionary.aff
    forms = set()
    for entry in dictionary.dic.words:
        suffixed = with_suffixes(entry.stem, entry.flags, rules.SFX)
        forms.update(suffixed)
        if rules.NEEDAFFIX not in entry.flags:
            forms.add(entry.stem)
        can_take_prefix = [entry.stem] + [form for form, allowed in suffixed.items() if allowed]
        for flag in entry.flags & rules.PFX.keys():
            for rule in rules.PFX[flag]:
                if "'" in rule.add:
                    continue  # French l' and d', which normalise() removes
                for form in can_take_prefix:
                    if form.startswith(rule.strip) and rule.cond_regexp.search(form):
                        prefixed = rule.add + form.removeprefix(rule.strip)
                        forms.add(prefixed)
                        forms.update(with_suffixes(prefixed, rule.flags, rules.SFX))
    return forms


def feminine_pairs(source: Path) -> dict[str, str]:
    """Each feminine noun form and its masculine: "voisine" and "voisines" give "voisin".

    The dictionary lists both under one entry, with a flag starting with F or W. A
    feminine with an entry of its own is another word: "marine" isn't a female "marin".
    """
    dictionary = Dictionary.from_files(str(source))
    entries = [(entry.stem, entry.flags) for entry in dictionary.dic.words]
    stems: dict[str, set[str]] = {}
    for stem, _ in entries:
        stems.setdefault(normalise(stem, "fr"), set()).add(stem.lower())
    pairs, unclear = {}, set()
    for stem, flags in entries:
        masculine = normalise(stem, "fr")
        # Accents are ignored in the game, so "pommé" can't be told from "pomme".
        if len(stems[masculine]) > 1 or singulars(masculine, "fr") & words("fr"):
            continue
        gendered = {flag for flag in flags if flag[0] in "FW"}
        for form in with_suffixes(stem, gendered, dictionary.aff.SFX):
            feminine = normalise(form, "fr")
            singular = feminine.removesuffix("s")
            if not singular.endswith("e") or singular in stems or not is_usable(feminine):
                continue
            if singular in NOT_FEMININES or feminine in NOT_FEMININES:
                continue
            if pairs.setdefault(feminine, masculine) != masculine:
                unclear.add(feminine)
    for feminine, masculine in MORE_FEMININES.items():
        pairs[feminine] = pairs[feminine + "s"] = masculine
    return {f: m for f, m in pairs.items() if f not in unclear and m not in pairs}


def is_usable(word: str) -> bool:
    letters = word.replace("'", "")
    return len(word) > 1 and letters.isalpha() and "'s" not in word and not word.endswith("'")


def main() -> None:
    WORDS.mkdir(parents=True, exist_ok=True)
    for language in SOURCES:
        forms = set().union(*(spell_out(source) for source in SOURCES[language]))
        if language == "en":
            forms |= BRITISH.keys() | set(BRITISH.values())  # "donut" isn't in either
        words = sorted(filter(is_usable, {normalise(form, language) for form in forms}))
        (WORDS / f"{language}.txt").write_bytes(pack(words).encode())
        print(f"{language}: {len(words)} words")
    pairs = feminine_pairs(SOURCES["fr"][0])
    lines = [f"{feminine} {masculine}" for feminine, masculine in sorted(pairs.items())]
    FEMININES.write_bytes("\n".join(lines).encode())
    print(f"fr: {len(pairs)} feminine forms")


if __name__ == "__main__":
    main()
