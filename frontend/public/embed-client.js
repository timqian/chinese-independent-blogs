// Runs inside the /embed iframe. Authentication is a bearer token obtained
// from the login popup, not a cookie: third-party cookies are blocked or
// partitioned by browsers, and the site session cookie is SameSite=Lax.
(() => {
  const root = document.getElementById('indi-embed');
  if (!root) return;
  const postId = root.dataset.post;
  const TOKEN_KEY = 'indi_embed_token';
  const status = document.getElementById('embed-status');
  let memoryToken = null;
  let loading = false;
  let draft = '';

  const say = (message) => { if (status) status.textContent = message || ''; };
  const getToken = () => {
    if (memoryToken) return memoryToken;
    try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
  };
  const setToken = (token) => {
    memoryToken = token;
    try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch { /* storage blocked */ }
  };

  async function api(path, options = {}) {
    const token = getToken();
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(path, { ...options, headers, credentials: 'omit' });
    let data = null;
    try { data = await res.json(); } catch { /* empty response */ }
    if (!res.ok) {
      const error = new Error(data?.error || '操作失败，请稍后重试。');
      error.status = res.status;
      throw error;
    }
    return data;
  }

  function setLoggedIn(on) {
    document.querySelectorAll('[data-embed-logout]').forEach((button) => { button.hidden = !on; });
  }

  function replaceComments(html) {
    const current = document.getElementById('comments');
    if (html && current) current.outerHTML = html;
  }

  function saveDraft() {
    const textarea = document.querySelector('#comments textarea[name="body"]');
    if (textarea) draft = textarea.value;
  }

  function restoreDraft(focus = false) {
    if (!draft) return;
    const textarea = document.querySelector('#comments textarea[name="body"]');
    if (!textarea) return;
    textarea.value = draft;
    textarea.selectionStart = textarea.selectionEnd = textarea.value.length;
    if (focus) textarea.focus();
  }

  async function load(allowRetry = true) {
    if (loading) return;
    loading = true;
    try {
      const data = await api(`/api/embed/comments?post=${encodeURIComponent(postId)}`);
      replaceComments(data.html);
      restoreDraft(true);
      setLoggedIn(Boolean(data.user));
      say('');
    } catch (error) {
      if (error.status === 401 && allowRetry) {
        setToken(null);
        setLoggedIn(false);
        loading = false;
        return load(false);
      }
      say(error.message);
    } finally {
      loading = false;
    }
  }

  function openLogin() {
    saveDraft();
    const next = `/embed/handoff?post=${encodeURIComponent(postId)}`;
    const popup = window.open(`/login?next=${encodeURIComponent(next)}`, 'indi-login', 'width=480,height=680');
    if (!popup) say('请允许弹窗后重试。');
  }

  async function exchangeCode(code) {
    try {
      const data = await api('/api/embed/session', { method: 'POST', body: JSON.stringify({ code }) });
      setToken(data.token);
      say('');
      await load(false);
    } catch (error) {
      say(error.message);
    }
  }

  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.data?.type !== 'indi:auth' || !event.data.code) return;
    exchangeCode(event.data.code);
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('[data-embed-login]')) {
      event.preventDefault();
      openLogin();
      return;
    }
    if (event.target.closest('[data-embed-code]')) {
      event.preventDefault();
      saveDraft();
      const code = window.prompt('粘贴 Indi 登录码');
      if (code && code.trim()) exchangeCode(code.trim());
      return;
    }
    const logout = event.target.closest('[data-embed-logout]');
    if (logout) {
      event.preventDefault();
      api('/api/embed/logout', { method: 'POST' })
        .catch(() => {})
        .finally(() => {
          setToken(null);
          location.reload();
        });
    }
  });

  document.addEventListener('submit', async (event) => {
    const form = event.target;
    if (!root.contains(form) || !form.matches('form.comment-form, form.vote, form[action$="/delete"]')) return;
    event.preventDefault();
    if (!getToken()) {
      openLogin();
      return;
    }

    try {
      let data;
      if (form.matches('form.comment-form')) {
        const body = form.querySelector('textarea[name="body"]')?.value ?? '';
        const parent = form.querySelector('input[name="parent_id"]')?.value || null;
        data = await api('/api/embed/comment', {
          method: 'POST',
          body: JSON.stringify({ post_id: postId, parent_id: parent, body }),
        });
      } else if (form.matches('form.vote')) {
        const post = form.querySelector('input[name="post_id"]')?.value;
        const comment = form.querySelector('input[name="comment_id"]')?.value;
        data = await api('/api/embed/vote', {
          method: 'POST',
          body: JSON.stringify(post ? { post_id: post } : { comment_id: comment }),
        });
      } else {
        const id = (form.getAttribute('action') || '').match(/\/comment\/(\d+)\/delete/)?.[1];
        if (!id || !confirm('确定删除这条评论吗？')) return;
        data = await api(`/api/embed/comment/${id}/delete`, { method: 'POST' });
      }

      if (form.matches('form.comment-form') && !form.querySelector('input[name="parent_id"]')) draft = '';
      replaceComments(data.html);
      restoreDraft(false);
      setLoggedIn(Boolean(data.user));
      say('');
      if (data.commentId) {
        document.getElementById(`c${data.commentId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    } catch (error) {
      if (error.status === 401) {
        setToken(null);
        openLogin();
        return;
      }
      say(error.message);
    }
  });

  // Keep the host page's iframe the right height.
  let frame = 0;
  const reportHeight = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const height = Math.max(
        document.body.scrollHeight,
        document.documentElement.scrollHeight,
        Math.ceil(document.body.getBoundingClientRect().height),
      );
      parent.postMessage({ type: 'indi:height', height }, '*');
    });
  };
  if ('ResizeObserver' in window) new ResizeObserver(reportHeight).observe(document.body);
  window.addEventListener('load', reportHeight);
  setTimeout(reportHeight, 100);

  if (getToken()) load();
})();
