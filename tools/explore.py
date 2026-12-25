"""Rank answers for every sample sentence with one model and save the result.

    uv run tools/explore.py                      # default model
    uv run tools/explore.py --model <hf-name>    # compare another one

Results go to data/explore/<model>.json.
"""

import argparse
import json
import time
import tomllib
from pathlib import Path

from word_ranker import DEFAULT_MODEL, WordRanker

DATA = Path(__file__).parents[1] / "data"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--embeddings-on-cpu", action="store_true")
    args = parser.parse_args()

    themes = tomllib.loads((DATA / "sample_sentences.toml").read_text("utf-8"))["theme"]
    ranker = WordRanker(args.model, args.embeddings_on_cpu)

    results = []
    started = time.perf_counter()
    for theme in themes:
        print(f"\n== {theme['name']}")
        for sentence in theme["sentences"]:
            ranking = ranker.rank(sentence)
            top = ", ".join(f"{w.word} {w.prob:.0%}" for w in ranking.words[:6])
            print(f"{sentence} ___  [{ranking.one_word_mass:.0%}]  {top}")
            results.append(
                {
                    "theme": theme["name"],
                    "sentence": sentence,
                    "one_word_mass": round(ranking.one_word_mass, 4),
                    "words": [[w.word, round(w.prob, 6)] for w in ranking.words[:300]],
                }
            )
    print(f"\n{len(results)} sentences in {time.perf_counter() - started:.0f}s")

    out = DATA / "explore" / f"{args.model.split('/')[-1]}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(
        json.dumps({"model": args.model, "results": results}, ensure_ascii=False, indent=1),
        "utf-8",
    )
    print(f"Saved {out}")


if __name__ == "__main__":
    main()
