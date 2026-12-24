// Which puzzle belongs to which day.

const DAY = 24 * 60 * 60 * 1000;

/** A number for each date, so that following days differ by one. */
export const calendarDay = (now = new Date()) =>
  Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY;

const startDay = (start) => {
  const [year, month, day] = start.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY;
};

/** Days since `start` ("2026-12-20"), counting from 1, in the player's own time zone. */
export function dayNumber(start, now = new Date()) {
  return calendarDay(now) - startDay(start) + 1;
}

const dateOf = (start, n) => new Date((startDay(start) + n - 1) * DAY);

/** The date of puzzle `n`, written out. The year only appears if it isn't this one. */
export function dateText(start, n, locale, { weekday, year = true, now = new Date() } = {}) {
  const date = dateOf(start, n);
  const written = date.toLocaleDateString(locale, {
    timeZone: "UTC",
    weekday: weekday ? "long" : undefined,
    day: "numeric",
    month: "long",
    year: !year || date.getUTCFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  // French says "1er janvier", which browsers don't write.
  const fixed = locale === "fr" ? written.replace(/\b1(?=\s)/, "1er") : written;
  return fixed[0].toUpperCase() + fixed.slice(1);
}

/** The month of puzzle `n`, to group past puzzles. */
export function monthText(start, n, locale, now = new Date()) {
  const date = dateOf(start, n);
  const year = date.getUTCFullYear() === now.getFullYear() ? undefined : "numeric";
  const written = date.toLocaleDateString(locale, { timeZone: "UTC", month: "long", year });
  return written[0].toUpperCase() + written.slice(1);
}

/** Time left until midnight, such as "5:42:10". */
export function untilTomorrow(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const seconds = Math.ceil((midnight - now) / 1000);
  const two = (n) => `${n}`.padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}

/** The streak after playing the puzzle of `day` on that day: { last, days }. */
export function extendStreak(streak, day) {
  if (streak && streak.last >= day) return streak; // the other language, or again
  return { last: day, days: streak?.last === day - 1 ? streak.days + 1 : 1 };
}

/** Days in a row. Yesterday's streak still stands, because today isn't over. */
export function streakDays(streak, today = calendarDay()) {
  return streak && streak.last >= today - 1 ? streak.days : 0;
}

/** Every finished puzzle with its day, even special days the schedule doesn't reach yet. */
export function allDays(schedule, language) {
  const later = schedule.later?.[language] ?? [];
  return [
    ...schedule[language].map((entry, i) => ({ ...entry, n: i + 1, scheduled: true })),
    ...later.map(({ date, ...entry }) => ({
      ...entry,
      n: startDay(date) - startDay(schedule.start) + 1,
      scheduled: false,
    })),
  ];
}

/** Number of today's puzzle. Stays on the last one if there are no new ones. */
export function todaysNumber(schedule, language, now) {
  const last = schedule[language].length;
  return Math.min(Math.max(dayNumber(schedule.start, now), 1), last);
}
