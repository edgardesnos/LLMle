# LLMle

**[Play today's puzzle at llmle.pages.dev](https://llmle.pages.dev)**

[![The sentence "The aliens smelled faintly of", with its last word missing](web/share.png)](https://llmle.pages.dev)

A daily word game where you finish the sentence the way an AI would. It's free, needs no account, and comes in English and French.

## How it works

- Every day there are ten sentences on one theme, each missing its last word. You have 15 seconds for each.
- Type the word you think the AI is most likely to say, not the cleverest one.
- The AI's favourite word scores 100. Other words score less, the less likely the AI finds them.
- Each sentence also hides an unlikely jackpot word, worth 150.

The answers come from real language models: Llama 3.1 8B, Mistral 7B or Qwen3 8B, depending on the day. If you missed a day, you can still play it from the past puzzles.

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
