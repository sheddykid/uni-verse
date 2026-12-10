const destinations = {
  register: { href: "./register.html", label: "← Back to registration" },
  settings: { href: "./settings.html", label: "← Back to Settings" },
  resources: { href: "./additional-resources.html?from=settings", label: "← Back to Additional Resources" }
};

const requested = new URLSearchParams(window.location.search).get("return");
const destination = destinations[requested] || destinations.register;
const backLink = document.getElementById("terms-back-link");

if (backLink) {
  backLink.href = destination.href;
  backLink.textContent = destination.label;
}
