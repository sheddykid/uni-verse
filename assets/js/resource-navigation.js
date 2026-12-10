const params = new URLSearchParams(window.location.search);
const backLink = document.getElementById("resources-back-link");

if (backLink && params.get("from") === "settings") {
  backLink.href = "./settings.html";
  backLink.textContent = "← Back to Settings";
}
