// Which puzzle belongs to which day.

const DAY = 24 * 60 * 60 * 1000;

/** Days since `start` ("2026-12-20"), counting from 1, in the player's own time zone. */
export function dayNumber(start, now = new Date()) {
  const [year, month, day] = start.split("-").map(Number);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - Date.UTC(year, month - 1, day)) / DAY) + 1;
}

/** Number of today's puzzle. Stays on the last one if there are no new ones. */
export function todaysNumber(schedule, language, now) {
  const last = schedule[language].length;
  return Math.min(Math.max(dayNumber(schedule.start, now), 1), last);
}
