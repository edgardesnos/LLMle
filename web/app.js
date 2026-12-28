import { count, countVisit, isCounted, setCounted } from "./count.js";
import {
  JACKPOT_POINTS, articleOf, isWord, match, normalise, score, tierFor, titleFor, unpack, upTo,
  withoutArticle,
} from "./rules.js"; // prettier-ignore
import {
  allDays, askedNumber, calendarDay, dateText, dayNumber, dayText, extendStreak, longestStreak,
  midnightHere, monthText, streakDays, todaysNumber, untilTomorrow,
} from "./schedule.js"; // prettier-ignore
import { TIER_ORDER, heights, savedGame, summary } from "./stats.js";
import { TEXT } from "./text.js";

const $ = (id) => document.getElementById(id);
const LANGUAGES = ["en", "fr"];
const SHARE_MARKS = {
  jackpot: "💎", bullseye: "🎯", great: "🟩", good: "🟨", close: "🟧", longshot: "🟥", miss: "⬛",
}; // prettier-ignore
const stillness = matchMedia("(prefers-reduced-motion: reduce)");

// ---- What the page remembers between visits -------------------------------

const asked = new URLSearchParams(location.search);
const isDemo = asked.has("demo"); // a made-up puzzle, so nothing is remembered
// An experimental puzzle that isn't in the schedule, such as ?lang=en&trial=strange-hotel
const trial = /^[a-z-]+$/.test(asked.get("trial") ?? "") ? asked.get("trial") : null;
// Any day, even one that isn't out yet. all-days.html links here. Games are saved
// apart, so trying a puzzle early doesn't count as having played it.
const isPreview = asked.has("preview") && !isDemo && !trial;
const STORE = isPreview ? "llmle-preview" : "llmle";
const saved = load();

function load() {
  const empty = { results: {}, finished: {} };
  if (isDemo) return empty;
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(STORE)) };
  } catch {
    return empty;
  }
}

function save() {
  if (isDemo) return;
  try {
    localStorage.setItem(STORE, JSON.stringify(saved));
  } catch {
    // Private windows may refuse. The game still works, it just forgets.
  }
}

// ---- State ----------------------------------------------------------------

const SECONDS = 15; // for each sentence

let schedule;
let openedOn; // the day this page was loaded
let language;
let text;
let number; // which puzzle is open, counting from 1
let puzzle = null;
let words = null; // every real word in this language
let opening = 0; // guards against a slow load finishing after a newer one
let frame = 0;
let deadline = 0;
let onTime = false; // the open puzzle was today's when it was opened
let countdown = 0;
let retry = start; // what "Try again" does

const name = (n = number) => schedule[language][n - 1].name;
/** Where a game is saved. A puzzle with new sentences is a new game. */
const key = (n = number) => {
  const { name, edition } = schedule[language][n - 1];
  return `${language}/${name}${edition ? `@${edition}` : ""}`;
};
const results = (n) => saved.results[key(n)] ?? [];
/** Add to the site's totals, see count.js. Only for the real game. */
function tell(event, more) {
  if (isDemo || trial || isPreview) return;
  countVisit(language, true); // the page may have been open since yesterday
  count({ event, language, puzzle: key().slice(`${language}/`.length), ...more });
}
const sum = (list) => list.reduce((total, { points }) => total + points, 0);

function drawCounted() {
  $("counted").textContent = isCounted() ? "" : text.notCounted;
  $("count-me").textContent = isCounted() ? text.dontCount : text.doCount;
}

// ---- Small helpers --------------------------------------------------------

function element(tag, content = "", className = "") {
  const node = document.createElement(tag);
  node.append(...[content].flat());
  if (className) node.className = className;
  return node;
}

function show(screen) {
  $("privacy").close(); // the back button may lead here
  clearInterval(countdown);
  document.body.dataset.screen = screen;
  for (const section of document.querySelectorAll("main > section")) {
    section.hidden = section.id !== screen;
  }
  scrollTo(0, 0);
}

/** One span per letter, which the page shows as tiles. */
function letters(word) {
  return [...curly(word)].map((letter, i) => {
    const node = element("span", letter, "letter");
    node.style.setProperty("--i", i);
    return node;
  });
}

/** One mark per sentence, showing how each went. `current` counts from 0. */
function drawSteps(current = -1) {
  const played = results();
  $("steps").replaceChildren(
    ...puzzle.rounds.map((_, i) => {
      const step = element("li");
      if (played[i]) step.dataset.tier = played[i].tier;
      if (i === current) step.classList.add("now");
      return step;
    }),
  );
}

/** For screen readers. Emptied first, or the same words twice would only be read once. */
function announce(words) {
  $("announce").textContent = "";
  requestAnimationFrame(() => ($("announce").textContent = words));
}

const curly = (words) => words.replaceAll("'", "’");

function percent(prob) {
  const value = prob * 100;
  if (value < 0.05) return `<${text.percent("0.1".replace(".", text.decimal))}`;
  return text.percent(value.toFixed(value >= 9.95 ? 0 : 1).replace(".", text.decimal));
}

const files = new Map();

/** Fetch a file once. A failed try is forgotten, so it can be repeated. */
function fetchOnce(path, type, options) {
  if (!files.has(path)) {
    const wanted = fetch(path, options).then((response) => {
      if (!response.ok) throw new Error(`${path}: ${response.status}`);
      return response[type]();
    });
    wanted.catch(() => files.delete(path));
    files.set(path, wanted);
  }
  return files.get(path);
}

const wordLists = new Map();

