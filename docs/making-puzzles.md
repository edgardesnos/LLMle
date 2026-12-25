# Making puzzles

Puzzles are made ahead of time, so the site never runs an AI. You need [uv](https://docs.astral.sh/uv/) and an NVIDIA graphics card with about 8 GB of memory.

1. Write a theme file like the ones in `data/themes/`.
2. See the AI's answers and the jackpot candidates: `uv run tools/make_puzzle.py data/themes/road-trip.toml --preview`. To compare many drafts, add `--quick`.
3. Add a `jackpot` to each sentence, then run it again without `--preview`.
4. Add the puzzle to `data/calendar.toml`, either to the everyday list or to a special day such as Christmas, and run `uv run tools/make_schedule.py`. It also tells you when the puzzles run out.

## French puzzles

Add `language = "fr"` to the theme file. Avoid sentences that end in le, la, de or que, because French shortens those before a vowel ("l'avion") and the blank would give that away.

A sentence can also end in a choice of articles, such as `"Il cache {un/une}"`. Then words of both genders count, and "voisin" and "voisine" are the same answer.

## Scoring

- A word scores `100 × √(chance / favourite's chance)`.
- Singular and plural count as the same word.
- Small typos are corrected, but a real word is never changed into another one.

The rules exist twice, in `tools/game.py` and in `web/rules.js`. The tests check that they agree.

## Missing words

The game refuses words that aren't in its lists. The lists come from spelling dictionaries, plus the words in `data/extra_words/`, which are mostly newer words that an AI answered somewhere. To add one, write it there and run `uv run tools/make_words.py`. Leave out misspellings, because the game corrects those only while it doesn't know them.

## Visits and games

`uv run tools/show_counts.py` shows how many people visit, play, finish and come back, and which sentences are hardest. The site only keeps totals: `web/count.js` sends the messages, `functions/api/count.js` adds them up in a Cloudflare database, and `migrations/` describes its table.

## Files

| File | What it does |
|---|---|
| `web/` | The game. `app.js` runs it, `rules.js` holds the rules, `text.js` all wording, `effects.js` the animations |
| `tools/serve.py` | Runs the game on your own computer |
| `tools/show_counts.py` | Shows how many people visit and play |
| `tools/make_puzzle.py` | Turns a theme into a puzzle |
| `tools/make_schedule.py` | Decides which puzzle appears on which day |
| `tools/make_words.py` | Builds the word lists in `web/words/` and `data/feminines.txt` |
| `tools/word_ranker.py` | Gets whole-word probabilities from a model |
| `tools/game.py`, `tools/languages.py` | The rules, and the plurals and spelling of each language |
| `tools/terminal_game.py` | A version for the Windows terminal |
| `tools/explore.py`, `tools/analyze.py` | Compare models on sample sentences |

Run the tests with `uv run pytest -n 4`. The ones for the web rules need Node.js.
