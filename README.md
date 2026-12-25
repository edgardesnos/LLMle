<div align="center">

# LLMle

**Think like a machine. Finish its sentence.**

<a href="https://llmle.pages.dev"><img src="docs/images/play.png" width="340" alt="Play today's puzzle"></a>

**[llmle.pages.dev](https://llmle.pages.dev)** · free, no account · in English and French

<br>

<a href="https://llmle.pages.dev"><img src="web/share.png" width="720" alt="Our town elected a goat as mayor. She replaced the police with... What would the AI say?"></a>

</div>

## What would the AI say?

The mayor is a goat, and she has just replaced the police. With what? Pick one word before you look.

<details>
<summary><b>Show the AI's answers</b></summary>
<br>

<img src="docs/images/answer.png" width="720" alt="Llamas score 100, chickens 72, cats 70, sheep 64 and goats 51. The hidden jackpot, librarians, is worth 150.">

Did you say dogs? That's 42 points. There are hundreds more answers, and [the rest of the goat's career](https://llmle.pages.dev/?day=2026-12-14) is still open to play.

</details>

## How to play

You get ten sentences a day, and together they tell a story. Each one is missing its last word, and you have 15 seconds to type it.

The cleverest word doesn't win. The one the AI finds most likely does: its favourite is worth 100, and the less likely your word, the fewer points you get. Except for the jackpot: every sentence hides one unlikely word worth 150.

The answers come from real language models, and they take turns. One day you're up against Llama 3.1 8B, the next it's Mistral 7B or Qwen3 8B.

## The code

The game is a static site in `web/`, with no framework and no build step. To run it on your own computer, you need Python 3.12 or later:

```
python tools/serve.py
```

The scripts that make the puzzles are in `tools/`. [Making puzzles](docs/making-puzzles.md) explains how they work.

## Credits

- **French words:** made from the [Grammalecte](https://grammalecte.net/) spelling dictionary, version 7.5, under the [MPL 2.0](https://www.mozilla.org/MPL/2.0/). The original is in `data/dictionaries/fr/`.
- **English words:** made from the en_US and en_GB spelling dictionaries of [SCOWL](http://wordlist.sourceforge.net), © Kevin Atkinson and others. The en_US one comes with [spylls](https://github.com/zverok/spylls), and the en_GB one is in `data/dictionaries/en_GB/` with its licence.
- **Fonts:** [Fraunces](https://github.com/undercasetype/Fraunces) and [DM Sans](https://github.com/googlefonts/dm-fonts), under the SIL Open Font License. The licences are in `web/fonts/`.
