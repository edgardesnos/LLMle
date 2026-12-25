"""Rank the whole words a language model would use to finish a sentence.

Models predict tokens (word pieces), so a word's probability is found by walking
the tree of pieces that spell it out:

    P(word) = sum over spellings of P(pieces) * P(sentence ends right after)

The "sentence ends" factor matters. After "a cup of hot", "chocolate" can finish
the sentence, but "New" can't, because "York" would follow it.

    uv run tools/word_ranker.py "I can't start my day without a cup of"
"""

import argparse
import copy
import re
from dataclasses import dataclass

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer

DEFAULT_MODEL = "unsloth/Qwen3-8B-Base-bnb-4bit"

# Latin letters only: some models glue Chinese text straight onto English words.
LETTER = "[A-Za-zÀ-ÖØ-öø-ÿŒœ]"
FIRST_PIECE = re.compile(rf"^ {LETTER}+(?:['’-]{LETTER}+)*['’-]?$")
# A lone mark counts too: Mistral always spells "co-worker" as co, -, worker.
NEXT_PIECE = re.compile(rf"^(?:['’-]?{LETTER}+(?:['’-]{LETTER}+)*['’-]?|['’-])$")
MARKS = ("'", "’", "-")
# No "?": otherwise "it was too what?" makes "what" a top answer.
# Not ".com" or ".5" either: those carry on the word.
SENTENCE_END = re.compile(r"^\s*(?:[.!]++(?![A-Za-z0-9])|\n)")


@dataclass
class RankedWord:
    word: str
    prob: float  # share of all single-word endings the search found


@dataclass
class Ranking:
    sentence: str
    words: list[RankedWord]
    one_word_mass: float  # chance the model finishes the sentence in one word


