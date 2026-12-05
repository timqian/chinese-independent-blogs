// Top-level login popup receives this page after sign-in. Hand the one-time
// code to the iframe that opened the popup, then close the window. If the
// opener is missing or not same-origin (some mobile browsers and WeChat open a
// plain tab), leave the existing "close this window and refresh" message.
(() => {
  const el = document.getElementById('handoff');
  if (!el || !el.dataset.code) return;
  const code = el.dataset.code;

  let sameOriginOpener = false;
  try {
    sameOriginOpener = Boolean(window.opener && window.opener.location.origin === location.origin);
  } catch {
    // Cross-origin opener: postMessage would not reach the embed iframe.
  }

  if (!sameOriginOpener) return;

  try {
    window.opener.postMessage({ type: 'indi:auth', code }, location.origin);
  } catch {
    // The opener may have gone away; the text already tells the user what to do.
  }
  setTimeout(() => { try { window.close(); } catch { /* not script-opened */ } }, 700);
})();
