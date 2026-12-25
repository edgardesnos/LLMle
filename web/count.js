// Counts visits and games, without knowing who played. functions/api/count.js adds the
// messages up. The game never waits for them and works the same without.

import { calendarDay } from "./schedule.js";

const SITE = "llmle.pages.dev"; // not on our own computers
const STORE = "llmle-count"; // the days of the first and last visit, or that the player said no
const LONGEST = 395; // days to remember the first visit, 13 months

function load() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) ?? {};
  } catch {
    return {};
  }
}

function store(value) {
  try {
    localStorage.setItem(STORE, JSON.stringify(value));
    return true;
  } catch {
    return false; // private windows may refuse
  }
}

let off = !!load().off;
export const isCounted = () => !off;

/** Switch the counting on or off in this browser. */
export function setCounted(wanted) {
  off = !wanted;
  store(wanted ? {} : { off });
}

export function count(message) {
  if (location.hostname !== SITE || navigator.webdriver || !isCounted()) return;
  // `keepalive` lets the message leave even if the player closes the page.
  fetch("/api/count", { method: "POST", body: JSON.stringify(message), keepalive: true }).catch(() => {});
}

/**
 * What to remember and send for a visit on `today`, or null if today is already counted.
 * `step` is the days since the first visit: 31 for more, -1 if it was before counting began.
 */
export function nextVisit({ first, last }, today, isOld) {
  if (last === today) return null;
  if (last === undefined) first = isOld ? null : today;
  else if (first !== null && today - first > LONGEST) first = today;
  const step = first === null ? -1 : Math.min(Math.max(today - first, 0), 31);
  return { seen: { first, last: today }, step };
}

/** Count this browser once a day. `isOld` if it had played before anything was counted. */
export function countVisit(language, isOld) {
  if (!isCounted()) return;
  const visit = nextVisit(load(), calendarDay(), isOld);
  if (visit && store(visit.seen)) count({ event: "visit", language, step: visit.step });
}
