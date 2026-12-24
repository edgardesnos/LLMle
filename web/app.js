import {
  articleOf, isWord, match, normalise, score, titleFor, unpack, upTo, withoutArticle,
} from "./rules.js"; // prettier-ignore
import {
  allDays, calendarDay, dateText, dayNumber, extendStreak, monthText, streakDays, todaysNumber,
  untilTomorrow,
} from "./schedule.js"; // prettier-ignore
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
const sum = (list) => list.reduce((total, { points }) => total + points, 0);

// ---- Small helpers --------------------------------------------------------

function element(tag, content = "", className = "") {
  const node = document.createElement(tag);
  node.append(...[content].flat());
  if (className) node.className = className;
  return node;
}

function show(screen) {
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
  $("languages").setAttribute("aria-label", text.language);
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
    history.pushState(null, "", `?lang=${language}&n=${n}`);
    open(n);
  });
  return element("li", row);
}

/** It has its own address, so the browser's back button works. */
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
  $("past-today").hidden = !isToday(today());
  show("past");
  $("past-title").focus({ preventScroll: true });
}

// ---- The start ------------------------------------------------------------

/** Newcomers see an example before the Play button. Later it folds away below it. */
function drawHow() {
  const isNew = !saved.started && !Object.keys(saved.results).length;
  const { sentence, words } = text.example;
  $("example").replaceChildren(`${sentence} `, element("span", element("span", text.missing, "unseen"), "gap"), ".");
  $("example-words").replaceChildren(
    ...words.map(([word, why, points]) =>
      element("li", [
        element("b", word),
        " ",
        element("span", why, "why"),
        " ",
        element("span", `${points} ${text.points(points)}`, "worth"),
      ]),
    ),
  );
  $("how").open = isNew;
  $("start").toggleAttribute("data-new", isNew);
}

function showStart() {
  const done = results().length;
  const total = puzzle.rounds.length;
  drawSteps();
  $("date").textContent = dateText(schedule.start, number, text.locale, { weekday: true });
  $("theme").textContent = curly(puzzle.theme);
  $("made").textContent = `${puzzle.intro ? text.readsIntro : text.readsSentence} ${text.made}`;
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
  tidyWord(true);
  const typed = $("word").value;
  const round = puzzle.rounds[results().length];
  const guess = match(typed, round, words, language);
  const filler = guess.index === null && isFiller(typed);
  if ((!guess.understood || filler) && !timeUp) {
    $("note").textContent = filler ? text.filler(typed) : typed ? text.unknown : "";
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

/** Lengthen the list to `count` answers. The player's own comes last if it is further down. */
function listAnswers(round, index, count) {
  const list = $("words");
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
  // Far down the list, words are worth nothing.
  $("more-words").hidden =
    count >= round.answers.length || !score({ index: count }, round).points;
}

function showMoreAnswers(event) {
  const played = results();
  const count = $("words").querySelectorAll("li:not(.gap)").length + MORE;
  listAnswers(puzzle.rounds[played.length - 1], played.at(-1).index, count);
  const shown = $("words").querySelectorAll("li:not(.gap)").length;
  $("announce").textContent = text.nowShown(shown);
  // After a click, Enter should go on to the next sentence, not press this again.
  if (event.detail) event.currentTarget.blur();
  else if ($("more-words").hidden) $("next").focus(); // or the keyboard loses its place
}

function showReveal(round, result, timeUp) {
  const { answers, jackpot } = round;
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
  listAnswers(round, index, TOP);
  $("jackpot").replaceChildren(`${text.jackpotWas} `, element("b", [article(round, jackpot), curly(answers[jackpot][0])]));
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

let version = "yours"; // whose words the story shows

/** What the card says about the word that ends sentence `i`. */
function aboutWord(i) {
  const round = puzzle.rounds[i];
  const { answers } = round;
  const result = results()[i];
  const { index, points, tier } = result;
  const worth = `${points} ${text.points(points)}`;
  const place = (rank) =>
    `${text.standing(rank + 1, answers.length)} (${percent(answers[rank][2])})`;
  if (version === "machines") {
    const word = result.word ? [article(round, index), curly(result.word)] : text.noWord;
    return [
      element("b", place(0)),
      element("span", [`${text.yourWord} `, element("i", word), `, ${worth}`]),
    ];
  }
  const lines = [element("b", `${text.tiers[tier]}, ${worth}`)];
  lines.push(element("span", index === null ? remark(result, round, false) : place(index)));
  if (index !== 0) {
    const first = element("i", [article(round, 0), curly(answers[0][0])]);
    lines.push(element("span", [`${text.aiFirst} `, first]));
  }
  return lines;
}

/** Highlight a word of the story and show its card, or nothing for null. */
function pick(word) {
  const card = $("about");
  const before = $("story").querySelector(".picked");
  if (word && word === before) return;
  before?.classList.remove("picked");
  before?.removeAttribute("aria-describedby");
  $("steps").querySelector(".picked")?.classList.remove("picked");
  card.hidden = !word;
  if (!word) return;
  word.classList.add("picked");
  word.setAttribute("aria-describedby", "about");
  $("steps").children[word.dataset.sentence]?.classList.add("picked");
  card.replaceChildren(...aboutWord(Number(word.dataset.sentence)));

  // Above the word, or below if the window has no room there.
  const frame = card.parentElement.getBoundingClientRect();
  const lines = word.getClientRects(); // two when the word is split over lines
  const above = lines[0].top - card.offsetHeight - 12;
  const line = above >= 0 ? lines[0] : lines[lines.length - 1];
  const top = above >= 0 ? above : line.bottom + 12;
  const middle = line.left + line.width / 2 - frame.left;
  const left = Math.min(middle - card.offsetWidth / 2, frame.width - card.offsetWidth);
  card.style.left = `${Math.max(left, 0)}px`;
  card.style.top = `${top - frame.top}px`;
}

/** The ten sentences as one text, ending in the player's words or the AI's. */
function drawStory() {
  pick(null);
  for (const button of $("versions").children) {
    button.setAttribute("aria-pressed", button.dataset.version === version);
  }
  const parts = puzzle.intro ? [element("em", curly(puzzle.intro)), " "] : [];
  results().forEach((result, i) => {
    const round = puzzle.rounds[i];
    let word = element("span", curly(round.answers[0][0]), "told-word");
    if (version === "yours") {
      const { points, tier } = result;
      const seen = element("sup", `${points}\u00a0${text.pts(points)}`);
      seen.setAttribute("aria-hidden", "true");
      const heard = element("span", ` (${points} ${text.points(points)})`, "unseen");
      const typed = element("span", curly(result.word || text.noWord), result.word ? "" : "none");
      word = element("span", [typed, seen, heard], "told-word");
      word.dataset.tier = tier;
    }
    word.dataset.sentence = i;
    word.style.setProperty("--i", i);
    word.tabIndex = 0;
    word.setAttribute("role", "button");
    const index = version === "yours" ? result.index : 0;
    parts.push(`${curly(upTo(round, index))} `, word, ". ");
  });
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
  const title = titleAt(points);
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
    const which = trial ? `trial=${trial}` : `n=${number}`;
    lines.push(`${location.origin}${location.pathname}?lang=${language}&${which}`);
  }
  return lines.join("\n");
}

async function share() {
  const message = shareText();
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ text: message });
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
}

