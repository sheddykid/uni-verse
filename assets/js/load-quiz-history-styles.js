/* Apply the preloaded shared stylesheet after the small page-critical CSS. */
(() => {
  const stylesheet = document.getElementById("quiz-history-full-stylesheet");
  if (!stylesheet) return;
  stylesheet.rel = "stylesheet";
  stylesheet.removeAttribute("as");
  stylesheet.removeAttribute("fetchpriority");
})();
