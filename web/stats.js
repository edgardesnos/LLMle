// A player's own numbers, from the games their browser remembers.

/** Round heights to mark beside a chart that goes up to `top`: 0 and at most three more. */
export function heights(top) {
  const step = [10, 25, 50, 100, 200, 250, 500].find((size) => top / size < 4) ?? 1000;
  return Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step);
}

export const TIER_ORDER = ["jackpot", "bullseye", "great", "good", "close", "longshot", "miss"];

/** `games` holds the results of each finished game, oldest puzzle first. */
export function summary(games) {
  const scores = games.map((results) => results.reduce((total, { points }) => total + points, 0));
  const tiers = Object.fromEntries(TIER_ORDER.map((tier) => [tier, 0]));
  for (const { tier } of games.flat()) tiers[tier]++;
  return {
    played: games.length,
    average: games.length ? Math.round(scores.reduce((a, b) => a + b, 0) / games.length) : 0,
    best: Math.max(0, ...scores),
    scores,
    tiers,
  };
}
