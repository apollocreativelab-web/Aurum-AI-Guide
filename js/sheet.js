/* Aurum shared bottom sheet (session 12, Part B): one Cupertino Pane
   (vendor/cupertino-pane.min.js, MIT) with three heights — peek 150 px,
   half 50%, full = screen minus the top 90 px. Used for place cards and the
   stop list. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const PEEK = 150;
  const TOP_GAP = 90;
  let pane = null;
  let resizeTimer = null;
  const state = { open: false, kind: null, height: null, token: null, opener: null, onClose: null, onHeight: null, via: null, cardKind: null };

  function heights(noPeek) {
    const h = window.innerHeight || 640;
    return {
      top: { enabled: true, height: Math.max(240, h - TOP_GAP) },
      middle: { enabled: true, height: Math.max(220, Math.round(h * 0.5)) },
      // Place cards have no peek: the bottom break is off-screen, so dragging
      // down from the middle closes the card (bottomClose).
      bottom: { enabled: true, height: noPeek ? 0 : PEEK }
    };
  }
  function nameOf(br) { return br === 'top' ? 'full' : br === 'middle' ? 'half' : br === 'bottom' ? 'peek' : null; }
  function currentName() {
    if (!pane || !state.open) return null;
    try { return nameOf(pane.currentBreak()); } catch (e) { return state.height; }
  }
  function logHeight(h) {
    if (!state.kind || !h) return;
    try { window.AurumTelemetry?.log('sheet', { kind: state.kind, height: h }); } catch (e) {}
  }
  function logPlaceOpen() {
    if (state.kind !== 'place') return;
    try { window.AurumTelemetry?.log('place_card', { action: 'open', via: state.via || 'pin', kind: state.cardKind || 'poi', height: state.height || 'half' }); } catch (e) {}
  }
  function applyHeightClass(h) {
    const el = $('sheet');
    if (el) el.dataset.h = h || 'peek';
    state.height = h;
  }
  function syncHeight() {
    if (!state.open || !pane) return;
    const h = currentName();
    if (h && h !== state.height) {
      applyHeightClass(h);
      logHeight(h);
      try { state.onHeight?.(h); } catch (e) {}
    }
  }
  function setHtml(html) {
    const b = $('sheetBody') || $('sheetScroll');
    if (b) b.innerHTML = html || '';
  }
  function syncCloseButton(kind) {
    const xb = $('sheetX');
    if (!xb) return;
    xb.hidden = kind !== 'place';
    xb.onclick = () => window.AurumSheet.close('x');
  }
  async function moveTo(h) {
    if (!pane || !state.open) return;
    const br = h === 'full' ? 'top' : h === 'half' ? 'middle' : 'bottom';
    try { await pane.moveToBreak(br); } catch (e) {}
    applyHeightClass(h);
    logHeight(h);
  }
  function onBack() {
    if (!state.open) return;
    const h = currentName() || state.height;
    if (h === 'full') { state.token = window.AurumBack?.push(onBack) || null; moveTo('half'); return; }
    if (h === 'half') {
      if (state.kind === 'place') { close('back'); return; }
      state.token = window.AurumBack?.push(onBack) || null; moveTo('peek'); return;
    }
    close('back');
  }
  function onMapTap() {
    if (!state.open) return;
    const h = currentName() || state.height;
    if (state.kind === 'place') { close('map_tap'); return; }
    if (h === 'peek') close('map');
    else moveTo('peek');
  }
  async function open(opts = {}) {
    const el = $('sheet');
    if (!el || !window.CupertinoPane) return false;
    const kind = opts.kind || 'place';
    const noPeek = kind === 'place';
    const start = opts.height || (noPeek ? 'half' : 'peek');
    if (state.open) {
      state.kind = kind;
      state.via = opts.via || state.via;
      state.cardKind = opts.cardKind || state.cardKind;
      syncCloseButton(kind);
      if (opts.onClose) state.onClose = opts.onClose;
      if (opts.onHeight) state.onHeight = opts.onHeight;
      if (opts.html != null) setHtml(opts.html);
      if (opts.forceHeight && start !== state.height) await moveTo(start);
      logPlaceOpen();
      return true;
    }
    state.opener = document.activeElement;
    state.kind = kind;
    state.via = opts.via || null;
    state.cardKind = opts.cardKind || null;
    state.onClose = opts.onClose || null;
    state.onHeight = opts.onHeight || null;
    if (opts.html != null) setHtml(opts.html);
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    syncCloseButton(kind);
    const brs = heights(noPeek);
    pane = new window.CupertinoPane(el, {
      parentElement: document.body,
      initialBreak: start === 'full' ? 'top' : start === 'half' ? 'middle' : 'bottom',
      breaks: brs,
      fitScreenHeight: true,
      backdrop: false,
      buttonDestroy: false,
      showDraggable: true,
      clickBottomOpen: !noPeek,
      preventClicks: true,
      fastSwipeClose: false,
      bottomClose: noPeek,
      lowerThanBottom: true,
      topperOverflow: true,
      topperOverflowOffset: 0,
      animationDuration: 280,
      simulateTouch: true,
      handleKeyboard: false,
      cssClass: 'aurum-sheet',
      events: {
        // Cupertino Pane emits onTransitionEnd before it updates currentBreakpoint,
        // so read the break again once the transition has settled (B1).
        onTransitionEnd: (e) => {
          if (e && (e.type === 'breakpoint' || e.type === 'present' || e.type === 'end')) {
            syncHeight();
            setTimeout(syncHeight, 60);
          }
        },
        onDragEnd: () => { setTimeout(syncHeight, 40); },
        // Place cards have no peek: dragging down from the middle closes the pane.
        onDidDismiss: () => { if (state.open) close('drag'); }
      }
    });
    state.open = true;
    state.token = window.AurumBack?.push(onBack) || null;
    applyHeightClass(start);
    logHeight(start);
    logPlaceOpen();
    await pane.present({ animate: false });
    setTimeout(() => { try { el.focus({ preventScroll: true }); } catch (e) {} }, 60);
    return true;
  }
  function close(reason) {
    if (!state.open) return;
    const kind = state.kind;
    const opener = state.opener;
    const onClose = state.onClose;
    state.open = false;
    state.kind = null;
    state.height = null;
    state.onClose = null;
    state.onHeight = null;
    state.via = null;
    state.cardKind = null;
    if (state.token) { window.AurumBack?.release(state.token); state.token = null; }
    const el = $('sheet');
    if (el) { el.setAttribute('aria-hidden', 'true'); el.dataset.h = ''; }
    const xb = $('sheetX');
    if (xb) xb.hidden = true;
    try { window.AurumTelemetry?.log('sheet', { kind, height: 'closed' }); } catch (e) {}
    const p = pane;
    pane = null;
    const done = () => { if (el) el.hidden = true; };
    if (p) {
      try {
        const pr = p.destroy({ animate: true });
        if (pr && pr.then) pr.then(done).catch(done);
        setTimeout(() => { try { if (p.rendered) p.destroyResets(); } catch (e) {} done(); }, 420);
      } catch (e) { done(); }
    } else done();
    if (opener && document.contains(opener)) { try { opener.focus({ preventScroll: true }); } catch (e) {} }
    try { onClose?.(reason || 'close'); } catch (e) {}
  }
  window.addEventListener('resize', () => {
    if (!state.open || !pane) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(async () => {
      if (!state.open || !pane) return;
      const h = currentName() || state.height || (state.kind === 'place' ? 'half' : 'peek');
      const brs = heights(state.kind === 'place');
      try {
        pane.settings.breaks = brs;
        pane.breakpoints.lockedBreakpoints = JSON.stringify(brs);
        await pane.setBreakpoints(brs);
        await moveTo(h);
      } catch (e) {}
    }, 200);
  });

  window.AurumSheet = {
    open, close, moveTo, setHtml, onMapTap, stepDown: onBack,
    get isOpen() { return state.open; },
    get kind() { return state.kind; },
    get height() { return state.height; },
    get pane() { return pane; }
  };
})();
