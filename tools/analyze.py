"""Summarise the answer distributions that explore.py saved.

    uv run tools/analyze.py

Shows how dominant the top answer usually is, how fast answers fall off, and how
much models agree with each other.
"""

import json
import math
from itertools import combinations
from pathlib import Path
from statistics import median

EXPLORE = Path(__file__).parents[1] / "data" / "explore"

# Below this, the model rarely ends the sentence with one word, so it isn't a
# natural last-word puzzle and its ranking fills up with words like "it".
MIN_ONE_WORD_MASS = 0.05


def load() -> dict[str, list[dict]]:
    runs = [json.loads(p.read_text("utf-8")) for p in sorted(EXPLORE.glob("*.json"))]
    return {run["model"].split("/")[-1]: run["results"] for run in runs}


def shape(result: dict) -> dict:
    probs = [p for _, p in result["words"]]
    return {
        "top": probs[0],
        "second_ratio": probs[1] / probs[0],
        "tenth_ratio": probs[9] / probs[0],
        "top10": sum(probs[:10]),
        # "Behaves like N equally likely answers"
        "effective": math.exp(-sum(p * math.log(p) for p in probs if p > 0)),
    }


def bucket(top: float) -> str:
    if top >= 0.8:
        return "one answer (80%+)"
    if top >= 0.4:
        return "clear favourite (40-80%)"
    if top >= 0.15:
        return "contested (15-40%)"
    return "wide open (<15%)"


BUCKETS = [
    "one answer (80%+)",
    "clear favourite (40-80%)",
    "contested (15-40%)",
    "wide open (<15%)",
]


def main() -> None:
    runs = load()
    for model, results in runs.items():
        usable = [r for r in results if r["one_word_mass"] >= MIN_ONE_WORD_MASS]
        print(f"\n== {model}: {len(usable)} of {len(results)} sentences suit a one-word blank")
        shapes = [shape(r) for r in usable]
        print(f"{'':28}{'count':>5}{'2nd/1st':>9}{'10th/1st':>9}{'top 10':>8}{'eff. answers':>13}")
        for name in BUCKETS:
            group = [s for s in shapes if bucket(s["top"]) == name]
            if group:
                mid = {k: median(s[k] for s in group) for k in group[0]}
                print(
                    f"{name:28}{len(group):5}{mid['second_ratio']:9.0%}"
                    f"{mid['tenth_ratio']:9.0%}{mid['top10']:8.0%}{mid['effective']:13.0f}"
                )

    if len(runs) > 1:
        print("\n== Do models agree?")
        print(f"{'':74}{'same #1':>8}{'top-10 overlap':>16}")
    for (name_a, a), (name_b, b) in combinations(runs.items(), 2):
        pairs = [
            (x["words"], y["words"])
            for x, y in zip(a, b, strict=True)
            if min(x["one_word_mass"], y["one_word_mass"]) >= MIN_ONE_WORD_MASS
        ]
        same = sum(x[0][0].lower() == y[0][0].lower() for x, y in pairs) / len(pairs)
        overlap = sum(
            len({w.lower() for w, _ in x[:10]} & {w.lower() for w, _ in y[:10]}) for x, y in pairs
        ) / len(pairs)
        print(f"{name_a + ' / ' + name_b:74}{same:8.0%}{overlap:13.1f}/10")


if __name__ == "__main__":
    main()
