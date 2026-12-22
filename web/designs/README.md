# Designs under comparison

Several looks for the same game, to pick one from. Each folder has its own page
and styles, and plays the real puzzles through the shared `web/app.js`. Open one at
`http://localhost:8000/designs/<folder>/`. Once a design is chosen it replaces
`web/index.html` and `web/style.css`, and this folder goes away.

## What a design consists of

- `index.html`: its own markup. Start `<head>` with `<base href="../../" />`, so that
  the puzzles and scripts load from `web/`. Paths in the page are then relative to
  `web/`, such as `designs/<folder>/style.css`. Load `<script type="module" src="app.js">`.
- `style.css`, and fonts as `.woff2` files with their licence. No outside requests.
- `extra.js` if wanted, for effects only.

## What the page must contain

Every `id` in `web/index.html` except `drain`, and every `data-text` attribute.
Elements may be moved, wrapped, or hidden visually. The five `<section>`s stay direct
children of `<main>`. The labels, roles and `aria-` attributes stay too.

## What the game provides

| Where | What |
| --- | --- |
| `body[data-screen]` | `start`, `round`, `reveal`, `end` or `problem` |
| `html` `--left` | time left, from 1 to 0, during a round |
| `html[data-hurry]` | present in the last five seconds |
| `#reveal[data-tier]` | `jackpot`, `bullseye`, `great`, `good`, `close`, `longshot` or `miss` |
| `#reveal` `--score` | points / 100, so 0 to 1, and 1.5 for the jackpot |
| `#standing` | "The AI's 4th choice out of 118", empty for a miss |
| `#your-word` | the word in one `.letter` span per letter, with `--i`, and `--letters` on the parent. `data-word` holds the whole word |
| `#mirror` | the word being typed, also in `.letter` spans. `.at` marks the letter after the cursor |
| `#words li` | the AI's top five, plus yours if lower: `.rank`, `.word`, `.chance`, `.worth` (points), `data-tier`, `--score`, `--share`, and `.yours` |
| `#jackpot` | the jackpot word in `<b>` |
| `#steps li` | one per sentence: `data-tier` once played, `.now` for the current one |
| `#story li` | end screen, one per sentence: `.got` (points), `data-tier`, `--score` |
| `reveal` event on `document` | `detail: { tier, points, index }`, when a result appears |

Tiers: bullseye 100, great 55+, good 32+, close 14+, longshot 1+, miss 0. The jackpot
pays 150 and is rare. About a third of answers are misses.