async function wordList(code) {
  const packed = await fetchOnce(`words/${code}.txt`, "text");
  if (!wordLists.has(code)) wordLists.set(code, unpack(packed));
  return wordLists.get(code);
}

// ---- Opening a puzzle -----------------------------------------------------

function setLanguage(code) {
  language = code;
  text = isPreview ? { ...TEXT[code], back: TEXT[code].allDays } : TEXT[code];
  document.documentElement.lang = code;
  document.title = text.title;
  for (const node of document.querySelectorAll("[data-text]")) {
    node.textContent = text[node.dataset.text];
  }
  drawCounted();
  $("languages").setAttribute("aria-label", text.language);
  $("dark").setAttribute("aria-label", text.dark);
  for (const button of $("languages").children) {
    button.setAttribute("aria-pressed", button.dataset.language === code);
  }
}

async function open(n) {
  const turn = ++opening;
  const { edition = "" } = schedule[language][n - 1]; // never an old copy
  stopClock();
  number = n;
  onTime = isToday(n) && !isPreview;
  puzzle = null;
  $("message").textContent = text.loading;
  $("retry").hidden = true;
  show("problem");
  try {
    const loaded = await Promise.all([
      fetchOnce(`puzzles/${language}/${name()}.json?v=${edition}`, "json"),
      wordList(language),
    ]);
    if (turn !== opening) return;
    [puzzle, words] = loaded;
  } catch (error) {
    if (turn === opening) showProblem(error, () => open(n));
    return;
  }
  showStart();
}

let leftFrom = "start"; // the screen before the past puzzles

function showProblem(error, again) {
  console.error(error);
  retry = again;
  $("message").textContent = text.failed;
  $("retry").hidden = false;
  show("problem");
}

/** Today's puzzle, or another go at loading the schedule if that failed. */
function openToday() {
  if (isPreview) return location.assign(`all-days.html?lang=${language}`);
  if (schedule && dayNumber(schedule.start) !== openedOn) return loadNewDay();
  // Leave a shared link behind, so reloading doesn't go back to its puzzle.
  if (!isDemo && !trial) history.replaceState(null, "", location.pathname);
  if (schedule) open(today());
  else start();
}

const model = () => puzzle.model.replaceAll(" ", "\u00a0"); // never split "Llama 3.1 8B"

const today = () => todaysNumber(schedule, language);

/** False once the puzzles have run out. Then `today()` is an old one. */
const isToday = (n) => n === dayNumber(schedule.start);

// ---- Past puzzles ---------------------------------------------------------

/** Every earlier puzzle, newest first. */
function pastNumbers() {
  const past = [];
  for (let n = today(); n >= 1; n--) if (!isToday(n)) past.push(n);
  return past;
}

function pastRow(n) {
  const played = results(n);
  const points = sum(played);
  const pause = () => element("span", ", ", "unseen"); // for screen readers
  let state = element("span", played.length ? text.resumePast : text.play, "state open");
  if (saved.finished[key(n)]) state = element("span", `${points} ${text.pts(points)}`, "state");
  const date = element("span", dateText(schedule.start, n, text.locale, { year: false }), "date");
  const what = element("span", [date, pause(), curly(schedule[language][n - 1].theme)]);
  const row = element("button", [what, pause(), state]);
  row.type = "button";
  row.addEventListener("click", () => {
    leftFrom = "start";
    history.pushState(null, "", `?lang=${language}&day=${dayText(schedule.start, n)}`);
    open(n);
  });
  return element("li", row);
}

// ---- Personal stats, above the past puzzles -------------------------------

const MIN_BARS = 5; // with fewer, the chart shows where the next ones will go
const MAX_BARS = 30; // more get too thin on a phone

/**
 * Finished games in this language, oldest puzzle first, with today's. A puzzle that was
 * remade since counts as not played, but the old game stays in the stats.
 */
function finishedGames() {
  const games = [];
  for (let n = 1; n <= today(); n++) {
    if (!schedule[language][n - 1]) continue; // a gap, when trying a special day early
    const id = savedGame(saved.finished, key(n));
    if (saved.results[id]?.length) games.push({ n, results: saved.results[id] });
  }
  return games;
}

const ownSummary = (games) => summary(games.map((game) => game.results));

/** Show the date and score of the bar under the mouse or finger, above the chart. */
function pickBar({ clientX, pointerType }) {
  const places = $("scores").children;
  const bars = [...places].filter((place) => !place.classList.contains("room"));
  if (!bars.length) return; // no games yet
  const { left, right, width } = $("scores").getBoundingClientRect();
  // Beside the bars there are only numbers. A finger is less precise, so it gets the nearest bar.
  if (pointerType === "mouse" && (clientX < left || clientX > right)) return unpickBar();
  const i = Math.floor(((clientX - left) / width) * places.length);
  if (pointerType === "mouse" && i >= bars.length) return unpickBar(); // no game there yet
  const bar = bars[Math.min(Math.max(i, 0), bars.length - 1)];
  if (bar.classList.contains("picked")) return;
  unpickBar();
  bar.classList.add("picked");
  const label = $("picked");
  label.firstElementChild.textContent = bar.dataset.date;
  label.lastElementChild.textContent = bar.dataset.score;
  label.hidden = false;
  const middle = bar.offsetLeft + bar.offsetWidth / 2;
  const start = Math.min(Math.max(middle - label.offsetWidth / 2, 0), width - label.offsetWidth);
  label.style.translate = `${start}px 0`;
  $("scores").style.setProperty("--middle", `${middle}px`);
}

function unpickBar() {
  $("scores").querySelector(".picked")?.classList.remove("picked");
  $("picked").hidden = true;
}

