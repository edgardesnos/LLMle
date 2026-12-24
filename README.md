# LLMle

A daily word game. You see a sentence with its last word missing and have a few seconds to type the word an AI would most likely use. The closer your word is to the AI's favourite, the more points you get.

## Play

Needs [uv](https://docs.astral.sh/uv/). This starts the web version, in English and French, and prints an address for your phone too:

```
uv run serve.py
```

There is also a terminal version for Windows: `uv run main.py`.

To check puzzles ahead of time, open `http://localhost:8000/all-days.html`. It lists every finished day in both languages, lets you play any of them without touching your real scores, and shows the AI's answers with a warning on weak sentences. Nothing in the game links to it, but it is part of the site, so anyone who knows the address can open it.

To see every kind of result, jackpot included, open `http://localhost:8000/?demo`. It tells you what to type and saves nothing.

- The AI's favourite word scores 100. Other words score `100 × √(chance / favourite's chance)`.
- Each sentence hides an unlikely jackpot word worth 150.
- Singular and plural count as the same word.
- Small typos are corrected, but a real word is never changed into another one. If the game doesn't know your word, you can fix it while the timer runs.

## Make a puzzle

Needs an NVIDIA GPU with about 8 GB of memory.

1. Write a theme file like the ones in `data/themes/`.
2. See the AI's answers and the jackpot candidates: `uv run make_puzzle.py data/themes/road-trip.toml --preview`
3. Add a `jackpot` to each sentence, then run it again without `--preview`.
4. Add its name to `data/calendar.toml`, either to the everyday list or to a special day such as Christmas, and run `uv run make_schedule.py`. It also tells you when the puzzles run out.

For a French puzzle, add `language = "fr"` to the theme file. Write sentences that end just before the noun without le, la, de or que, because French shortens those before a vowel ("l'avion") and the blank would give that away.

A French sentence can also end in a choice of articles, such as `"Il cache {un/une}"`. Then words of both genders count, and "voisin" and "voisine" are the same answer. To rank many drafts, add `--quick` to `--preview`.

## Put it online

`web/` is a complete static site. It goes to Cloudflare Pages, which is free and needs [Node.js](https://nodejs.org/).

First time only, with a free Cloudflare account:

```
npx wrangler login
npx wrangler pages project create llmle --production-branch main --force
```

`--force` keeps it on Pages. Without it, the tool uses Cloudflare Workers, where the address includes the account name.

After every change, including new puzzles:

```
npx wrangler pages deploy web --project-name llmle --branch main
```

If the site gets another address than `llmle.pages.dev`, change `og:image` in `web/index.html`. Without it, shared links have no picture.

The answers are in the puzzle files, so a curious player can look them up, even for the coming days.

## Files

| File | What it does |
|---|---|
| `web/` | The web game. `app.js` runs it, `rules.js` holds the rules, `text.js` all wording, `effects.js` the celebrations |
| `web/all-days.html` | The page for checking every day, with its own `.js` and `.css` |
| `serve.py` | Runs the web game on your own computer |
| `main.py` | The terminal game |
| `game.py` | Rules: matching, typos and points |
| `languages.py` | Plurals, spelling and filler words in English and French |
| `make_words.py` | Builds the lists of real words in `web/words/` and of French feminines in `data/feminines.txt` |
| `make_puzzle.py` | Turns a theme into a puzzle |
| `make_schedule.py` | Decides which puzzle appears on which day, from `data/calendar.toml` |
| `word_ranker.py` | Gets whole-word probabilities from a model |
| `explore.py`, `analyze.py` | Compare models on sample sentences |

Run the tests with `uv run pytest -n 4`. The ones for the web rules need Node.js.

## Credits

- French word list: made from the [Grammalecte/Dicollecte](https://grammalecte.net/) spelling dictionary, MPL 2.0. The source is in `data/dictionaries/fr/`.
- English word list: made from the en_US dictionary that comes with [spylls](https://github.com/zverok/spylls), plus the en_GB dictionary from [SCOWL](http://wordlist.sourceforge.net). The en_GB source and its licence are in `data/dictionaries/en_GB/`.
- Fonts: [Fraunces](https://github.com/undercasetype/Fraunces) and [DM Sans](https://github.com/googlefonts/dm-fonts), SIL Open Font License. The licences are in `web/fonts/`.
