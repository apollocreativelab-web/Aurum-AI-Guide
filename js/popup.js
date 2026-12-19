/* Aurum shared bottom pop-up (session 11, Part C3).
   Reusable card: icon, title, text, two buttons. Session 12 builds on this. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let onClose = null;

  function close() {
    const el = $('appPopup');
    if (el) el.hidden = true;
    onClose = null;
  }

  function open(opts = {}) {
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
    list.forEach((b, i) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn' + (b.primary ? ' pri' : ' ap-ghost');
      btn.textContent = b.label;
      btn.addEventListener('click', () => {
        const fn = b.onClick;
        close();
        try { fn?.(); } catch (e) {}
      });
      btns.appendChild(btn);
    });
    onClose = opts.onClose || null;
    el.hidden = false;
    const first = btns.querySelector('button');
    setTimeout(() => { try { first?.focus({ preventScroll: true }); } catch (e) {} }, 60);
    return true;
  }

  $('appPopup')?.addEventListener('click', (e) => {
    if (e.target.id !== 'appPopup') return;
    const fn = onClose;
    close();
    try { fn?.(); } catch (e) {}
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('appPopup')?.hidden) {
      const fn = onClose;
      close();
      try { fn?.(); } catch (e) {}
    }
  });

  window.AurumPopup = { open, close, isOpen: () => !$('appPopup')?.hidden };
})();