function drawStats(games) {
  const { played, average, best, scores, tiers } = ownSummary(games);
  const longest = longestStreak(saved.streak);
  const noGames = () => element("span", text.noGames, "unseen"); // for screen readers
  const none = () => {
    const dash = element("span", "–");
    dash.setAttribute("aria-hidden", "true");
    return [dash, noGames()];
  };
  const figures = [
    [text.played, played],
    [text.average, played ? average : none()],
    [text.best, played ? best : none()],
    [text.jackpots, tiers.jackpot],
    [text.longest, longest, text.days(longest)],
  ];
  $("figures").replaceChildren(
    ...figures.map(([label, value, unit]) =>
      element("div", [
        element("dt", label),
        element("dd", unit ? [`${value} `, element("small", unit)] : value),
      ]),
    ),
  );

  const most = Math.max(1, ...Object.values(tiers));
  $("spread").replaceChildren(
    ...TIER_ORDER.map((tier) => {
      const label = element("span", [text.tiers[tier], element("span", ", ", "unseen")]);
      const row = element("li", [label, element("span", "", "bar"), element("b", `${tiers[tier]}`)]);
      row.dataset.tier = tier;
      row.style.setProperty("--part", tiers[tier] / most);
      return row;
    }),
  );

  const shown = games.slice(-MAX_BARS);
  const dates = shown.map(({ n }) => dateText(schedule.start, n, text.locale, { year: false }));
  const top = Math.max(1, best);
  $("scores").replaceChildren(
    ...scores.slice(-MAX_BARS).map((points, i) => {
      const words = `${dates[i]}, ${points} ${text.points(points)}`;
      const shape = element("span", "", "bar");
      shape.setAttribute("aria-hidden", "true");
      const bar = element("li", [element("span", words, "unseen"), shape]);
      bar.style.setProperty("--part", points / top);
      bar.dataset.date = dates[i]; // for pickBar()
      bar.dataset.score = `${points} ${text.pts(points)}`;
      return bar;
    }),
    ...Array.from({ length: MIN_BARS - shown.length }, (_, i) => {
      const spoken = !played && i === 0; // or the list would be empty
      const room = element("li", spoken ? noGames() : "", "room");
      if (!spoken) room.setAttribute("aria-hidden", "true");
      return room;
    }),
  );
  const line = (points, className) => {
    const node = element("p", element("span", `${points}`), className);
    node.style.setProperty("--part", points / top);
    return node;
  };
  $("heights").replaceChildren(...heights(top).map((h) => line(h)));
  if (played) $("heights").append(line(average, "mean"));
  $("trend").querySelector(".key").hidden = !played; // it explains that line
  unpickBar();
  // Below three bars or fewer there is no room for two dates apart
  const ends = [...new Set([dates[0], dates.at(-1)])];
  const [first, last = ""] = dates.length > 3 ? ends : [ends.join(" – ")];
  $("span").firstElementChild.textContent = first;
  $("span").lastElementChild.textContent = last;
  $("span").lastElementChild.hidden = !last;
  $("span").style.setProperty("--filled", Math.min(1, shown.length / MIN_BARS));
}

/** Two views of one page. Each has its own address, so the browser's back button works. */
const PAST = ["#past-puzzles", "#your-stats"];

function showPast() {
  opening++; // a puzzle that is still loading must not cover this page
  stopClock();
  const screen = document.body.dataset.screen;
  if (screen === "start" || screen === "end") leftFrom = screen;
  const months = new Map();
  for (const n of pastNumbers()) {
    const month = monthText(schedule.start, n, text.locale);
    months.set(month, [...(months.get(month) ?? []), n]);
  }
  $("months").replaceChildren(
    ...[...months].flatMap(([month, numbers]) => {
      const list = element("ol", numbers.map(pastRow));
      list.setAttribute("role", "list");
      return [element("h2", month), list];
    }),
  );
  const stats = location.hash === "#your-stats";
  if (stats) drawStats(finishedGames());
  $("stats").hidden = !stats;
  $("months").hidden = $("past-note").hidden = stats;
  $("views").setAttribute("aria-label", `${text.archive}, ${text.stats}`);
  for (const button of $("views").children) {
    button.setAttribute("aria-pressed", (button.dataset.view === "#your-stats") === stats);
  }
  $("past-title").textContent = stats ? text.stats : text.archive;
  $("past-today").hidden = !isToday(today());
  if (screen === "past") return; // only the view changed, so stay where the player is
  show("past");
  $("past-title").focus({ preventScroll: true });
}

// ---- The start ------------------------------------------------------------

/** A word of the example, with its place on the AI's list and its points as a bar. */
function bar(word, rank, points, tier) {
  const row = element("li", [
    element("span", text.rank(rank), "rank"),
    " ",
    element("b", word),
    element("span", tier === "jackpot" ? `, ${text.tiers.jackpot},` : "", "unseen"),
    element("span", "", "track"),
    " ",
    element("span", [`${points}`, element("span", ` ${text.points(points)}`, "unseen")], "worth"),
  ]);
  row.dataset.tier = tier;
  row.style.setProperty("--share", points / JACKPOT_POINTS);
  return row;
}

let mode = "usual"; // or "raw": how the example's words are picked

