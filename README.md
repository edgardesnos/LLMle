<div align="center">

# LLMle

**We asked an AI to finish this sentence. Can you guess what it said?**

<a href="https://llmle.pages.dev"><img src="docs/images/sentence.png" width="720" alt="I just started a new job at a very strange company. Somebody keeps stealing my..."></a>

<a href="https://llmle.pages.dev"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/play-dark.png"><img src="docs/images/play.png" width="216" alt="Play today's puzzle"></picture></a>

A daily word game in English and French, free at **[llmle.pages.dev](https://llmle.pages.dev)**

</div>

<details>
<summary><b>Made your guess? See what the AI said</b></summary>
<br>

<img src="docs/images/answers.png" width="720" alt="Lunch scores 100, chair 66, pens 56, stapler 45 and work 40. The hidden jackpot, keyboard, is worth 150.">

Coffee would have earned you 32 points. The AI had hundreds of other answers, and you can still play [that whole puzzle](https://llmle.pages.dev/?lang=en&day=2026-12-23).

</details>

## How to play

It's like Family Feud, except we asked an AI instead of 100 people. Every day there are ten new sentences that tell a small story, each missing its last word. You have 15 seconds to guess what the AI said.

The AI's favourite word is worth 100 points, and the less likely it finds your word, the fewer you get. Being clever doesn't help much. The AI learned from what people write, so your first idea is often a good one. The exception is the jackpot: each sentence hides one unlikely word worth 150.

The answers come from small language models (Llama 3.1 8B, Mistral 7B and Qwen3 8B) and were worked out in advance. No AI runs while you play.

## The code

The game is a static site in `web/`, with no framework and no build step. To run it on your own computer, you need Python 3.12 or later:

```
python tools/serve.py
```

The scripts that make the puzzles are in `tools/`. [Making puzzles](docs/making-puzzles.md) explains how they work.

## Credits

- **French words:** made from the [Grammalecte](https://grammalecte.net/) spelling dictionary, version 7.5, under the [MPL 2.0](https://www.mozilla.org/MPL/2.0/). The original is in `data/dictionaries/fr/`.
- **English words:** made from the en_US and en_GB spelling dictionaries of [SCOWL](http://wordlist.sourceforge.net), © Kevin Atkinson and others. The en_US one comes with [spylls](https://github.com/zverok/spylls), and the en_GB one is in `data/dictionaries/en_GB/` with its licence.
- **Extra words:** the words those dictionaries lack were chosen with the help of the word frequencies in [wordfreq](https://github.com/rspeer/wordfreq), by Robyn Speer.
- **Fonts:** [Fraunces](https://github.com/undercasetype/Fraunces) and [DM Sans](https://github.com/googlefonts/dm-fonts), under the SIL Open Font License. The licences are in `web/fonts/`.
