"use strict";

(() => {
  const storageKey = "rarbg-interface-theme";
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  let theme = "auto";

  try {
    const saved = localStorage.getItem(storageKey);
    if (saved === "light" || saved === "dark") theme = saved;
  } catch {
    // Follow the system when browser storage is unavailable.
  }

  function applyTheme() {
    const systemAppearance = systemTheme.matches ? "dark" : "light";
    document.documentElement.dataset.theme = theme === "auto" ? systemAppearance : theme;
  }

  applyTheme();
  systemTheme.addEventListener("change", applyTheme);

  document.addEventListener("DOMContentLoaded", () => {
    const picker = document.getElementById("theme");
    picker.value = theme;
    picker.disabled = false;
    picker.addEventListener("change", () => {
      theme = picker.value;
      applyTheme();
      try {
        localStorage.setItem(storageKey, theme);
      } catch {
        // The choice still applies to this page.
      }
    });
  });
})();