/** What the AI could say in the example: a square for each chance in 100. */
function drawSquares() {
  document.dispatchEvent(new CustomEvent("undraw")); // see effects.js
  const words = text[`${mode}Squares`];
  if (!$("squares").children.length) {
    $("squares").replaceChildren(...Array.from({ length: 100 }, () => element("i")));
  }
  const squares = $("squares").children; // kept, so that their colours can fade
  let next = 0;
  words.forEach(([word, count, chance], i) => {
    for (const end = next + count; next < end; next++) {
      const { dataset } = squares[next];
      Object.assign(dataset, { word, count, chance });
      if (i < 3) dataset.place = i + 1; // these have their own colour
      else delete dataset.place;
    }
  });
  $("squares").classList.remove("done");
  $("drawn").textContent = "";
  $("announce").textContent = "";
  $("ai").querySelector(".gap").replaceChildren(element("span", text.missing, "unseen"));

  const shown = words.slice(0, 3);
  const rest = 100 - shown.reduce((total, [, count]) => total + count, 0);
  $("shares").replaceChildren(
    ...[...shown, [text[`${mode}Others`], rest]].map(([word, count], i) => {
      const row = element("li", [element("i"), element("b", word), ` ${text.percent(count)}`]);
      if (shown[i]) row.firstChild.dataset.place = i + 1;
      return row;
    }),
  );
  $("mode-note").textContent = text[`${mode}Note`];
  for (const button of $("modes").children) {
    button.setAttribute("aria-pressed", button.dataset.mode === mode);
  }
}

/** Land on any of the 100 squares, so likely words come up more often. */
function drawWord() {
  const squares = [...$("squares").children];
  const { word, count, chance } = squares[Math.floor(Math.random() * squares.length)].dataset;
  for (const square of squares) square.classList.toggle("won", square.dataset.word === word);
  $("squares").classList.add("done");
  $("ai").querySelector(".gap").textContent = word;
  const shown = chance >= 0.95 ? text.percent(count) : percent(chance / 100);
  $("drawn").textContent = shown;
  document.dispatchEvent(new CustomEvent("draw", { detail: { word } })); // see effects.js
  return `${word}, ${shown}`;
}

/** Newcomers see an example before the Play button. Later it folds away below it. */
function drawHow() {
  const isNew = !saved.started && !Object.keys(saved.results).length;
  const { sentence, words, jackpot } = text.example;
  for (const node of document.querySelectorAll(".example")) {
    const gap = element("span", element("span", text.missing, "unseen"), "gap");
    node.replaceChildren(`${sentence} `, element("span", [gap, "."], "keep"));
  }
  $("bars").replaceChildren(
    ...words.map(([word, rank, points]) => bar(word, rank, points, tierFor(points))),
    bar(...jackpot, JACKPOT_POINTS, "jackpot"),
  );
  mode = "usual";
  drawSquares();
  $("modes").setAttribute("aria-label", text.ai);
  const [first, ...others] = text.tokens.map((token) => element("span", token));
  const split = others.flatMap((token) => [element("i", " + ", "unseen"), token]); // read aloud
  const tokens = element("span", [first, ...split], "tokens");
  $("really").replaceChildren(...text.aiReally(tokens));
  $("how").open = isNew;
  $("ai").open = false;
  $("start").toggleAttribute("data-new", isNew);
}

/** The player's own variety of the language, as some have a 12-hour clock. */
const clockStyle = () =>
  navigator.languages.find((code) => code.slice(0, 2) === language) ?? text.locale;

function showStart() {
  const done = results().length;
  const total = puzzle.rounds.length;
  drawSteps();
  $("date").textContent = dateText(schedule.start, number, text.locale, { weekday: true });
  $("theme").textContent = curly(puzzle.theme);
  $("opening").textContent = curly(puzzle.intro ?? "");
  $("opening").hidden = !puzzle.intro;
  $("daily").textContent = text.daily(midnightHere(clockStyle()));
  $("opponent").textContent =
    isToday(number) ? text.today(model()) : text.earlier(model());
  drawHow();
  $("play").textContent =
    done >= total ? text.seeResult : done ? text.resume(done + 1) : text.play;
  $("to-today").hidden = !isPreview && (number === today() || !isToday(today()));
  $("to-past").hidden = isPreview || !pastNumbers().length;
  show("start");
}

// ---- Playing a sentence ---------------------------------------------------

/** Must run straight from a tap: phones only open the keyboard then. */
function playNext() {
  const done = results().length;
  const total = puzzle.rounds.length;
  if (done >= total) return showEnd();
  const { sentence } = puzzle.rounds[done];
  $("progress").textContent = `${done + 1}/${total}`;
  $("progress").setAttribute("aria-label", text.progress(done + 1, total));
  $("intro").textContent = curly(puzzle.intro ?? "");
  $("sentence").textContent = curly(sentence);
  const heard = puzzle.intro ? `${puzzle.intro} ${sentence}` : sentence;
  $("word").setAttribute("aria-label", `${text.blank}: ${heard}`);
  $("word").value = "";
  $("mirror").textContent = "";
  $("note").textContent = "";
  drawSteps(done);
  $("announce").textContent = "";
  show("round");
  $("word").focus({ preventScroll: true });
  deadline = performance.now() + SECONDS * 1000;
  tick();
}

let warned = false;

function tick() {
  const left = (deadline - performance.now()) / 1000;
  if (left <= 0) return finish(true);
  const whole = Math.ceil(left);
  const calm = stillness.matches;
  $("clock").textContent =
    left > 5 || calm ? whole : left.toFixed(1).replace(".", text.decimal);
  $("clock").setAttribute("aria-label", text.timeLeft(whole));
  const root = document.documentElement;
  root.style.setProperty("--left", (calm ? whole : left) / SECONDS);
  root.toggleAttribute("data-hurry", whole <= 5);
  if (whole > 5) warned = false;
  else if (!warned) {
    warned = true;
    $("announce").textContent = text.timeLeft(5);
  }
  frame = requestAnimationFrame(tick);
}

