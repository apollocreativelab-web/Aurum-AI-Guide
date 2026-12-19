/* Aurum pocket mode (session 10, Part C).
   A pure black overlay for walking with the phone in a pocket: all touches are
   ignored except a dim "Hold to unlock" button (3 s hold with a filling ring).
   GPS, arrivals, directions and the Live call keep running underneath. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const HOLD_MS = 3000;
  const WAKE_RETRY_MS = 60000;
  let on = false;
  let holdTimer = null, holdStart = 0, raf = 0;
  let wakeTimer = null, wakeLock = null;
  let prevBar = null;
  let lastNext = '';
  let legAtEnter = -1;

  function log(kind) {
    try { window.AurumTelemetry?.log('pocket', { kind }); } catch (e) {}
  }

  function setRing(pct) {
    const b = $('pocketUnlock');
    if (b) b.style.setProperty('--p', Math.max(0, Math.min(100, pct)) + '%');
  }

  function nextLine() {
    const M = window.AurumMap;
    if (!M?.trail || !M.walk || M.walk.leg >= M.trail.stops.length) return '';
    const s = M.byId[M.trail.stops[M.walk.leg]];
    const leg = M.trail.legs[M.walk.leg];
    const left = leg ? Math.max(0, leg.len - (M.walk.d || 0)) : M.dist(M.me, s);
    return `${s.n} · ${M.km(left)}`;
  }
  function refreshNext() {
    const el = $('pocketNext');
    if (!el) return;
    const t = nextLine();
    if (t !== lastNext) { lastNext = t; el.textContent = t; }
  }

  // ---- Wake lock: re-request on every visibilitychange and every 60 s ----
  async function requestWake() {
    if (!('wakeLock' in navigator)) return true;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      try {
        wakeLock.addEventListener('release', () => {
          if (!on) return;
          log('wakelock-lost');
          if (document.visibilityState === 'visible') requestWake();
        });
      } catch (e) {}
      return true;
    } catch (e) {
      log('wakelock-fail');
      return false;
    }
  }
  function startWakeLoop() {
    stopWakeLoop();
    wakeTimer = setInterval(() => { if (on && document.visibilityState === 'visible') requestWake(); }, WAKE_RETRY_MS);
  }
  function stopWakeLoop() {
    if (wakeTimer) { clearInterval(wakeTimer); wakeTimer = null; }
  }

  function show() {
    const el = $('pocket');
    if (!el) return;
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    document.body.classList.add('pocket-on');
  }
  function hide() {
    const el = $('pocket');
    if (!el) return;
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('pocket-on');
  }

  // ---- Fullscreen API (session 10 follow-up, Part 2): pocket mode only ----
  // On Android this hides both system bars so the screen is completely black.
  // If Android drops fullscreen (edge swipe / back gesture) we stay in pocket
  // mode; fullscreen is only re-requested on the next deliberate tap of the
  // unlock button, never in a loop.
  let fsWanted = false;
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  async function requestFs() {
    if (fsEl()) return true;
    const el = document.documentElement;
    const fn = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!fn) { log('fullscreen-fail'); return false; }
    try {
      const p = fn.call(el, { navigationUI: 'hide' });
      if (p && p.then) await p;
      log('fullscreen-on');
      return true;
    } catch (e) {
      log('fullscreen-fail');
      return false;
    }
  }
  async function exitFs() {
    if (!fsEl()) return;
    const fn = document.exitFullscreen || document.webkitExitFullscreen;
    if (!fn) return;
    try { await fn.call(document); } catch (e) {}
  }
  document.addEventListener('fullscreenchange', () => {
    if (!on) return;
    if (fsEl()) return;
    // Android dropped fullscreen while pocket mode is on: stay black.
    log('fullscreen-lost');
  });

  async function enter(opts = {}) {
    if (on) return true;
    const ok = await requestWake();
    if (!ok && !opts.force) {
      // Battery saver / no gesture: warn before going black.
      window.AurumUI?.banner?.('Your phone may lock itself, so keep it unlocked.', '', { ms: 6000, id: 'pocket-warn', trigger: 'pocket' });
    }
    on = true;
    fsWanted = true;
    legAtEnter = window.AurumMap?.walk?.leg ?? -1;
    prevBar = document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || null;
    window.AurumSetBarColour?.('#000000');
    show();
    setRing(0);
    refreshNext();
    startWakeLoop();
    log('on');
    try { window.AurumUI?.closeModal?.('pocketIntro'); } catch (e) {}
    // Must be called from the user gesture that started pocket mode.
    if (!opts.noFs) requestFs();
    return true;
  }

  function exit() {
    if (!on) return;
    on = false;
    fsWanted = false;
    stopWakeLoop();
    try { wakeLock?.release?.(); } catch (e) {}
    wakeLock = null;
    hide();
    setRing(0);
    if (prevBar) window.AurumSetBarColour?.(prevBar);
    else window.AurumSyncBarColour?.();
    prevBar = null;
    log('off');
    exitFs();
    // Re-sync position and route after a lock / pocket spell.
    try { window.AurumMap?.refreshPosition?.(); } catch (e) {}
    catchUp();
  }

  // If the visitor locked the phone (or walked on in pocket mode) and a stop
  // was passed, Hannah catches up: "You've just passed the Circus. Want the
  // story, or shall we keep going?"
  function catchUp() {
    const M = window.AurumMap;
    if (!M?.trail || !M.walk) return;
    const leg = M.walk.leg;
    if (legAtEnter < 0 || leg <= legAtEnter || leg > M.trail.stops.length) { legAtEnter = leg; return; }
    const passed = M.byId[M.trail.stops[leg - 1]];
    legAtEnter = leg;
    if (!passed) return;
    const line = `You've just passed ${passed.n}. Want the story, or shall we keep going?`;
    if (window.AurumCall?.isActive?.()) {
      try { window.AurumLive?.sendClientContent?.(`[NAV] The visitor has just come back to the screen. Say now, briefly: "${line}"`); } catch (e) {}
      return;
    }
    window.AurumUI?.banner?.(line, '', {
      ms: 9000, id: 'pocket-catchup', trigger: 'pocket',
      buttons: [
        { label: 'Hear the story', onClick: () => window.AurumUI?.openStop?.(passed, true) },
        { label: 'Keep going', onClick: () => {} }
      ]
    });
  }

  // ---- Hold-to-unlock (3 s, ring fills) ----
  function cancelHold() {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = null; }
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    holdStart = 0;
    setRing(0);
  }
  function tick() {
    if (!holdStart) return;
    const pct = ((Date.now() - holdStart) / HOLD_MS) * 100;
    setRing(pct);
    if (pct >= 100) { cancelHold(); exit(); return; }
    raf = requestAnimationFrame(tick);
  }
  function beginHold(e) {
    if (!on) return;
    e.preventDefault();
    // A deliberate tap on the unlock area after Android dropped fullscreen
    // re-requests it (never in a loop).
    if (fsWanted && !fsEl()) requestFs();
    if (holdStart) return;
    holdStart = Date.now();
    setRing(0);
    holdTimer = setTimeout(() => { cancelHold(); exit(); }, HOLD_MS);
    raf = requestAnimationFrame(tick);
  }

  function wire() {
    const el = $('pocket'), btn = $('pocketUnlock');
    if (!el || !btn) return;
    // Swallow every touch on the overlay (taps, swipes, multi-touch).
    for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'dblclick', 'contextmenu', 'gesturestart', 'gesturechange', 'gestureend']) {
      el.addEventListener(ev, (e) => {
        if (e.target === btn || btn.contains(e.target)) return;
        e.preventDefault();
        e.stopPropagation();
      }, { passive: false });
    }
    btn.addEventListener('pointerdown', (e) => { e.stopPropagation(); beginHold(e); });
    btn.addEventListener('pointerup', (e) => { e.stopPropagation(); cancelHold(); });
    btn.addEventListener('pointercancel', cancelHold);
    btn.addEventListener('pointerleave', cancelHold);
    btn.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); beginHold(e); }, { passive: false });
    btn.addEventListener('touchend', (e) => { e.preventDefault(); e.stopPropagation(); cancelHold(); }, { passive: false });
    btn.addEventListener('touchcancel', cancelHold);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); });

    document.addEventListener('visibilitychange', () => {
      if (!on) return;
      if (document.visibilityState === 'visible') {
        requestWake();
        try { window.AurumMap?.refreshPosition?.(); } catch (e) {}
        catchUp();
      }
    });
    // Keep the dim next-stop line fresh while pocket mode is on.
    setInterval(() => { if (on) refreshNext(); }, 2000);
  }

  // ---- First-time pop-up ----
  function introWanted() {
    try { return window.AurumStore?.pocketIntro !== false; } catch (e) { return true; }
  }
  function openIntro() {
    window.AurumUI?.openModal?.('pocketIntro');
  }
  function wireIntro() {
    $('piStart')?.addEventListener('click', () => {
      if ($('piDont')?.checked) window.AurumStore?.setPocketIntro?.(false);
      window.AurumUI?.closeModal?.('pocketIntro');
      enter();
    });
    $('piCancel')?.addEventListener('click', () => {
      if ($('piDont')?.checked) window.AurumStore?.setPocketIntro?.(false);
      window.AurumUI?.closeModal?.('pocketIntro');
    });
    $('piX')?.addEventListener('click', () => window.AurumUI?.closeModal?.('pocketIntro'));
  }

  // Pocket button in the walk pill: first time shows the pop-up, after that
  // goes straight in.
  function start() {
    if (on) return;
    if (introWanted()) openIntro();
    else enter();
  }

  window.AurumPocket = {
    start, enter, exit, openIntro,
    get on() { return on; },
    get wakeLocked() { return !!wakeLock; },
    get fullscreen() { return !!fsEl(); },
    refreshNext
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { wire(); wireIntro(); });
  else { wire(); wireIntro(); }
})();
