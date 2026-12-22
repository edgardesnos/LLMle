// A jackpot makes it rain golden letter tiles.
document.addEventListener("reveal", ({ detail }) => {
  document.getElementById("rain")?.remove();
  if (detail.tier !== "jackpot") return;
  const rain = document.createElement("div");
  rain.id = "rain";
  rain.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 40; i++) {
    const tile = document.createElement("i");
    tile.textContent = "JACKPOT"[i % 7];
    tile.style.cssText = `--x:${Math.random()};--w:${1.4 + Math.random() * 1.6}rem;--t:${1.1 + Math.random() * 0.8}s;--d:${0.3 + Math.random() * 0.6}s;--turn:${Math.random() * 720 - 360}deg`;
    rain.append(tile);
  }
  document.body.append(rain);
  setTimeout(() => rain.remove(), 3000);
});
// Leaving the result early takes the rain along.
new MutationObserver(() => {
  if (document.body.dataset.screen !== "reveal") document.getElementById("rain")?.remove();
}).observe(document.body, { attributeFilter: ["data-screen"] });
