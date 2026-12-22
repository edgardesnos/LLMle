// Tactile reveal effects for LLMle (editorial foil burst on jackpot,
// crisp spark on bullseye, and snappy point roll-up).
// Purely cosmetic: the game works identically without this script, and
// all effects stand down when prefers-reduced-motion is enabled.

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const canvas = document.getElementById("celebration");
const ctx = canvas ? canvas.getContext("2d") : null;

let burstFrame = 0;
let countFrame = 0;

function stopEffects() {
  cancelAnimationFrame(burstFrame);
  cancelAnimationFrame(countFrame);
  burstFrame = 0;
  countFrame = 0;
  if (canvas && ctx) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
}

/** Animate the numeric lead text node of #points without disturbing <small>. */
function countUpPoints(target, duration, shouldPop) {
  const el = document.getElementById("points");
  if (!el || target <= 0) return;
  const textNode = el.firstChild;
  if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return;

  el.classList.remove("pop");
  const start = performance.now();

  function step(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    textNode.nodeValue = String(Math.round(target * eased));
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

/** Launch a short geometric foil burst anchored to the verdict plaque. */
function launchBurst(tier) {
  if (!canvas || !ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const card = document.querySelector(".verdict-card");
  const rect = card ? card.getBoundingClientRect() : { left: w * 0.2, width: w * 0.6, top: h * 0.25, height: 120 };
  const originX = rect.left + rect.width * 0.45;
  const originY = rect.top + Math.min(rect.height * 0.45, 90);

  const isJackpot = tier === "jackpot";
  const count = isJackpot ? 68 : 20;
  const palette = isJackpot
    ? ["#f7cb4d", "#e6a817", "#fff2b2", "#d48d00", "#171614"]
    : ["#0b5d4b", "#1e825b", "#91b5a9", "#171614"];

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

document.addEventListener("reveal", (event) => {
  stopEffects();
  if (reducedMotion.matches) return;

  const { tier, points } = event.detail ?? {};
  if (tier === "jackpot") {
    countUpPoints(points, 500, true);
    launchBurst("jackpot");
  } else if (tier === "bullseye") {
    countUpPoints(points, 340, true);
    launchBurst("bullseye");
  } else if (points > 0) {
    countUpPoints(points, 240, false);
  }
});

// Clear canvas cleanly if the user navigates away from reveal quickly
const observer = new MutationObserver(() => {
  if (document.body.dataset.screen !== "reveal") stopEffects();
});
observer.observe(document.body, { attributes: true, attributeFilter: ["data-screen"] });
