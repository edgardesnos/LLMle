"""Write the list of real words the game knows in each language.

    uv run make_words.py

The game needs it to tell a real word that missed from a typing mistake. The
sources are spelling dictionaries, which store stems plus rules for endings, so
this spells out every form and saves them in web/words/.
"""

from pathlib import Path

import spylls.hunspell
from spylls.hunspell import Dictionary

from languages import BRITISH, WORDS, normalise, pack

DICTIONARIES = Path(__file__).parent / "data" / "dictionaries"
SOURCES = {
    "en": [
        Path(spylls.hunspell.__file__).parent / "data" / "en" / "en_US",
        DICTIONARIES / "en_GB" / "en_GB",
    ],
    "fr": [DICTIONARIES / "fr" / "fr"],
}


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


if __name__ == "__main__":
    main()
