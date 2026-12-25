// Tactile reveal effects for LLMle (editorial foil burst on jackpot,
// crisp spark on bullseye, snappy point roll-up, and the climb from human
// to machine on the final screen).
// Purely cosmetic: the game works identically without this script, and
// all effects stand down when prefers-reduced-motion is enabled.

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canvas = document.getElementById("celebration");
const ctx = canvas ? canvas.getContext("2d") : null;

let burstFrame = 0;
let countFrame = 0;
let slides = []; // running animations of a list that gets longer

function stopSlides() {
  for (const slide of slides) slide.cancel();
  slides = [];
}

function stopEffects() {
  stopSlides();
  cancelAnimationFrame(burstFrame);
  cancelAnimationFrame(countFrame);
  burstFrame = 0;
  countFrame = 0;
  if (canvas && ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

/** Animate the numeric lead text node of #points without disturbing <small>, and the total. */
function countUpPoints(target, total, duration, shouldPop) {
  const el = document.getElementById("points");
  const sum = document.querySelector("#total b");
  if (!el || target <= 0) return;
  const textNode = el.firstChild;
  if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return;

  el.classList.remove("pop");
  const start = performance.now();

  function step(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const reached = Math.round(target * eased);
    textNode.nodeValue = String(reached);
    sum.textContent = String(total - target + reached);
    if (t < 1) {
      countFrame = requestAnimationFrame(step);
    } else {
      textNode.nodeValue = String(target);
      if (shouldPop) {
        void el.offsetWidth;
        el.classList.add("pop");
      }
    }
  }

  countFrame = requestAnimationFrame(step);
}

/** Launch a short geometric foil burst anchored to the verdict plaque, or to `anchor`. */
function launchBurst(tier, anchor = ".verdict-card") {
  if (!canvas || !ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const card = document.querySelector(anchor);
  const rect = card ? card.getBoundingClientRect() : { left: w * 0.2, width: w * 0.6, top: h * 0.25, height: 120 };
  const originX = rect.left + rect.width * 0.45;
  const originY = rect.top + Math.min(rect.height * 0.45, 90);

  const isJackpot = tier === "jackpot";
  const isDark = document.documentElement.dataset.theme === "dark";
  const count = isJackpot ? 68 : 20;
  const palette = isJackpot
    ? ["#f7cb4d", "#e6a817", "#fff2b2", "#d48d00"]
    : isDark
      ? ["#7fd6bf", "#35a98d", "#c4ebe0"]
      : ["#0b5d4b", "#1e825b", "#91b5a9"];
  palette.push(isDark ? "#f0ebe0" : "#171614"); // --ink

  const particles = Array.from({ length: count }, (_, i) => {
    const spread = isJackpot ? Math.PI * 1.65 : Math.PI * 1.4;
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * spread;
    const speed = isJackpot ? 4.2 + Math.random() * 8.2 : 3.2 + Math.random() * 4.4;
    return {
      x: originX + (Math.random() - 0.5) * Math.min(rect.width * 0.5, 160),
      y: originY + (Math.random() - 0.5) * 24,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - (isJackpot ? 2.4 : 1.0),
      size: isJackpot ? 5 + Math.random() * 6 : 3.5 + Math.random() * 3.5,
      shape: i % 3 === 0 ? "diamond" : i % 3 === 1 ? "ribbon" : "dot",
      color: palette[i % palette.length],
      rot: Math.random() * Math.PI * 2,
      vrot: (Math.random() - 0.5) * 0.22,
      spin: Math.random() * Math.PI,
      vspin: 0.1 + Math.random() * 0.14,
      life: 1,
      decay: isJackpot ? 0.0085 + Math.random() * 0.006 : 0.018 + Math.random() * 0.01,
    };
  });

  function frame() {
    ctx.clearRect(0, 0, w, h);
    let alive = 0;

    for (const p of particles) {
      if (p.life <= 0) continue;
      alive++;
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.982;
      p.vy = p.vy * 0.985 + (isJackpot ? 0.22 : 0.18);
      p.rot += p.vrot;
      p.spin += p.vspin;
      p.life -= p.decay;

      const alpha = Math.max(0, Math.min(1, p.life * 1.6));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.max(0.22, Math.abs(Math.cos(p.spin))));
      ctx.fillStyle = p.color;

      if (p.shape === "diamond") {
        const s = p.size;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.72, 0);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.72, 0);
        ctx.closePath();
        ctx.fill();
      } else if (p.shape === "ribbon") {
        ctx.fillRect(-p.size * 0.85, -p.size * 0.28, p.size * 1.7, p.size * 0.56);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    if (alive > 0) {
      burstFrame = requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, w, h);
      burstFrame = 0;
    }
  }

  burstFrame = requestAnimationFrame(frame);
}

// ---- Unfolding the explanations -------------------------------------------

const folds = new Map(); // the running animation of each <details>

function stopFolding(details) {
  folds.get(details)?.cancel();
  folds.delete(details);
  details.classList.remove("folding", "closing");
}

/** Browsers show and hide the text of a <details> at once. This moves its height. */
for (const details of document.querySelectorAll("#start details")) {
  const summary = details.querySelector("summary");
  summary.addEventListener("click", (event) => {
    if (reducedMotion.matches) return;
    event.preventDefault();
    const from = details.offsetHeight; // halfway, if it is still moving
    const opening = !details.open || details.classList.contains("closing");
    if (!opening && details.id === "ai") stopDraw();
    stopFolding(details);
    details.classList.toggle("closing", !opening);
    details.open = true; // its text must stay visible until it is folded
    const folded = summary.offsetHeight + details.offsetHeight - details.clientHeight;
    const to = opening ? details.offsetHeight : folded;
    details.classList.add("folding");
    const fold = details.animate([{ height: `${from}px` }, { height: `${to}px` }], {
      duration: 320,
      easing: "cubic-bezier(0.22, 1, 0.36, 1)",
    });
    folds.set(details, fold);
    fold.onfinish = () => {
      details.open = opening;
      stopFolding(details);
    };
  });
}

// ---- The AI picks a word ---------------------------------------------------

let hops = 0; // the timer of the next hop
let settle = () => {}; // puts the word that was drawn in the sentence

function stopDraw() {
  clearTimeout(hops);
  settle();
  settle = () => {};
  document.getElementById("ai").classList.remove("drawing");
  document.querySelector("#squares .hop")?.classList.remove("hop");
}

/** Another example, or other settings: the word that was drawn no longer counts. */
document.addEventListener("undraw", () => {
  settle = () => {};
  stopDraw();
});

/** Hop over the squares, slower and slower, before showing the word that was drawn. */
document.addEventListener("draw", ({ detail: { word } }) => {
  settle = () => {}; // the last word is no longer the one
  stopDraw();
  if (reducedMotion.matches) return;
  const squares = [...document.getElementById("squares").children];
  const gap = document.querySelector("#ai .gap");
  document.getElementById("ai").classList.add("drawing");
  settle = () => (gap.textContent = word);
  let wait = 45;
  const hop = () => {
    document.querySelector("#squares .hop")?.classList.remove("hop");
    if (wait > 210) return stopDraw();
    const square = squares[Math.floor(Math.random() * squares.length)];
    square.classList.add("hop");
    gap.textContent = square.dataset.word;
    hops = setTimeout(hop, wait);
    wait *= 1.14;
  };
  hop();
});

// ---- A longer list of answers ---------------------------------------------

const SLIDE = 650;
let places = new Map(); // what moves down when answers are added, and where it was
let listed = 0; // answers in the list before that
let indent = 0; // where its words started

/** Where the words start in the list, which changes when the ranks get a fourth digit. */
function wordsIndent() {
  const list = document.getElementById("words");
  const word = list.querySelector(".word");
  // From the list, because a scrollbar that appears moves the whole page.
  return word.getBoundingClientRect().left - list.getBoundingClientRect().left;
}

/** Tops of the player's row and what is below the list, measured from the list. */
function measurePlaces() {
  const list = document.getElementById("words");
  const from = list.getBoundingClientRect().top;
  const moving = {
    own: list.querySelector(".yours"),
    button: document.getElementById("more-words"),
    jackpot: document.getElementById("jackpot"),
  };
  return new Map(
    Object.entries(moving)
      .filter(([, node]) => node?.getClientRects().length) // only what is on the page
      .map(([name, node]) => [name, { node, top: node.getBoundingClientRect().top - from }]),
  );
}

document.addEventListener("lengthen", () => {
  places = measurePlaces(); // halfway through a slide, this is where things are now
  listed = document.querySelectorAll("#words li:not(.gap)").length;
  indent = wordsIndent();
});

/** Slide them down to their new places, while each new answer fades in once passed. */
document.addEventListener("lengthened", () => {
  if (reducedMotion.matches) return;
  // Nothing may be moving while the new places are measured.
  stopSlides();
  if (places.has("own")) document.querySelector("#words .yours").classList.add("moved");
  const now = measurePlaces();
  for (const [name, { node, top }] of now) {
    const before = places.get(name)?.top ?? top;
    if (Math.abs(before - top) < 1) continue;
    const slide = node.animate(
      [
        { translate: `0 ${before - top}px`, zIndex: 1 },
        { translate: "0 0", zIndex: 1 },
      ],
      { duration: SLIDE, easing: "cubic-bezier(0.33, 1, 0.68, 1)" }, // 1 - (1 - t)³
    );
    slides.push(slide);
  }

  const shift = indent - wordsIndent();
  if (Math.abs(shift) >= 1) {
    // Only the rows on screen: there are a thousand by now. This happens once in a list,
    // so another press lets it finish.
    for (const word of document.querySelectorAll("#words .word")) {
      const { top, bottom } = word.getBoundingClientRect();
      if (bottom < 0 || top > innerHeight) continue;
      word.animate([{ translate: `${shift}px 0` }, { translate: "0 0" }], {
        duration: 350,
        easing: "cubic-bezier(0.33, 1, 0.68, 1)",
      });
    }
  }

  const edge = ["button", "jackpot"].find((name) => now.has(name));
  if (!edge) return; // the last answers after a jackpot, which has no strip below the list
  const start = places.get(edge).top;
  const distance = now.get(edge).top - start;
  if (distance <= 0) return; // a short last batch, where the button's space is enough
  const list = document.getElementById("words");
  const from = list.getBoundingClientRect().top;
  for (const row of [...list.children].slice(listed)) {
    const passed = (row.getBoundingClientRect().bottom - from - start) / distance;
    const share = Math.min(Math.max(passed, 0), 1);
    row.style.setProperty("--wait", `${Math.round(SLIDE * (1 - Math.cbrt(1 - share)))}ms`);
  }
});

// ---- The final climb ------------------------------------------------------

let climb = null; // { frame, skip } while the marker is moving

function stopClimb() {
  if (!climb) return;
  cancelAnimationFrame(climb.frame);
  climb.skip.abort();
  climb = null;
  document.getElementById("title").style.minHeight = "";
  document.getElementById("count").style.minWidth = "";
}

/** Height of the tallest title on the way, so that the page below never moves. */
function tallestTitle(total, draw) {
  const title = document.getElementById("title");
  let tallest = 0;
  for (let i = 0; i <= 50; i++) {
    const before = title.textContent;
    draw((total * i) / 50);
    if (title.textContent !== before || i === 0) {
      tallest = Math.max(tallest, title.offsetHeight);
    }
  }
  return tallest;
}

function land(total, draw) {
  const title = document.getElementById("title");
  const reserved = title.offsetHeight;
  stopClimb();
  draw(total);
  const settled = title.offsetHeight;
  if (reserved > settled) {
    title.animate([{ minHeight: `${reserved}px` }, { minHeight: `${settled}px` }], {
      duration: 260,
      easing: "ease-out",
    });
  }
  const marker = document.querySelector("#scale .marker");
  const color = getComputedStyle(marker).backgroundColor;
  marker.animate(
    [
      { scale: 1, boxShadow: `0 0 0 1.5px ${color}` },
      { scale: 1.35, boxShadow: `0 0 0 7px ${color}`, offset: 0.35 },
      { scale: 1, boxShadow: "0 0 0 16px transparent" },
    ],
    { duration: 520, easing: "ease-out" },
  );
  document
    .getElementById("count")
    .animate([{ scale: 1 }, { scale: 1.16, offset: 0.4 }, { scale: 1 }], {
      duration: 320,
      easing: "ease-out",
    });
}

/**
 * Move the marker from 0 to the total. `draw` shows any number of points with its
 * title, so all three stay together. Past the best score without jackpots, the marker
 * waits at the end of the line and then jumps off it.
 */
function startClimb({ total, best, draw }) {
  stopClimb();
  if (total <= 0) return;
  const shown = document.getElementById("title-now");
  const along = Math.min(total, best);
  const duration = 2400; // the same for every score
  const wait = 380;
  const leap = total > best ? 450 : 0;

  document.getElementById("title").style.minHeight = `${tallestTitle(total, draw)}px`;
  const count = document.getElementById("count");
  count.style.minWidth = `${count.offsetWidth}px`; // or the text beside it moves
  draw(0);
  const skip = new AbortController();
  climb = { frame: 0, skip };
  let start = null;
  let burst = false;

  function step(now) {
    start ??= now;
    const time = now - start;
    const before = shown.textContent;
    if (time < duration) {
      // Speeds up, then slows down into the score. On its way past the end it only
      // speeds up, and hits the end of the line at full speed.
      const t = time / duration;
      const slowing = !leap && t > 0.5;
      draw(along * (leap ? t ** 2 : slowing ? 1 - 2 * (1 - t) ** 2 : 2 * t ** 2));
    } else if (leap && time < duration + wait) {
      draw(along);
    } else if (leap && time < duration + wait + leap) {
      if (!burst) launchBurst("jackpot", "#scale .marker");
      burst = true;
      const t = (time - duration - wait) / leap;
      draw(along + (total - along) * Math.max(1 - (1 - t) ** 3, 0.001));
    } else {
      return land(total, draw);
    }
    if (shown.textContent !== before) {
      shown.animate([{ opacity: 0, translate: "0 0.22em" }, { opacity: 1, translate: "0 0" }], {
        duration: 190,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
      });
    }
    climb.frame = requestAnimationFrame(step);
  }
  climb.frame = requestAnimationFrame(step);

  // A tap or key skips to the result, but not the one that opened this screen. On
  // release, because the buttons may move up and a press must still hit them.
  const finish = () => start !== null && land(total, draw);
  document.addEventListener("pointerup", finish, { signal: skip.signal });
  document.addEventListener(
    "keydown",
    ({ key, repeat }) => !repeat && ["Enter", " ", "Escape"].includes(key) && finish(),
    { signal: skip.signal },
  );
}

document.addEventListener("end", (event) => {
  if (!reducedMotion.matches) startClimb(event.detail);
});

document.addEventListener("reveal", (event) => {
  stopEffects();
  if (reducedMotion.matches) return;

  const { tier, points, total } = event.detail;
  if (tier === "jackpot") {
    countUpPoints(points, total, 500, true);
    launchBurst("jackpot");
  } else if (tier === "bullseye") {
    countUpPoints(points, total, 340, true);
    launchBurst("bullseye");
  } else if (points > 0) {
    countUpPoints(points, total, 240, false);
  }
});

// Clear canvas cleanly if the user navigates away quickly
const observer = new MutationObserver(() => {
  const { screen } = document.body.dataset;
  if (screen !== "reveal") stopEffects();
  if (screen !== "end") stopClimb();
  if (screen !== "start") stopDraw();
  if (screen !== "start") for (const details of [...folds.keys()]) stopFolding(details);
});
observer.observe(document.body, { attributes: true, attributeFilter: ["data-screen"] });
