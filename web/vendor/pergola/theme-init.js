// Generated from src/theme/script.ts by `bun run static`.
(function () {
  var root = document.documentElement;
  var choice = ((document.currentScript && document.currentScript.getAttribute("data-default")) || "auto");
  try {
    var found = /\b(dark|light|auto|system|white)\b/.exec(localStorage.getItem(((document.currentScript && document.currentScript.getAttribute("data-key")) || "pergola.theme")) || "");
    if (found) choice = found[1];
  } catch (error) {}
  if (choice === "system") choice = "auto";
  if (choice === "white") choice = "light";
  var dark = choice === "auto" ? matchMedia("(prefers-color-scheme: dark)").matches : choice === "dark";
  root.setAttribute("data-theme", choice);
  root.setAttribute("data-pg-mode", dark ? "dark" : "light");
})();