function stopClock() {
  cancelAnimationFrame(frame);
  document.documentElement.style.removeProperty("--left");
  document.documentElement.removeAttribute("data-hurry");
}

/** Small words such as "them" are left out of the answers, so say so. */
const isFiller = (word) => puzzle.fillers?.includes(normalise(word, language));

function finish(timeUp) {
  tidyWord();
  const written = $("word").value.trim();
  const round = puzzle.rounds[results().length];
  const [first, ...rest] = withoutArticle(written, round).split(/\s+/);
  tidyWord(true);
  let typed = $("word").value;
  let guess = match(typed, round, words, language);
  // "Hot dog" is fine, because "hotdog" is a word. "Pomme de terre" isn't, nor is "a fire",
  // which would become "afire".
  const several = rest.length > 0 && (!guess.understood || guess.corrected || isFiller(first));
  if (several) {
    $("word").value = $("mirror").textContent = typed = written;
    guess = { typed, index: null, corrected: false, understood: false };
  }
  const filler = guess.index === null && isFiller(typed);
  if ((!guess.understood || filler) && !timeUp) {
    const problem = several ? text.oneWord : filler ? text.filler(typed) : text.unknown;
    $("note").textContent = typed ? problem : "";
    if (typed) {
      const blank = $("word").parentElement;
      blank.classList.remove("shake");
      void blank.offsetWidth; // restarts the animation
      blank.classList.add("shake");
    }
    $("word").focus();
    return;
  }
  stopClock();
  const { index, corrected } = guess;
  // The word is kept too, so the story survives a later change to the puzzle.
  const word = index === null ? typed : round.answers[index][0];
  const result = { typed, word, index, corrected, ...score(guess, round) };
  saved.results[key()] = [...results(), result];
  saved.started = true; // no longer a newcomer, even after "Play again"
  if (results().length >= puzzle.rounds.length) {
    saved.finished[key()] = true;
    if (onTime && !trial) {
      const day = calendarDay() - dayNumber(schedule.start) + number; // the puzzle's own
      saved.streak = extendStreak(saved.streak, day);
    }
  }
  save();
  if (!saved.again?.[key()]) {
    // Whoever plays again already knows the answers.
    tell("answer", { step: results().length, points: result.points });
    if (saved.finished[key()]) tell("finish", { points: sum(results()) });
  }
  showReveal(round, result, timeUp);
}

// ---- Showing what the AI thought ------------------------------------------

function sentenceWith(round, result) {
  const word = element("span", curly(result.word), `yours word-in ${result.word ? "" : "empty"}`);
  if (!result.word) word.append(element("span", text.noWord, "unseen"));
  return [`${curly(upTo(round, result.index))} `, element("span", [word, "."], "keep")];
}

/** The article before a listed answer, where the sentence leaves it open. */
function article(round, index) {
  const text = articleOf(round, index);
  return text ? element("span", `${text} `, "article") : "";
}

function remark(result, round, timeUp) {
  const { typed, index, corrected } = result;
  const parts = timeUp ? [text.timeUp] : [];
  if (!typed) parts.push(text.nothing);
  else if (corrected) parts.push(text.readAs(typed, round.answers[index][0]));
  else if (index === null && isFiller(typed)) parts.push(text.filler(typed));
  else if (index === null) {
    parts.push(isWord(typed, words, language) ? text.notThought(typed) : text.notAWord(typed));
  }
  return parts.join(" ");
}

const TOP = 5; // answers shown after each sentence
const MORE = 10; // answers added by each press of the button below them

/** One of the AI's answers: its place, the word, its chance and its points. */
function answerRow(round, rank, isYours) {
  const [word, , prob] = round.answers[rank];
  const label = element("span", [article(round, rank), curly(word)], "word");
  const worth = score({ index: rank }, round);
  const row = element("li", [
    element("span", `${rank + 1}`, "rank"),
    label,
    element("span", percent(prob), "chance"),
    element("span", `${worth.points}`, "worth"),
  ]);
  row.dataset.tier = worth.tier;
  row.style.setProperty("--score", worth.points / 100);
  if (isYours) {
    row.classList.add("yours");
    const mark = (sign) => element("span", sign, "unseen"); // for screen readers
    label.append(" ", element("span", [mark("("), text.you, mark(")")], "you"));
  }
  return row;
}

/**
 * Lengthen a list to `count` answers. The player's own comes last if it is further down.
 * `button` asks for more, and goes once there are none.
 */
function listAnswers(list, button, round, index, count) {
  list.querySelector(".gap")?.remove();
  const ranks = [...round.answers.keys()].slice(list.children.length, count);
  const rows = ranks.map((rank) => answerRow(round, rank, rank === index));
  if (index !== null && index >= count) {
    const own = answerRow(round, index, true);
    own.classList.add("gap");
    rows.push(own);
  }
  rows.forEach((row, i) => row.style.setProperty("--i", i)); // they appear one by one
  list.append(...rows);
  // Ranks from 1000 on need a wider column, in every row so that the words line up.
  list.toggleAttribute("data-deep", Math.max(count, (index ?? 0) + 1) >= 1000);
  button.hidden = count >= round.answers.length;
}

/** How many answers a list shows, without the player's own if that is further down. */
const shownIn = (list) => list.querySelectorAll("li:not(.gap)").length;

const jackpotWord = (round) => [
  `${text.jackpotWas} `,
  element("b", [article(round, round.jackpot), curly(round.answers[round.jackpot][0])]),
];

