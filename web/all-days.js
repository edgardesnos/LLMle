// A page for checking puzzles ahead of time. Nothing in the game links to it.

import { articleOf, pointsFor } from "./rules.js";
import { allDays, dateText, dayNumber } from "./schedule.js";

const WORDS = 12; // shown for each sentence

const $ = (id) => document.getElementById(id);
const asked = new URLSearchParams(location.search).get("lang");
let language = asked === "fr" ? "fr" : "en";
let schedule;

function element(tag, content = "", className = "") {
  const node = document.createElement(tag);
  node.append(...[content].flat());
  if (className) node.className = className;
  return node;
}

async function read(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

/** Scores of the games played from this page. app.js saves them. */
function previewGames() {
  try {
    return JSON.parse(localStorage.getItem("llmle-preview")) ?? {};
  } catch {
    return {};
  }
}

/** Same limits as problems() in tools/make_puzzle.py. */
function problems(answers) {
  const points = answers.map(([, , prob], i) => pointsFor(i, prob, answers[0][2]));
  const decent = points.filter((n) => n >= 14).length;
  const found = [];
  if (answers[0][2] > 0.4) found.push(`top answer too obvious (${percent(answers[0][2])})`);
  if (points[1] < 55) found.push(`second answer only gets ${points[1]}`);
  if (decent < 20) found.push(`only ${decent} words get 14 points or more`);
  return found;
}

const percent = (prob) => `${(prob * 100).toFixed(prob < 0.1 ? 1 : 0)}%`;

function roundItem(round) {
  const { sentence, answers, jackpot } = round;
  const full = (i) => `${articleOf(round, i)} ${answers[i][0]}`.trim();
  const word = (i) => {
    return [`${full(i)} `, element("small", `${pointsFor(i, answers[i][2], answers[0][2])}`)];
  };
  const top = [...answers.slice(0, WORDS).keys()].flatMap((i) => [i ? ", " : "", ...word(i)]);
  const parts = [
    element("p", `${sentence} …`, "text"),
    element("p", top, "words"),
    element("p", ["Jackpot: ", element("b", full(jackpot)), `, number ${jackpot + 1} of ${answers.length}`], "words"),
  ];
  for (const text of problems(answers)) parts.push(element("p", text, "warning"));
  return element("li", parts);
}

async function showAnswers(entry, code, box) {
  box.replaceChildren(element("p", "Loading…", "loading"));
  try {
    const puzzle = await read(`puzzles/${code}/${entry.name}.json?v=${entry.edition}`);
    const rounds = element("ol", puzzle.rounds.map(roundItem), "rounds");
    rounds.lang = code;
    const intro = element("p", puzzle.intro ?? "", "intro-line");
    intro.lang = code;
    box.replaceChildren(element("p", `Played by ${puzzle.model}`, "loading"), intro, rounds);
    return true;
  } catch (error) {
    console.error(error);
    box.replaceChildren(element("p", "Couldn’t load it. Close and open to try again.", "loading"));
    return false;
  }
}

function dayItem(entry, games) {
  const { n, name, edition, theme, scheduled } = entry;
  const code = language;
  const today = n === dayNumber(schedule.start);
  const key = `${code}/${name}@${edition}`;
  const played = games.results?.[key] ?? [];
  const points = played.reduce((total, result) => total + result.points, 0);

  const when = [dateText(schedule.start, n, "en-GB", { weekday: true })];
  if (today) when.push("today");
  if (!scheduled) when.push("not scheduled yet, the puzzles before it are missing");
  if (games.finished?.[key]) when.push(`you got ${points}`);
  else if (played.length) when.push(`stopped after ${played.length}`);

  const title = element("h2", theme);
  title.lang = code;
  const play = element("a", "Play", "link");
  play.href = `./?preview&lang=${code}&n=${n}`;
  play.setAttribute("aria-label", `Play ${theme}`);

  const box = element("div");
  const details = element("details", [element("summary", "Show answers"), box]);
  let loaded = false;
  details.addEventListener("toggle", async () => {
    if (!details.open || loaded) return;
    loaded = true;
    loaded = await showAnswers(entry, code, box);
  });

  const top = element("div", [element("div", [element("p", when.join(" · "), "when"), title]), play], "day-top");
  return element("li", [top, details], today ? "day today" : "day");
}

function draw() {
  for (const button of $("languages").children) {
    button.setAttribute("aria-pressed", button.dataset.language === language);
  }
  const games = previewGames();
  $("days").replaceChildren(...allDays(schedule, language).map((entry) => dayItem(entry, games)));
}

$("languages").addEventListener("click", (event) => {
  const code = event.target.dataset.language;
  if (!code || code === language || !schedule) return;
  language = code;
  history.replaceState(null, "", `?lang=${code}`);
  draw();
});
// Coming back with the back button can show an old copy of the page, without new scores.
addEventListener("pageshow", (event) => {
  if (event.persisted && schedule) draw();
});

try {
  schedule = await read("puzzles/schedule.json", { cache: "no-cache" });
  draw();
} catch (error) {
  console.error(error);
  $("days").replaceChildren(element("li", "The list didn’t load. Reload the page to try again."));
}
