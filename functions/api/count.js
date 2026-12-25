// Adds one to a total when a player's browser sends a message (web/count.js). Runs on
// Cloudflare. It stores no address, no browser name and nothing else about the player.

import { JACKPOT_POINTS, tierFor } from "../../web/rules.js";
import { dayNumber } from "../../web/schedule.js";

const SITE = "https://llmle.pages.dev";
const LONGEST = 300; // characters in a message

const between = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;

/** The total a message adds to, or null if the game can't have sent it. */
export function readMessage(message, schedule, now = new Date()) {
  const { event, language, puzzle = "", step = 0, points = 0 } = message ?? {};
  if (!["en", "fr"].includes(language)) return null;
  const row = { day: now.toISOString().slice(0, 10), event, language, puzzle, step, tier: "", points };
  if (event === "visit") return puzzle === "" && points === 0 && between(step, -1, 31) ? row : null;

  const out = schedule[language].slice(0, Math.max(dayNumber(schedule.start, now), 0));
  if (!out.some(({ name, edition }) => puzzle === `${name}@${edition}`)) return null;
  if (event === "answer") {
    const isJackpot = points === JACKPOT_POINTS;
    if (!between(step, 1, 10) || !(isJackpot || between(points, 0, 100))) return null;
    return { ...row, tier: isJackpot ? "jackpot" : tierFor(points) };
  }
  if (step !== 0) return null;
  if (event === "finish") return between(points, 0, 1500) ? row : null;
  return ["share", "again"].includes(event) && points === 0 ? row : null;
}

export async function onRequestPost({ request, env }) {
  // Other sites, and trial versions of this one, don't count.
  if (request.headers.get("Origin") !== SITE) return new Response(null, { status: 403 });
  if (Number(request.headers.get("Content-Length")) > LONGEST) return new Response(null, { status: 400 });
  let message;
  try {
    message = JSON.parse(await request.text());
  } catch {
    return new Response(null, { status: 400 });
  }
  const schedule = await env.ASSETS.fetch(new URL("/puzzles/schedule.json", request.url));
  const row = readMessage(message, await schedule.json());
  if (!row) return new Response(null, { status: 400 });
  await env.DB.prepare(
    `INSERT INTO counts (day, event, language, puzzle, step, tier, n, points)
     VALUES (?, ?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT DO UPDATE SET n = n + 1, points = points + excluded.points`,
  )
    .bind(row.day, row.event, row.language, row.puzzle, row.step, row.tier, row.points)
    .run();
  return new Response(null, { status: 204 });
}
