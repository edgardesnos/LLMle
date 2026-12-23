import { isWord, match, normalise, score, unpack } from "./rules.js";
import { dateText, dayNumber, todaysNumber } from "./schedule.js";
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
const saved = load();

function load() {
  const empty = { results: {}, finished: {} };
  if (isDemo) return empty;
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem("llmle")) };
  } catch {
    return empty;
  }
}

function save() {
  if (isDemo) return;
  try {
    localStorage.setItem("llmle", JSON.stringify(saved));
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
let retry = start; // what "Try again" does

const key = (n = number) => `${language}/${schedule[language][n - 1].name}`;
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
  text = TEXT[code];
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
  stopClock();
  number = n;
  puzzle = null;
  $("message").textContent = text.loading;
  $("retry").hidden = true;
  show("problem");
  try {
    const loaded = await Promise.all([
      fetchOnce(`puzzles/${key()}.json`, "json"),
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

function showProblem(error, again) {
  console.error(error);
  retry = again;
  $("message").textContent = text.failed;
  $("retry").hidden = false;
  show("problem");
}

/** Today's puzzle, or another go at loading the schedule if that failed. */
function openToday() {
  // Leave a shared link behind, so reloading doesn't go back to its puzzle.
  if (!isDemo && !trial) history.replaceState(null, "", location.pathname);
  if (schedule) open(today());
  else start();
}

const model = () => puzzle.model.replaceAll(" ", "\u00a0"); // never split "Llama 3.1 8B"

const today = () => todaysNumber(schedule, language);

/** False once the puzzles have run out. Then `today()` is an old one. */
const isToday = (n) => n === dayNumber(schedule.start);

const RECENT = 7; // past puzzles listed before "Show all"
let showAll = false;

function archiveRow(n) {
  const played = results(n);
  let state = text.notPlayed;
  if (played.length) {
    const points = sum(played);
    state = saved.finished[key(n)] ? `${points} ${text.points(points)}` : text.started;
  }
  const pause = () => element("span", ", ", "unseen"); // for screen readers
  const date = element("span", dateText(schedule.start, n, text.locale), "date");
  const what = element("span", [date, pause(), curly(schedule[language][n - 1].theme)]);
  const link = element("button", [what, pause(), element("span", state, "state")]);
  link.type = "button";
  link.addEventListener("click", () => open(n));
  return element("li", link);
}

/** Every earlier puzzle, newest first. Shown on the start and end screens. */
function drawArchive(parent) {
  const past = [];
  for (let n = today(); n >= 1; n--) if (n !== number && !isToday(n)) past.push(n);
  const listed = showAll ? past : past.slice(0, RECENT);
  const archive = $("archive");
  archive.querySelector("ol").replaceChildren(...listed.map(archiveRow));
  archive.hidden = !past.length;
  $("show-all").textContent = text.showAll(past.length);
  $("show-all").hidden = listed.length === past.length;
  if (archive.parentElement !== parent) parent.append(archive);
}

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
  $("pitch").textContent = puzzle.intro ? `${text.pitch} ${text.withIntro}` : text.pitch;
  $("made").textContent = puzzle.intro ? "" : text.made;
  $("opponent").textContent =
    isToday(number) ? text.today(model()) : text.earlier(model());
  drawHow();
  $("play").textContent =
    done >= total ? text.seeResult : done ? text.resume(done + 1) : text.play;
  $("to-today").hidden = number === today() || !isToday(today());
  drawArchive(document.querySelector("#start .aside"));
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
  const heard = puzzle.intro ? `${puzzle.intro}. ${sentence}` : sentence;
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
  if (results().length >= puzzle.rounds.length) saved.finished[key()] = true;
  save();
  showReveal(round, result, timeUp);
}

// ---- Showing what the AI thought ------------------------------------------

function sentenceWith(round, result) {
  const word = element("span", curly(result.word), "yours word-in");
  if (!result.word) word.append(element("span", text.noWord, "unseen"));
  return [`${curly(round.sentence)} `, element("span", [word, "."], "keep")];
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

  const ranks = [...answers.slice(0, 5).keys()];
  if (index !== null && index >= 5) ranks.push(index);
  $("words").replaceChildren(
    ...ranks.map((rank, i) => {
      const [word, , prob] = answers[rank];
      const label = element("span", curly(word), "word");
      const worth = score({ index: rank }, round);
      const row = element("li", [
        element("span", `${rank + 1}`, "rank"),
        label,
        element("span", percent(prob), "chance"),
        element("span", `${worth.points}`, "worth"),
      ]);
      row.dataset.tier = worth.tier;
      row.style.setProperty("--score", worth.points / 100);
      row.style.setProperty("--i", i);
      if (rank === index) {
        row.classList.add("yours");
        const mark = (sign) => element("span", sign, "unseen"); // for screen readers
        label.append(" ", element("span", [mark("("), text.you, mark(")")], "you"));
      }
      if (rank >= 5) row.classList.add("gap");
      return row;
    }),
  );
  $("jackpot").replaceChildren(`${text.jackpotWas} `, element("b", curly(answers[jackpot][0])));
  $("total").replaceChildren(`${text.total} `, element("b", `${sum(results())}`));
  $("next").textContent = done < total ? text.next : text.finish;

  show("reveal");
  screen.classList.remove("arrive");
  void screen.offsetWidth; // restarts the animations
  screen.classList.add("arrive");
  $("result").focus({ preventScroll: true }); // screen readers start reading here
  document.dispatchEvent(new CustomEvent("reveal", { detail: { tier, points, index } }));
}

// ---- The end --------------------------------------------------------------

const best = () => 100 * puzzle.rounds.length;

function showEnd() {
  const list = results().slice(0, puzzle.rounds.length);
  $("end-theme").textContent = curly(puzzle.theme);
  $("score").textContent = sum(list);
  $("versus").textContent = `${text.outOf(best())} ${text.against(model())}`;
  $("shared").textContent = "";
  $("share-text").hidden = true;
  $("back").hidden = number === today() || !isToday(today());
  $("story").setAttribute("aria-label", text.yourWords);
  $("story").replaceChildren(
    ...list.map((result, i) => {
      const line = element("span", sentenceWith(puzzle.rounds[i], result));
      const got = element("span", `${result.points}`, `got ${result.tier}`);
      const row = element("li", [got, line]);
      row.dataset.tier = result.tier;
      row.style.setProperty("--score", result.points / 100);
      return row;
    }),
  );
  drawSteps();
  drawArchive($("end"));
  show("end");
  $("outcome").focus({ preventScroll: true });
}

function shareText() {
  const list = results();
  const lines = [
    `LLMle ${language.toUpperCase()} ${trial ? "trial" : `#${number}`}: ${puzzle.theme}`,
    `${sum(list)}/${best()} ${text.against(puzzle.model)}`,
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
/** Keep only what a word can contain, with the cursor where it was. */
function tidyWord() {
  const input = $("word");
  // One character per accented letter, whichever way the keyboard sends it.
  const clean = (part) => part.normalize("NFC").replace(/[^\p{L}\p{M}'’-]/gu, "");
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
$("word").addEventListener("compositionend", tidyWord);
$("languages").addEventListener("click", (event) => {
  const code = event.target.dataset.language;
  if (!code || code === language) return;
  saved.language = code;
  save();
  setLanguage(code);
  openToday();
});
$("home").addEventListener("click", (event) => {
  if (trial) return; // the link leads back to the normal game
  event.preventDefault();
  openToday();
});
$("back").addEventListener("click", openToday);
$("to-today").addEventListener("click", openToday);
$("show-all").addEventListener("click", () => {
  const next = $("archive").querySelectorAll("li").length;
  showAll = true;
  drawArchive($("archive").parentElement);
  $("archive").querySelectorAll("li button")[next]?.focus(); // the button is gone
});
$("again").addEventListener("click", () => {
  delete saved.results[key()];
  delete saved.finished[key()];
  save();
  showStart();
});
// Phones keep pages open for days. Coming back on a new day loads the new puzzle.
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !schedule || dayNumber(schedule.start) === openedOn) return;
  if ($("start").hidden && $("end").hidden) return; // don't interrupt a game
  if (!isDemo && !trial) history.replaceState(null, "", location.pathname);
  location.reload();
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
  const n = Number(asked.get("n"));
  open(Number.isInteger(n) && n >= 1 && n <= today() ? n : today());
}

const known = (code) => LANGUAGES.includes(code);
const browser = (navigator.language ?? "").slice(0, 2);
setLanguage([asked.get("lang"), saved.language, browser, "en"].find(known));
start();