function showMoreAnswers(event) {
  const played = results();
  const count = shownIn($("words")) + MORE;
  document.dispatchEvent(new CustomEvent("lengthen")); // effects.js notes where things are
  const round = puzzle.rounds[played.length - 1];
  listAnswers($("words"), $("more-words"), round, played.at(-1).index, count);
  document.dispatchEvent(new CustomEvent("lengthened"));
  $("announce").textContent = text.nowShown(shownIn($("words")));
  // After a click, Enter should go on to the next sentence, not press this again.
  if (event.detail) event.currentTarget.blur();
  else if ($("more-words").hidden) $("next").focus(); // or the keyboard loses its place
}

function showReveal(round, result, timeUp) {
  const { answers } = round;
  const { index, points, tier } = result;
  const done = results().length;
  const total = puzzle.rounds.length;
  const screen = $("reveal");

  screen.dataset.tier = tier;
  screen.style.setProperty("--score", points / 100);
  drawSteps(done - 1);
  const shown = curly(result.word || "?");
  $("your-word").replaceChildren(...letters(shown));
  $("your-word").style.setProperty("--letters", shown.length);
  $("standing").textContent =
    index === null ? "" : text.standing(index + 1, answers.length);
  $("tier").textContent = text.tiers[tier];
  $("points").replaceChildren(`${points}`, element("small", ` ${text.points(points)}`));
  $("intro-again").textContent = curly(puzzle.intro ?? "");
  $("finished").replaceChildren(...sentenceWith(round, result));
  $("remark").textContent = remark(result, round, timeUp);

  $("words").replaceChildren();
  listAnswers($("words"), $("more-words"), round, index, TOP);
  $("jackpot").replaceChildren(...jackpotWord(round));
  $("total").replaceChildren(`${text.total} `, element("b", `${sum(results())}`));
  $("next").textContent = done < total ? text.next : text.finish;

  show("reveal");
  screen.classList.remove("arrive");
  void screen.offsetWidth; // restarts the animations
  screen.classList.add("arrive");
  $("result").focus({ preventScroll: true }); // screen readers start reading here
  document.dispatchEvent(new CustomEvent("reveal", { detail: { tier, points, total: sum(results()) } }));
}

// ---- The end --------------------------------------------------------------

const best = () => 100 * puzzle.rounds.length;
const titleAt = (points) => text.titles[titleFor(points, best())];

let version = "yours"; // whose words the story shows, or "answers" for both

/** What the player typed, with its points. */
function ownWord({ word, points, tier }) {
  const seen = element("sup", `${points}\u00a0${text.pts(points)}`);
  seen.setAttribute("aria-hidden", "true");
  const heard = element("span", ` (${points} ${text.points(points)})`, "unseen");
  const typed = element("span", curly(word || text.noWord), word ? "" : "none");
  const node = element("span", [typed, seen, heard], "told-word");
  node.dataset.tier = tier;
  return node;
}

/** Where the player's word is in the list. The list may have changed since they played. */
function placeOf({ word, index }, round) {
  if (index === null || round.answers[index]?.[0] === word) return index;
  const now = round.answers.findIndex(([answer]) => answer === word);
  return now < 0 ? null : now;
}

/** One sentence to look back on, which unfolds into the list from during the game. */
function reviewRow(result, i) {
  const round = puzzle.rounds[i];
  const index = placeOf(result, round);
  const said = element("span", [`${curly(upTo(round, index))} `, ownWord(result), ". "], "said");
  const first = element("b", [article(round, 0), curly(round.answers[0][0])]);
  const choice = index === 0 ? text.standing(1) : [`${text.firstChoice} `, first];
  const list = element("ol", "", "words");
  list.setAttribute("role", "list");
  const button = element("button", text.moreWords, "more-words");
  button.type = "button";
  button.addEventListener("click", () => {
    listAnswers(list, button, round, index, shownIn(list) + MORE);
    announce(text.nowShown(shownIn(list)));
    if (button.hidden) summary.focus(); // or the keyboard loses its place
  });
  listAnswers(list, button, round, index, TOP);
  const summary = element("summary", element("span", [said, element("span", choice, "first")]));
  const row = element("details", [summary, list, button]);
  // Whoever found the jackpot already sees it in their own row.
  if (result.tier !== "jackpot") row.append(element("p", jackpotWord(round), "jackpot-word"));
  return row;
}

/** The ten sentences: as one text ending in the player's words or the AI's, or one by one. */
function drawStory() {
  for (const button of $("versions").children) {
    button.setAttribute("aria-pressed", button.dataset.version === version);
  }
  const isReview = version === "answers";
  $("story").hidden = isReview;
  $("review").hidden = !isReview;
  $("review").replaceChildren(...(isReview ? results().map(reviewRow) : []));
  if (isReview) return;
  const parts = puzzle.intro ? [element("em", [curly(puzzle.intro), " "])] : [];
  results().forEach((result, i) => {
    const round = puzzle.rounds[i];
    let word = element("span", curly(round.answers[0][0]), "told-word");
    if (version === "yours") word = ownWord(result);
    const index = version === "yours" ? placeOf(result, round) : 0;
    parts.push(element("span", [`${curly(upTo(round, index))} `, word, ". "]));
  });
  parts.forEach((part, i) => part.style.setProperty("--i", i));
  $("story").replaceChildren(...parts);
}

function tickCountdown() {
  const over = dayNumber(schedule.start) !== openedOn;
  $("countdown").hidden = over;
  $("fresh").hidden = !over;
  $("until").textContent = untilTomorrow();
}

