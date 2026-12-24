/* Aurum shared dialogs (session 12, Part A): one confirmation pop-up, the
   bottom card (install / permission explainers) and the undo toast, plus a
   small history-backed helper so Android's back gesture cancels them. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);

  // ---- Back gesture stack (Android back / browser back) ----
  const backTokens = [];
  let suppressPop = 0;
  function pushBack(handler) {
    const token = { handler, active: true };
    backTokens.push(token);
    try { history.pushState({ aurumBack: backTokens.length }, ''); } catch (e) {}
    return token;
  }
  function releaseBack(token) {
    if (!token || !token.active) return;
    token.active = false;
    const i = backTokens.indexOf(token);
    if (i >= 0) backTokens.splice(i, 1);
    try {
      if (history.state && history.state.aurumBack) { suppressPop++; history.back(); }
    } catch (e) {}
  }
  window.addEventListener('popstate', () => {
    if (suppressPop > 0) { suppressPop--; return; }
    const t = backTokens.pop();
    if (t && t.active) { t.active = false; try { t.handler(); } catch (e) {} }
  });
  window.AurumBack = { push: pushBack, release: releaseBack };

  // ---- Confirmation pop-up (mockup S12 03) ----
  let confirmOpen = null; // { resolve, opener, token, id }
  function showConfirm(opts = {}) {
    const el = $('confirm');
    if (!el) return Promise.resolve(false);
    if (confirmOpen) finishConfirm(false);
    return new Promise((resolve) => {
      const opener = document.activeElement;
      const id = opts.id || 'confirm';
      $('cfTitle').textContent = opts.title || '';
      $('cfMsg').textContent = opts.message || '';
      const ok = $('cfOk'), cancel = $('cfCancel');
      ok.textContent = opts.confirmText || 'OK';
      cancel.textContent = opts.cancelText || 'Cancel';
      ok.classList.toggle('cf-danger', !!opts.destructive);
      cancel.classList.toggle('cf-safe', !opts.destructive);
      el.hidden = false;
      const token = pushBack(() => finishConfirm(false));
      confirmOpen = { resolve, opener, token, id };
      setTimeout(() => { try { ($('cfCard') || cancel).focus({ preventScroll: true }); } catch (e) {} }, 30);
    });
  }
  function finishConfirm(result) {
    const c = confirmOpen;
    if (!c) return;
    confirmOpen = null;
    const el = $('confirm');
    if (el) el.hidden = true;
    releaseBack(c.token);
    try { window.AurumTelemetry?.log('confirm', { id: c.id, result: result ? 'confirm' : 'cancel' }); } catch (e) {}
    if (c.opener && document.contains(c.opener)) { try { c.opener.focus({ preventScroll: true }); } catch (e) {} }
    c.resolve(!!result);
  }
  function cancelConfirm() { finishConfirm(false); }
  $('cfOk')?.addEventListener('click', () => finishConfirm(true));
  $('cfCancel')?.addEventListener('click', () => finishConfirm(false));
  $('confirm')?.addEventListener('click', (e) => { if (e.target.id === 'confirm') finishConfirm(false); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && confirmOpen) {
      e.preventDefault();
      e.stopPropagation();
      finishConfirm(false);
    }
  }, true);

  // ---- Undo toast (6 s) ----
  let toastTimer = null;
  let toastAction = null;
  function hideToast() {
    const el = $('toast');
    if (el) { el.classList.remove('on'); el.hidden = true; }
    toastAction = null;
    clearTimeout(toastTimer);
  }
  function showToast(text, actionLabel, onAction, ms) {
    const el = $('toast');
    if (!el) return;
    $('toastT').textContent = text || '';
    const b = $('toastA');
    toastAction = onAction || null;
    if (b) { b.hidden = !actionLabel; b.textContent = actionLabel || ''; }
    el.hidden = false;
    el.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, ms || 6000);
  }
  $('toastA')?.addEventListener('click', () => {
    const fn = toastAction;
    hideToast();
    try { fn?.(); } catch (e) {}
  });

  // ---- Bottom card (session 11, Part C3): install pop-up / explainers ----
  let popupClose = null;
  let popupToken = null;
  function popupCloseNow() {
    const el = $('appPopup');
    if (el) el.hidden = true;
    if (popupToken) { releaseBack(popupToken); popupToken = null; }
    popupClose = null;
  }
  function popupOpen(opts = {}) {
    const el = $('appPopup');
    if (!el) return false;
    const icon = $('appPopupIcon');
    if (icon) {
      if (opts.icon) icon.src = opts.icon;
      icon.hidden = !opts.icon;
    }
    $('appPopupH').textContent = opts.title || '';
    $('appPopupT').textContent = opts.text || '';
    const btns = $('appPopupBtns');
    btns.innerHTML = '';
    const list = opts.buttons || [];
    list.forEach((b) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (b.primary ? ' pri' : ' ap-ghost');
      btn.textContent = b.label;
      btn.addEventListener('click', () => {
        const fn = b.onClick;
        popupCloseNow();
        try { fn?.(); } catch (e) {}
      });
      btns.appendChild(btn);
    });
    popupClose = opts.onClose || null;
    el.hidden = false;
    popupToken = pushBack(() => { const fn = popupClose; popupCloseNow(); try { fn?.(); } catch (e) {} });
    const first = btns.querySelector('button');
    setTimeout(() => { try { first?.focus({ preventScroll: true }); } catch (e) {} }, 60);
    return true;
  }
  $('appPopup')?.addEventListener('click', (e) => {
    if (e.target.id !== 'appPopup') return;
    const fn = popupClose;
    popupCloseNow();
    try { fn?.(); } catch (e) {}
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('appPopup')?.hidden) {
      const fn = popupClose;
      popupCloseNow();
      try { fn?.(); } catch (e) {}
    }
  });

  window.AurumPopup = { open: popupOpen, close: popupCloseNow, isOpen: () => !$('appPopup')?.hidden };
  window.AurumDialog = { showConfirm, cancelConfirm, showToast, hideToast };
  window.showConfirm = showConfirm;
})();