// ---- Wiring ---------------------------------------------------------------

$("play").addEventListener("click", playNext);
$("next").addEventListener("click", playNext);
$("more-words").addEventListener("click", showMoreAnswers);
document.addEventListener("keydown", (event) => {
  // Enter goes on to the next sentence. `repeat` is the press that sent the last
  // word, still held down. A focused button already handles Enter itself.
  if (event.key !== "Enter" || $("reveal").hidden) return;
  if (event.repeat) event.preventDefault();
  else if (event.target.tagName !== "BUTTON") {
    event.preventDefault(); // or the same press also submits the next word
    playNext();
  }
});
$("guess").addEventListener("submit", (event) => {
  event.preventDefault();
  finish(false);
});
/**
 * Keep only what a word can contain, with the cursor where it was. After "un/une" people
 * may type the article too, so it can stay until the word is `done`.
 */
function tidyWord(done = false) {
  const input = $("word");
  const round = puzzle.rounds[results().length] ?? {};
  if (done) input.value = withoutArticle(input.value, round);
  const unwanted = round.endings && !done ? /[^\p{L}\p{M}'’ -]/gu : /[^\p{L}\p{M}'’-]/gu;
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
  history.replaceState(null, "", `${location.pathname}#past-puzzles`);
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
// The back button, and links to "#past-puzzles"
addEventListener("popstate", () => {
  if (!schedule || isPreview) return; // a preview is a single day
  if (location.hash === "#past-puzzles") return showPast();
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
  $("story").classList.add("swapped"); // the new words appear one by one
});
// The words of the story can be hovered, tapped or reached with Tab.
const toldWord = (event) => event.target.closest?.(".told-word") ?? null;
const tabbedWord = () => $("story").querySelector(":focus-visible");
$("story").addEventListener("pointerover", (event) => {
  if (event.pointerType === "mouse") pick(toldWord(event) ?? tabbedWord());
});
$("story").addEventListener("pointerleave", (event) => {
  if (event.pointerType === "mouse") pick(tabbedWord());
});
$("story").addEventListener("focusin", (event) => pick(toldWord(event)));
$("story").addEventListener("focusout", () => pick(null));
$("story").addEventListener("click", (event) => pick(toldWord(event)));
$("story").addEventListener("keydown", (event) => {
  if (event.key === "Escape") pick(null);
  else if (event.key === "Enter" || event.key === " ") {
    event.preventDefault(); // Space would scroll
    pick(toldWord(event));
    // Screen readers may have read the word before its card was there.
    $("announce").textContent = [...$("about").children].map((line) => line.textContent).join(". ");
  }
});
document.addEventListener("pointerdown", (event) => {
  if (!toldWord(event)) pick(null); // a tap elsewhere closes the card
});
addEventListener("resize", () => pick(null));
$("again").addEventListener("click", () => {
  delete saved.results[key()];
  delete saved.finished[key()];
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
$("retry").addEventListener("click", () => retry());

/** Today's date, for a schedule with a single puzzle. */
function localDay() {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
}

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
    schedule = { start: localDay(), en: demo, fr: demo };
  }
  if (trial) {
    // Only one puzzle, in one language, and it counts as today's.
    schedule = { start: localDay(), [language]: [{ name: `trial-${trial}`, theme: "" }] };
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
  if (location.hash === "#past-puzzles") showPast();
  else open(wantedNumber());
}

/** The puzzle the address asks for, or today's. Never one that isn't out yet. */
function wantedNumber() {
  const n = Number(new URLSearchParams(location.search).get("n"));
  return Number.isInteger(n) && n >= 1 && n <= today() ? n : today();
}

const known = (code) => LANGUAGES.includes(code);
const browser = (navigator.language ?? "").slice(0, 2);
setLanguage([asked.get("lang"), saved.language, browser, "en"].find(known));
start();
