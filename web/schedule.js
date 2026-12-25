// Which puzzle belongs to which day. Days follow UTC, so that everyone in the world
// gets the new puzzle at the same moment.

const DAY = 24 * 60 * 60 * 1000;

/** A number for each date, so that following days differ by one. */
export const calendarDay = (now = new Date()) => Math.floor(now / DAY);

const startDay = (start) => {
  const [year, month, day] = start.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / DAY;
};

/** Days since `start` ("2026-12-20"), counting from 1. */
export function dayNumber(start, now = new Date()) {
  return calendarDay(now) - startDay(start) + 1;
}

/** The day of puzzle `n` as in an address, such as "2026-12-24". */
export const dayText = (start, n) => dateOf(start, n).toISOString().slice(0, 10);

/**
 * The puzzle that the end of an address asks for, or null. Links have a day, so they
 * still work if puzzles are added before the first one. The first links had a number.
 */
export function askedNumber(start, search) {
  const asked = new URLSearchParams(search);
  const day = asked.get("day");
  if (/^\d{4}-\d\d-\d\d$/.test(day ?? "")) {
    const n = startDay(day) - startDay(start) + 1;
    return dayText(start, n) === day ? n : null; // no 45 November
  }
  const n = Number(asked.get("n"));
  return Number.isInteger(n) && n >= 1 ? n + startDay("2026-12-23") - startDay(start) : null;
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
    year: !year || date.getUTCFullYear() === now.getUTCFullYear() ? undefined : "numeric",
  });
  // French says "1er janvier", which browsers don't write.
  const fixed = locale === "fr" ? written.replace(/\b1(?=\s)/, "1er") : written;
  return fixed[0].toUpperCase() + fixed.slice(1);
}

/** The month of puzzle `n`, to group past puzzles. */
export function monthText(start, n, locale, now = new Date()) {
  const date = dateOf(start, n);
  const year = date.getUTCFullYear() === now.getUTCFullYear() ? undefined : "numeric";
  const written = date.toLocaleDateString(locale, { timeZone: "UTC", month: "long", year });
  return written[0].toUpperCase() + written.slice(1);
}

/** Time left until midnight in UTC, such as "5:42:10". */
export function untilTomorrow(now = new Date()) {
  const seconds = Math.ceil((DAY - (now % DAY)) / 1000);
  const two = (n) => `${n}`.padStart(2, "0");
  return `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}

/** What the player's clock shows at the next midnight in UTC, or "" if that is midnight too. */
export function midnightHere(locale, now = new Date()) {
  const next = new Date((calendarDay(now) + 1) * DAY);
  if (next.getHours() === 0 && next.getMinutes() === 0) return "";
  return next.toLocaleTimeString(locale, { timeStyle: "short" });
}

/** The streak after playing the puzzle of `day` on that day: { last, days, best }. */
export function extendStreak(streak, day) {
  if (streak && streak.last >= day) return streak; // the other language, or again
  const days = streak?.last === day - 1 ? streak.days + 1 : 1;
  return { last: day, days, best: Math.max(days, longestStreak(streak)) };
}

/** The most days in a row so far. Streaks saved before `best` existed only have `days`. */
export const longestStreak = (streak) => streak?.best ?? streak?.days ?? 0;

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