class WordRanker:
    def __init__(self, model_name: str = DEFAULT_MODEL, embeddings_on_cpu: bool = False):
        self.tokenizer = AutoTokenizer.from_pretrained(model_name)
        # Moving the embedding table off the GPU frees about 1 GB for big models.
        device_map = (
            {"model.embed_tokens": "cpu", "model": 0, "lm_head": 0}
            if embeddings_on_cpu
            else {"": 0}
        )
        # use_kernels=False: the optional hub kernels need triton, which isn't
        # installed, and would run extra downloaded code.
        self.model = AutoModelForCausalLM.from_pretrained(
            model_name, device_map=device_map, dtype=torch.bfloat16, use_kernels=False
        ).eval()

        vocab_size = self.model.get_output_embeddings().weight.shape[0]
        self.first_mask = torch.zeros(vocab_size, dtype=torch.bool)
        self.next_mask = torch.zeros(vocab_size, dtype=torch.bool)
        self.end_mask = torch.zeros(vocab_size, dtype=torch.bool)
        self.mark_mask = torch.zeros(vocab_size, dtype=torch.bool)
        special = set(self.tokenizer.all_special_ids)
        # Decoding after an anchor keeps the leading space that some tokenizers
        # strip from the first token.
        anchor = self.tokenizer.encode("a", add_special_tokens=False)
        anchor_text = self.tokenizer.decode(anchor)
        self.pieces = [""] * vocab_size
        for token in range(min(vocab_size, len(self.tokenizer))):
            if token in special:
                continue
            text = self.tokenizer.decode(anchor + [token])[len(anchor_text) :]
            self.pieces[token] = text
            self.first_mask[token] = bool(FIRST_PIECE.match(text))
            self.next_mask[token] = bool(NEXT_PIECE.match(text))
            self.end_mask[token] = bool(SENTENCE_END.match(text))
            self.mark_mask[token] = text.startswith(MARKS)
        if self.tokenizer.eos_token_id is not None:
            self.end_mask[self.tokenizer.eos_token_id] = True
        self.first_mask = self.first_mask.cuda()
        self.next_mask = self.next_mask.cuda()
        self.end_mask = self.end_mask.cuda()
        self.mark_mask = self.mark_mask.cuda()

    def _tokens(self, text: str) -> list[int]:
        # Models without a start token (Qwen) get a line break. Don't use their
        # end-of-text token: it wrecks Qwen 8B ("Curiosity killed the author").
        if self.tokenizer.bos_token_id is not None:
            start = [self.tokenizer.bos_token_id]
        else:
            start = self.tokenizer.encode("\n", add_special_tokens=False)
        return start + self.tokenizer.encode(text, add_special_tokens=False)

    def _logits(self, hidden: torch.Tensor, chunk: int = 16384) -> torch.Tensor:
        """Output scores in 32-bit.

        The model's own 16-bit scores are rounded so coarsely that probabilities
        shift by about 10%. Chunking avoids holding a 32-bit copy of the layer.
        """
        weight = self.model.get_output_embeddings().weight
        hidden = hidden.float()
        return torch.cat([hidden @ part.float().T for part in weight.split(chunk)], dim=-1)

    @torch.inference_mode()
    def _expand(self, context_cache, branches, allowed, max_branches, batch_size=50):
        """Score one more token after each branch.

        Returns each branch's chance of ending the sentence, and the best
        continuations as (branch index, token, probability). Works batch by batch
        and drops each probability table, to stay within 8 GB of GPU memory. Bigger
        batches are barely faster, and ten times slower once other programs use some of it.
        """
        ends, best = [], []
        for start in range(0, len(branches), batch_size):
            batch = branches[start : start + batch_size]
            cache = copy.deepcopy(context_cache)
            cache.batch_repeat_interleave(len(batch))
            ids = torch.tensor([tokens for tokens, _, _ in batch], device="cuda")
            hidden = self.model.model(input_ids=ids, past_key_values=cache)
            probs = self._logits(hidden.last_hidden_state[:, -1]).softmax(-1)
            probs *= torch.tensor([p for _, _, p in batch], device="cuda")[:, None]
            ends += probs[:, self.end_mask].sum(-1).tolist()
            probs *= allowed
            # Never two marks in a row, as in "co--worker".
            after_mark = torch.tensor([text.endswith(MARKS) for _, text, _ in batch], device="cuda")
            probs *= ~(after_mark[:, None] & self.mark_mask)
            top = probs.flatten().topk(max_branches)
            for prob, index in zip(top.values.tolist(), top.indices.tolist()):
                row, token = divmod(index, probs.shape[1])
                best.append((start + row, token, prob))
        best.sort(key=lambda b: b[2], reverse=True)
        return ends, best[:max_branches]

    @torch.inference_mode()
    def rank(
        self,
        sentence: str,
        min_prob: float = 1e-4,
        max_branches: int = 400,
        max_pieces: int = 6,
    ) -> Ranking:
        sentence = sentence.rstrip()  # the words searched for bring their own space
        context = self._tokens(sentence)

        # The sentence is computed once and reused. Its last token is fed again
        # with every branch, so the first step needs no special case.
        context_cache = self.model.model(
            input_ids=torch.tensor([context[:-1]], device="cuda"), use_cache=True
        ).past_key_values

        # Each branch is (tokens so far, text so far, probability of getting here).
        branches = [([context[-1]], "", 1.0)]
        found: dict[str, dict[str, float]] = {}
        for depth in range(max_pieces + 1):
            allowed = self.first_mask if depth == 0 else self.next_mask
            ends, best = self._expand(context_cache, branches, allowed, max_branches)
            if depth > 0:
                for (_, text, _), prob in zip(branches, ends):
                    if text.endswith(MARKS):
                        continue  # half a word, such as "co-"
                    spellings = found.setdefault(text.lower(), {})
                    spellings[text] = spellings.get(text, 0.0) + prob
            branches = [
                (branches[row][0] + [token], branches[row][1] + self.pieces[token].strip(), prob)
                for row, token, prob in best
                if prob >= min_prob
            ]
            if not branches:
                break

        mass = sum(sum(spellings.values()) for spellings in found.values())
        if not mass:
            return Ranking(sentence, [], 0.0)
        words = [
            RankedWord(max(spellings, key=spellings.get), sum(spellings.values()) / mass)
            for spellings in found.values()
        ]
        words.sort(key=lambda w: w.prob, reverse=True)
        return Ranking(sentence, words, mass)

    @torch.inference_mode()
    def endings_probs(self, stem: str, endings: list[str]) -> list[float]:
        """How likely the model is to continue the stem with each ending, such as "un"."""
        # The endings may change how the stem's last letters are cut into tokens, as in
        # "d'un", so compare from the first token that differs.
        options = [self._tokens(stem + ending) for ending in endings]
        shared = 0
        shortest = min(map(len, options))
        while shared < shortest - 1 and len({tokens[shared] for tokens in options}) == 1:
            shared += 1
        probs = []
        for tokens in options:
            ids = torch.tensor([tokens], device="cuda")
            hidden = self.model.model(input_ids=ids).last_hidden_state[0]
            scores = self._logits(hidden[shared - 1 : -1]).log_softmax(-1)
            wanted = torch.tensor(tokens[shared:], device="cuda")
            probs.append(scores.gather(1, wanted[:, None]).sum().exp().item())
        return probs


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("sentence", help="sentence without its last word")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--top", type=int, default=20)
    args = parser.parse_args()

    ranking = WordRanker(args.model).rank(args.sentence)
    print(f"\n{args.sentence} ___")
    print(f"(ends in one word {ranking.one_word_mass:.0%} of the time)\n")
    for i, word in enumerate(ranking.words[: args.top], 1):
        print(f"{i:3}. {word.word:<18} {word.prob:6.1%}")


if __name__ == "__main__":
    main()
