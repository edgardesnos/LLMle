// A player's own numbers, from the games their browser remembers.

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