/** The title, number and marker for a total, or for a point on the way to it. */
function drawTotal(points) {
  const title = titleAt(Math.round(points)); // changes together with the number
  if ($("title-now").textContent !== title) {
    $("title-now").textContent = title;
    $("title").toggleAttribute("data-long", title.length > 15);
  }
  $("count").textContent = Math.round(points);
  $("scale").style.setProperty("--at", Math.min(points / best(), 1));
  $("scale").toggleAttribute("data-over", points > best());
}

/** `arriving` is false when the player only comes back from another page. */
function showEnd(arriving = true) {
  const total = sum(results());
  const against = `${text.outOf(best())} ${text.against(model())}`;
  $("end-theme").replaceChildren(curly(puzzle.theme), element("span", ". ", "unseen"));
  $("heard").textContent = `${titleAt(total)}. ${total} ${against}`;
  $("against").textContent = against;
  $("versus").style.setProperty("--length", `${total} ${against}`.length); // to fit one line
  $("scale").toggleAttribute("data-beyond", total > best()); // room past the end
  drawTotal(total);
  $("shared").textContent = "";
  $("share-text").hidden = true;
  $("back").hidden = !isPreview && (number === today() || !isToday(today()));
  $("versions").setAttribute("aria-label", text.story);
  version = "yours";
  drawStory();
  $("story").classList.remove("swapped");
  drawSteps();

  const more = schedule[language].length > openedOn; // a puzzle tomorrow
  const days = streakDays(saved.streak);
  $("streak").textContent = days ? text.streak(days) : "";
  $("streak").parentElement.hidden = !more && !days;
  $("more").hidden = !pastNumbers().length;
  $("onwards").hidden = !!trial || isDemo || isPreview;
  if (!$("onwards").hidden) {
    const { played, average } = ownSummary(finishedGames());
    $("average").hidden = played < 2; // the first one is this score
    $("average").firstElementChild.textContent = text.yourAverage(average);
  }
  show("end");
  if (more) {
    tickCountdown();
    countdown = setInterval(tickCountdown, 1000);
  } else {
    $("countdown").hidden = $("fresh").hidden = true;
  }
  $("outcome").focus({ preventScroll: true });
  if (arriving) {
    const detail = { total, best: best(), draw: drawTotal };
    document.dispatchEvent(new CustomEvent("end", { detail }));
  }
}

function shareText() {
  const list = results();
  const lines = [
    `LLMle ${language.toUpperCase()} ${trial ? "trial" : `#${number}`}: ${puzzle.theme}`,
    `${titleAt(sum(list))}, ${sum(list)}/${best()}`,
    list.map(({ tier }) => SHARE_MARKS[tier]).join(""),
  ];
  if (location.protocol === "https:") {
    const which = trial ? `trial=${trial}` : `day=${dayText(schedule.start, number)}`;
    // French has its own address, so that chat apps show the link in French.
    const page = language === "fr" ? `fr?${which}` : `?lang=${language}&${which}`;
    lines.push(new URL(page, location.href).href);
  }
  return lines.join("\n");
}

async function share() {
  const message = shareText();
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ text: message });
      tell("share");
      return;
    } catch (error) {
      if (error.name === "AbortError") return; // the player closed the menu
    }
  }
  try {
    await navigator.clipboard.writeText(message);
    $("shared").textContent = text.copied;
  } catch {
    $("shared").textContent = text.copyFailed;
    $("share-text").value = message;
    $("share-text").hidden = false;
    $("share-text").select();
  }
  tell("share");
}

// ---- Wiring ---------------------------------------------------------------

$("play").addEventListener("click", () => {
  // The page may have been open since before a new puzzle came out.
  const isOld = onTime && !results().length && dayNumber(schedule.start) !== openedOn;
  if (isOld) loadNewDay();
  else playNext();
});
$("next").addEventListener("click", playNext);
$("more-words").addEventListener("click", showMoreAnswers);
document.addEventListener("keydown", (event) => {
  // Enter goes on to the next sentence. `repeat` is the press that sent the last
  // word, still held down. A focused button or link already handles Enter itself.
  if (event.key !== "Enter" || $("reveal").hidden) return;
  if (event.repeat) event.preventDefault();
  else if (!event.target.closest("a, button")) {
    event.preventDefault(); // or the same press also submits the next word
    playNext();
  }
});
$("guess").addEventListener("submit", (event) => {
  event.preventDefault();
  finish(false);
});
/**
 * Keep only what a word can contain, with the cursor where it was. Spaces can stay until
 * the word is `done`: people may type an article too, or need to hear that one word is enough.
 */
