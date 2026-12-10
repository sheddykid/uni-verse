const backButton = document.querySelector("[data-resource-back]");
if (backButton) {
  const referrer = document.referrer;
  let sameOriginReferrer = false;
  try {
    sameOriginReferrer = Boolean(referrer) && new URL(referrer).origin === window.location.origin;
  } catch {}
  if (sameOriginReferrer && window.history.length > 1) {
    backButton.addEventListener("click", event => {
      event.preventDefault();
      window.history.back();
    });
  }
}
