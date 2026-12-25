// Light or dark. The page follows the device until the player picks with the button.
// Not a module: it must run before the page is drawn, or a dark page would flash white.
(() => {
  const STORE = "llmle-theme"; // only set when the player wants the other one than the device
  const GROUND = { light: "#f7f4ee", dark: "#1c1a17" }; // --ground in style.css
  const root = document.documentElement;
  const device = matchMedia("(prefers-color-scheme: dark)");
  let picked = null;

  function load() {
    try {
      picked = localStorage.getItem(STORE);
    } catch {
      // Private windows may refuse. Then the choice lasts until the page closes.
    }
    apply();
  }

  const deviceTheme = () => (device.matches ? "dark" : "light");

  function apply() {
    const theme = Object.hasOwn(GROUND, picked) ? picked : deviceTheme();
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", GROUND[theme]);
    document.getElementById("dark")?.setAttribute("aria-pressed", theme === "dark");
  }

  function toggle(event) {
    // After a click, Enter should go on to the next sentence and not press this again.
    if (event.detail) event.currentTarget.blur();
    const wanted = root.dataset.theme === "dark" ? "light" : "dark";
    picked = wanted === deviceTheme() ? null : wanted;
    apply();
    try {
      if (picked) localStorage.setItem(STORE, picked);
      else localStorage.removeItem(STORE);
    } catch {
      // See above
    }
  }

  load();
  // Another tab may have changed it, also while this page waited behind the back button.
  addEventListener("storage", ({ key }) => key === STORE && load());
  addEventListener("pageshow", ({ persisted }) => persisted && load());
  device.addEventListener("change", apply);
  document.addEventListener("DOMContentLoaded", () => {
    apply(); // the button exists now
    document.getElementById("dark")?.addEventListener("click", toggle);
  });
})();
