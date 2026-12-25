// Game rules for the browser. Same as match(), points_for() and tier_for() in
// tools/game.py and normalise() and is_word() in tools/languages.py. Change both together:
// tests/test_web_rules.py checks that they agree.

export const JACKPOT_POINTS = 150;
const MIN_TYPO_POINTS = 5;
const ELISION = /^(?:l|d|j|m|t|s|n|c|qu|jusqu|lorsqu|puisqu|quoiqu)'(?=.)/;
const SHARED = "0123456789abcdefghijklmnopqrstuvwxyz";

const TIERS = [
  ["bullseye", 100],
  ["great", 55],
  ["good", 32],
  ["close", 14],
  ["longshot", 1],
  ["miss", 0],
];

export function normalise(word, language) {
  const text = word
    .trim()
    .toLowerCase()
    .replaceAll("’", "'")
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .normalize("NFKD")
    .replace(/\p{M}|-/gu, "");
  return language === "fr" ? text.replace(ELISION, "") : text;
}

/** Word lists store each word as the letters it shares with the last one, plus the rest. */
export function unpack(text) {
  const words = new Set();
  let previous = "";
  for (const line of text.split(/\r?\n/)) {
    if (!line) continue;
    previous = previous.slice(0, SHARED.indexOf(line[0])) + line.slice(1);
    words.add(previous);
  }
  return words;
}

export function isWord(word, words, language) {
  if (words.has(normalise(word, language))) return true;
  // "ex-boyfriend" and "x-ray" aren't listed, but their parts are real.
  const [first, ...rest] = word.split("-").map((part) => normalise(part, language));
  return (
    rest.length > 0 &&
    (first.length === 1 || words.has(first)) &&
    rest.every((part) => words.has(part))
  );
}

export function pointsFor(rank, prob, topProb) {
  if (rank === 0) return 100;
  return Math.min(99, Math.round(100 * Math.sqrt(prob / topProb)));
}

export function tierFor(points) {
  return TIERS.find(([, min]) => points >= min)[0];
}

function editDistance(a, b) {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(
        rows[i - 1][j] + 1,
        row[j - 1] + 1,
        rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, rows[i - 2][j - 2] + 1);
      }
      row.push(cost);
    }
    rows.push(row);
  }
  return rows[a.length][b.length];
}

const typoLimit = (length) => (length < 4 ? 0 : length < 8 ? 1 : 2);
const sorted = (text) => [...text].sort().join("");

/** Edits needed to turn `text` into `form`, or null if that is too much. */
function typoDistance(text, form) {
  const shorter = Math.min(text.length, form.length);
  const limit = typoLimit(shorter);
  const sameStart =
    form[0] === text[0] || (text.length > 1 && form.slice(0, 2) === text[1] + text[0]);
  if (!sameStart || Math.abs(form.length - text.length) > limit) return null;
  if (shorter === 4 && text.length === form.length && sorted(text) !== sorted(form)) return null;
  const distance = editDistance(text, form);
  return distance <= limit ? distance : null;
}

/**
 * Find the answer a player meant.
 * `index` is its place in the answers, or null. `understood` is false when the
 * text isn't a word we know, so the player can try again.
 */
export function match(typed, round, words, language) {
  const { answers, jackpot } = round;
  const text = normalise(typed, language);
  const missed = { typed, index: null, corrected: false, understood: true };
  if (!text) return { ...missed, understood: false };

  const exact = answers.findIndex(([, forms]) => forms.includes(text));
  if (exact >= 0) return { ...missed, index: exact };
  if (isWord(typed, words, language)) return missed;

  let nearest = Infinity;
  let found = [];
  answers.forEach(([, forms, prob], i) => {
    if (i !== jackpot && pointsFor(i, prob, answers[0][2]) < MIN_TYPO_POINTS) return;
    for (const form of forms) {
      const distance = typoDistance(text, form);
      if (distance === null || distance > nearest) continue;
      if (distance < nearest) found = [];
      nearest = distance;
      if (!found.includes(i)) found.push(i);
    }
  });
  if (found.length === 1) return { ...missed, index: found[0], corrected: true };
  return { ...missed, understood: false };
}

// Where each title starts, as a share of the points without jackpots. The last one
// takes more than all of them, which needs a jackpot.
const TITLES = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85];

/** Which title a total earns, from 0 (human) to 7 (beyond the machine). */
export function titleFor(total, best) {
  if (total > best) return TITLES.length + 1;
  return TITLES.filter((from) => total >= from * best).length;
}

/**
 * The article for answer `index`, where a sentence can end in several, such as "un/une".
 * Empty for other sentences and for words the AI didn't think of.
 */
export function articleOf(round, index) {
  return round.endings && index !== null ? round.endings[round.which[index]] : "";
}

/** The sentence up to answer `index`, with the article that goes with it. */
export function upTo(round, index) {
  const article = articleOf(round, index);
  return article ? round.stem + article : round.sentence;
}

// Only with a word after it: "son" is also a noun, and phones add a space behind it.
const TYPED_ARTICLE = /^\s*(?:une?|(?:de |à )?la|le|[mts](?:on|a)|du|au)\s+(?=\S)/i;

/** Without an article typed before the word, where the sentence already has a choice of them. */
export function withoutArticle(typed, round) {
  return round.endings ? typed.replace(TYPED_ARTICLE, "") : typed;
}

export function score(guess, round) {
  if (guess.index === null) return { points: 0, tier: "miss" };
  if (guess.index === round.jackpot) return { points: JACKPOT_POINTS, tier: "jackpot" };
  const { answers } = round;
  const points = pointsFor(guess.index, answers[guess.index][2], answers[0][2]);
  return { points, tier: tierFor(points) };
}
