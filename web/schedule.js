// Which puzzle belongs to which day.

const DAY = 24 * 60 * 60 * 1000;

/** Days since `start` ("2026-12-20"), counting from 1, in the player's own time zone. */
export function dayNumber(start, now = new Date()) {
  const [year, month, day] = start.split("-").map(Number);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today - Date.UTC(year, month - 1, day)) / DAY) + 1;
}

/** The date of puzzle `n`, written out. The year only appears if it isn't this one. */
export function dateText(start, n, locale, { weekday, now = new Date() } = {}) {
  const [year, month, day] = start.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + n - 1));
  const written = date.toLocaleDateString(locale, {
    timeZone: "UTC",
    weekday: weekday ? "long" : undefined,
    day: "numeric",
    month: "long",
    year: date.getUTCFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  // French says "1er janvier", which browsers don't write.
  const fixed = locale === "fr" ? written.replace(/(?<!\d)1 /, "1er ") : written;
  return fixed[0].toUpperCase() + fixed.slice(1);
}

/** Number of today's puzzle. Stays on the last one if there are no new ones. */
export function todaysNumber(schedule, language, now) {
  const last = schedule[language].length;
  return Math.min(Math.max(dayNumber(schedule.start, now), 1), last);
}
