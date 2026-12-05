// Top-level login popup receives this page after sign-in. Hand the one-time
// code to the iframe that opened the popup, then close the window. If the
// opener is missing or not same-origin (some mobile browsers and WeChat open a
// plain tab), show the code so the reader can paste it into the comment box.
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

  if (sameOriginOpener) {
    try {
      window.opener.postMessage({ type: 'indi:auth', code }, location.origin);
    } catch {
      // The opener may have gone away; the text below still tells the user what to do.
    }
    setTimeout(() => { try { window.close(); } catch { /* not script-opened */ } }, 700);
    return;
  }

  const note = document.createElement('div');
  note.className = 'handoff-code';
  const label = document.createElement('p');
  label.className = 'note';
  label.textContent = '请复制下面的登录码，回到文章页点「已有登录码」粘贴。';
  const value = document.createElement('code');
  value.textContent = code;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'btn';
  copy.textContent = '复制登录码';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(code);
      copy.textContent = '已复制';
    } catch {
      // Clipboard may be unavailable; the code is still selectable.
    }
  });
  const row = document.createElement('p');
  row.append(value, document.createTextNode(' '), copy);
  note.append(label, row);
  document.body.append(note);
})();