function tidyWord(done = false) {
  const input = $("word");
  const round = puzzle.rounds[results().length] ?? {};
  if (done) input.value = withoutArticle(input.value, round);
  const unwanted = !done ? /[^\p{L}\p{M}'’\s-]/gu : /[^\p{L}\p{M}'’-]/gu;
  // One character per accented letter, whichever way the keyboard sends it.
  const clean = (part) => part.normalize("NFC").replace(unwanted, "");
  if (clean(input.value) !== input.value) {
    const cursor = clean(input.value.slice(0, input.selectionStart)).length;
    input.value = clean(input.value);
    input.setSelectionRange(cursor, cursor);
  }
  $("mirror").textContent = input.value;
}
$("word").addEventListener("input", (event) => {
  // Phone keyboards build a word in steps. Changing it halfway confuses them.
  if (event.isComposing) $("mirror").textContent = $("word").value;
  else tidyWord();
  $("note").textContent = "";
});
$("word").addEventListener("compositionend", () => tidyWord());
$("languages").addEventListener("click", (event) => {
  const code = event.target.dataset.language;
  if (!code || code === language) return;
  saved.language = code;
  save();
  setLanguage(code);
  if ($("past").hidden) return openToday();
  puzzle = null; // it was in the other language
  history.replaceState(null, "", `${location.pathname}${location.hash}`);
  showPast();
});
$("views").addEventListener("click", ({ target }) => {
  if (!target.dataset.view || target.getAttribute("aria-pressed") === "true") return;
  history.replaceState(null, "", target.dataset.view);
  showPast();
});
$("home").addEventListener("click", (event) => {
  if (trial) return; // the link leads back to the normal game
  event.preventDefault();
  openToday();
});
$("back").addEventListener("click", openToday);
$("to-today").addEventListener("click", openToday);
$("past-today").addEventListener("click", openToday);
// The back button, and links to the past puzzles and stats
addEventListener("popstate", () => {
  if (!schedule || isPreview) return; // a preview is a single day
  if (PAST.includes(location.hash)) return showPast();
  stopClock();
  const code = new URLSearchParams(location.search).get("lang");
  if (known(code) && code !== language) {
    setLanguage(code);
    puzzle = null;
  }
  const n = wantedNumber();
  if (n !== number || !puzzle) open(n);
  else if (leftFrom === "end" && saved.finished[key()]) showEnd(false);
  else showStart();
});
$("versions").addEventListener("click", (event) => {
  if (!event.target.dataset.version) return;
  if (event.target.dataset.version === version) return;
  version = event.target.dataset.version;
  drawStory();
  $("story").classList.add("swapped"); // its sentences appear one by one
});
$("modes").addEventListener("click", ({ target }) => {
  if (!target.dataset.mode || target.dataset.mode === mode) return;
  mode = target.dataset.mode;
  drawSquares();
});
$("draw").addEventListener("click", () => {
  announce(drawWord());
});
// The first word comes by itself, to show what the button does.
$("ai").addEventListener("toggle", () => {
  if ($("ai").open && !$("squares").classList.contains("done")) drawWord();
});
$("again").addEventListener("click", () => {
  delete saved.results[key()];
  delete saved.finished[key()];
  saved.again = { ...saved.again, [key()]: true };
  tell("again");
  leftFrom = "start";
  save();
  showStart();
});
function loadNewDay() {
  if (!isDemo && !trial && !isPreview) history.replaceState(null, "", location.pathname);
  location.reload();
}
$("fresh").addEventListener("click", loadNewDay);
// Phones keep pages open for days. Coming back on a new day loads the new puzzle.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !schedule || dayNumber(schedule.start) === openedOn) return;
  const idle = ["start", "end", "past"].includes(document.body.dataset.screen);
  if (idle) loadNewDay(); // never during a game
});
$("share").addEventListener("click", share);
for (const type of ["pointerdown", "pointermove"]) $("chart").addEventListener(type, pickBar);
$("chart").addEventListener("pointerleave", (event) => {
  if (event.pointerType === "mouse") unpickBar(); // after a tap it stays, so that it can be read
});
$("chart").addEventListener("pointercancel", unpickBar); // the finger was scrolling the page
new ResizeObserver(unpickBar).observe($("scores")); // the bars moved away from the label
document.addEventListener("pointerdown", (event) => {
  if (!event.target.closest("#chart")) unpickBar();
});
$("privacy-link").addEventListener("click", () => {
  drawCounted(); // another tab may have changed it
  $("privacy").showModal();
});
$("count-me").addEventListener("click", () => {
  setCounted(!isCounted());
  drawCounted();
});
$("retry").addEventListener("click", () => retry());

/** Today's date, for a schedule with a single puzzle. */
const todaysDate = () => new Date().toISOString().slice(0, 10);

async function start() {
  try {
    // Always ask the server, or a new puzzle could stay hidden behind an old copy.
    schedule = await fetchOnce("puzzles/schedule.json", "json", { cache: "no-cache" });
  } catch (error) {
    showProblem(error, start);
    return;
  }
  if (isDemo) {
    // Every kind of result in one short puzzle, to check the design.
    const demo = [{ name: "../../demo", theme: "Demo" }];
    schedule = { start: todaysDate(), en: demo, fr: demo };
  }
  if (trial) {
    // Only one puzzle, in one language, and it counts as today's.
    schedule = { start: todaysDate(), [language]: [{ name: `trial-${trial}`, theme: "" }] };
    $("languages").hidden = true;
  }
  openedOn = dayNumber(schedule.start);
  if (isPreview) {
    $("languages").hidden = true; // the list has its own switch
    const wanted = allDays(schedule, language).find(({ n }) => n === Number(asked.get("n")));
    if (!wanted) return location.replace(`all-days.html?lang=${language}`);
    schedule[language][wanted.n - 1] = wanted; // a special day may lie beyond the schedule
    return open(wanted.n);
  }
  if (!isDemo && !trial) {
    countVisit(language, !!saved.started || Object.keys(saved.results).length > 0);
  }
  if (PAST.includes(location.hash)) showPast();
  else open(wantedNumber());
}

/** The puzzle the address asks for, or today's. Never one that isn't out yet. */
function wantedNumber() {
  const n = askedNumber(schedule.start, location.search);
  return n >= 1 && n <= today() ? n : today();
}

const known = (code) => LANGUAGES.includes(code);
const browser = (navigator.language ?? "").slice(0, 2);
setLanguage([asked.get("lang"), saved.language, browser, "en"].find(known));
start();
