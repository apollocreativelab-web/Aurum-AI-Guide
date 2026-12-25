/* Aurum app — UI, walks, chat, photo, settings. Ported from Sulis demo. */
window.AurumVersion = '205';
(function () {
  'use strict';
  const D = window.AURUM_DATA;
  const S = D.S, V = D.V, START = D.START, PRE = D.PRE, EX = D.EX, LANGS = D.LANGS, LAYERS = D.LAYERS || [];
  const M = window.AurumMap;
  const byId = M.byId;
  const $ = (id) => document.getElementById(id);
  const esc = M.esc, fmt = M.fmt, km = M.km, walkMin = M.walkMin;

  // ---- Settings store ----
  let store = {};
  try { store = JSON.parse(localStorage.getItem('aurum') || '{}'); } catch (e) {}
  function save() { try { localStorage.setItem('aurum', JSON.stringify(store)); } catch (e) {} }
  const VISITOR_THEMES = [
    { id: 'surprise', n: 'Surprise me', short: 'Surprise', ic: '✨' },
    { id: 'roman-waters', n: 'Roman Bath & the waters', short: 'Roman', ic: '🏛' },
    { id: 'georgian', n: 'Georgian & Regency', short: 'Georgian', ic: '🏛' },
    { id: 'austen', n: 'Jane Austen', short: 'Austen', ic: '📖' },
    { id: 'famous', n: 'Famous Bathonians', short: 'Famous', ic: '⭐' },
    { id: 'hidden', n: 'Hidden history', short: 'Hidden', ic: '🔍' },
    { id: 'legends-screen', n: 'Legends & screen', short: 'Legends', ic: '🎬' },
    { id: 'christmas', n: 'Christmas in Bath', short: 'Christmas', ic: '🎄' },
    { id: 'halloween', n: 'Halloween & ghosts', short: 'Ghosts', ic: '👻' },
    { id: 'regency-days', n: 'Regency days', short: 'Regency', ic: '🎩' },
    { id: 'festivals', n: 'Festivals & music', short: 'Festivals', ic: '🎵' }
  ];
  window.AurumStore = {
    get lang() { return store.lang || 'en'; },
    get style() { return 'modern'; }, // single logo theme (switching removed, v105)
    get size() { return store.size || 'm'; },
    get ring() { return store.ring !== false; },
    // Popularity layers shown on the map: 1 Icons, 2 Favourites, 3 Hidden Bath
    get layers() { return store.layers || [1, 2, 3]; },
    // Visitor theme for facts/walks (shared: Settings, voice intake, set_theme tool)
    get theme() { return store.theme || 'surprise'; },
    set theme(v) { store.theme = v; save(); applyPrefs(); },
    // Chatty asides between stops: off | occasional (default) | chatty
    get chatty() { return store.chatty || 'occasional'; },
    set chatty(v) { store.chatty = v; save(); applyPrefs(); },
    // Noisy place: hold to talk (mic sends only while the mic button is held)
    get ptt() { return store.ptt === true; },
    set ptt(v) { store.ptt = !!v; save(); applyPrefs(); },
    // Detailed call trace (17 Dec item 0): on by default while testing
    get trace() { return store.trace !== false; },
    set trace(v) { store.trace = !!v; save(); applyPrefs(); },
    // Pocket mode first-time pop-up (session 10, Part C)
    get pocketIntro() { return store.pocketIntro !== false; },
    setPocketIntro(v) { store.pocketIntro = !!v; save(); }
  };
  const langName = () => (LANGS.find((l) => l[0] === (store.lang || 'en')) || LANGS[0])[1];

  // ---- Status bar colour per screen (Part A, session 10) ----
  const BAR_WELCOME = '#172d50';
  const BAR_MAP = '#f6f6f5';
  function setBarColour(hex) {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', hex);
  }
  function syncBarColour() {
    const sp = $('startPage');
    setBarColour(sp && !sp.hidden ? BAR_WELCOME : BAR_MAP);
  }
  window.AurumSetBarColour = setBarColour;
  window.AurumSyncBarColour = syncBarColour;

  // ---- Keep screen awake while Aurum is open (Wake Lock API) ----
  let wakeLock = null;
  async function keepAwake() {
    if (!('wakeLock' in navigator)) return;
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* needs user gesture / low battery */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
  document.addEventListener('pointerdown', keepAwake, { passive: true });

  // ---- Battery logging during a walk (session 10, Part D) ----
  let batteryTimer = null;
  async function logBattery() {
    try {
      if (!navigator.getBattery) return;
      const b = await navigator.getBattery();
      window.AurumTelemetry?.log('battery', {
        level: Math.round((b.level ?? 0) * 100),
        charging: !!b.charging,
        pocket: !!window.AurumPocket?.on,
        call: !!window.AurumCall?.isActive?.()
      });
    } catch (e) {}
  }
  function startBatteryLog() {
    if (batteryTimer) return;
    logBattery();
    batteryTimer = setInterval(logBattery, 5 * 60 * 1000);
  }
  function stopBatteryLog() {
    if (!batteryTimer) return;
    clearInterval(batteryTimer); batteryTimer = null;
    logBattery();
  }
  window.AurumBattery = { log: logBattery, start: startBatteryLog, stop: stopBatteryLog };

  // ---- Artwork (same SVG illustrations as demo, themed by CSS vars) ----
  function art(kind) {
    const b = 'var(--brand)', a = 'var(--accent)', g = 'var(--gold)';
    const sky = `<rect width="600" height="180" fill="${b}"/><circle cx="500" cy="52" r="26" fill="${g}" opacity=".9"/><path d="M0 150 C150 120 300 140 600 118 V180 H0z" fill="#ffffff14"/>`;
    const stone = '#e9d9b2';
    const k2 = {
      temple: `<path d="M170 78 L300 30 L430 78z" fill="${stone}"/><rect x="170" y="78" width="260" height="10" fill="${stone}"/>${[0,1,2,3,4,5].map((i) => `<rect x="${184 + i * 44}" y="92" width="18" height="70" fill="${stone}"/>`).join('')}<rect x="160" y="162" width="280" height="18" fill="${stone}"/>`,
      abbey: `<rect x="250" y="40" width="100" height="140" fill="${stone}"/><path d="M265 180v-70a35 35 0 0 1 70 0v70z" fill="${b}" opacity=".55"/><rect x="230" y="20" width="16" height="160" fill="${stone}"/><rect x="354" y="20" width="16" height="160" fill="${stone}"/>${[0,1,2,3,4].map((i) => `<rect x="234" y="${36 + i * 26}" width="8" height="4" fill="${a}"/><rect x="358" y="${36 + i * 26}" width="8" height="4" fill="${a}"/>`).join('')}`,
      bridge: `<rect x="80" y="70" width="440" height="60" fill="${stone}"/>${[0,1,2,3,4,5,6,7,8].map((i) => `<rect x="${96 + i * 48}" y="84" width="16" height="22" rx="8" fill="${b}" opacity=".5"/>`).join('')}<path d="M80 130h440v50H80z" fill="${stone}"/><path d="M120 180a60 40 0 0 1 120 0zM240 180a60 40 0 0 1 120 0zM360 180a60 40 0 0 1 120 0z" fill="${a}"/><rect x="0" y="168" width="600" height="12" fill="${a}"/>`,
      terrace: `<path d="M20 180 V70 Q300 40 580 70 V180z" fill="${stone}"/>${[...Array(11)].map((_, i) => `<rect x="${44 + i * 50}" y="86" width="16" height="26" fill="${b}" opacity=".55"/><rect x="${44 + i * 50}" y="128" width="16" height="26" fill="${b}" opacity=".55"/><rect x="${66 + i * 50}" y="80" width="6" height="100" fill="#ffffff55"/>`).join('')}`,
      park: `<rect x="0" y="130" width="600" height="50" fill="${a}"/><circle cx="140" cy="110" r="44" fill="${a}"/><circle cx="200" cy="95" r="36" fill="${a}" opacity=".85"/><rect x="136" y="120" width="8" height="30" fill="${stone}"/><path d="M320 132 V96 Q440 76 560 96 V132z" fill="${stone}"/>`,
      venue: `<rect x="210" y="56" width="180" height="124" rx="6" fill="${stone}"/><path d="M200 56h200l-14-26H214z" fill="${g}"/>${[0,1,2,3,4].map((i) => `<path d="M${214 + i * 37} 56q18 20 37 0" fill="${i % 2 ? '#fff' : g}"/>`).join('')}<rect x="236" y="96" width="56" height="84" fill="${b}" opacity=".6"/><rect x="308" y="96" width="60" height="44" fill="${b}" opacity=".6"/>`,
      street: `<rect x="0" y="140" width="600" height="40" fill="${a}"/><path d="M40 140 V60 H180 V140zM220 140 V40 H380 V140zM420 140 V70 H560 V140z" fill="${stone}"/>${[0,1,2,3,4,5,6,7,8,9,10,11].map((i) => `<rect x="${56 + (i % 4) * 30}" y="${78 + Math.floor(i / 4) * 26}" width="14" height="16" fill="${b}" opacity=".55"/>`).join('')}<rect x="0" y="150" width="600" height="6" fill="#ffffff44"/>`,
      museum: `<rect x="120" y="70" width="360" height="110" fill="${stone}"/><path d="M100 70 L300 26 L500 70z" fill="${stone}"/><rect x="140" y="70" width="320" height="10" fill="${g}"/>${[0,1,2,3,4].map((i) => `<rect x="${160 + i * 62}" y="92" width="22" height="88" fill="${b}" opacity=".55"/>`).join('')}<rect x="270" y="120" width="60" height="60" fill="${b}" opacity=".7"/>`,
      church: `<rect x="250" y="60" width="100" height="120" fill="${stone}"/><path d="M270 180v-60a30 30 0 0 1 60 0v60z" fill="${b}" opacity=".55"/><rect x="286" y="10" width="28" height="50" fill="${stone}"/><path d="M300 0 L300 20 M290 8 H310" stroke="${g}" stroke-width="4"/>`,
      canal: `<rect x="0" y="120" width="600" height="60" fill="${a}"/><path d="M0 120 H600 V132 H0z" fill="${stone}"/><path d="M60 150 H260 L300 132 H520" stroke="${stone}" stroke-width="10" fill="none"/><rect x="330" y="96" width="120" height="26" rx="4" fill="${stone}"/><rect x="350" y="84" width="60" height="14" fill="${g}"/>`,
      station: `<rect x="80" y="80" width="440" height="100" fill="${stone}"/><path d="M60 80 Q300 20 540 80z" fill="${g}"/><rect x="120" y="110" width="360" height="70" fill="${b}" opacity=".5"/><rect x="0" y="160" width="600" height="20" fill="${a}"/>`,
      seaside: `<rect x="0" y="120" width="600" height="60" fill="${a}"/><path d="M0 120 Q150 100 300 120 T600 120 V132 H0z" fill="#ffffff55"/><path d="M120 120 V60 M120 70 Q160 60 190 72" stroke="${stone}" stroke-width="6" fill="none"/><rect x="380" y="70" width="120" height="50" fill="${stone}"/><path d="M370 70 L440 40 L510 70z" fill="${g}"/>`,
      town: `<path d="M20 180 V100 H120 V70 H220 V110 H320 V60 H430 V100 H580 V180z" fill="${stone}"/>${[0,1,2,3,4,5,6,7,8,9,10,11,12,13].map((i) => `<rect x="${40 + i * 38}" y="${112 + (i % 3) * 14}" width="14" height="16" fill="${b}" opacity=".55"/>`).join('')}<rect x="0" y="168" width="600" height="12" fill="${a}"/>`,
      view: `<rect x="0" y="0" width="600" height="180" fill="${b}"/><circle cx="470" cy="50" r="30" fill="${g}" opacity=".9"/><path d="M0 150 L120 100 L220 130 L340 80 L460 120 L600 90 V180 H0z" fill="${stone}" opacity=".85"/><path d="M0 170 L150 130 L300 155 L450 120 L600 140 V180 H0z" fill="${a}"/>`,
      garden: `<rect x="0" y="130" width="600" height="50" fill="${a}"/><circle cx="120" cy="100" r="40" fill="${a}"/><circle cx="180" cy="90" r="30" fill="${a}" opacity=".85"/><circle cx="480" cy="100" r="40" fill="${a}"/><path d="M260 140 V90 Q300 70 340 90 V140z" fill="${stone}"/><rect x="290" y="110" width="20" height="30" fill="${b}" opacity=".6"/>`
    };
    return `<svg viewBox="0 0 600 180" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${sky}${k2[kind] || k2.terrace}</svg>`;
  }

  // ---- Modals / sheet ----
  const MODALS = ['chat', 'menu', 'settings', 'walkEnd', 'pocketIntro', 'permCard', 'langSheet', 'savedWalks'];
  let modalReturn = null;
  function syncMapAria() {
    const any = MODALS.some((m) => $(m)?.classList.contains('on'));
    $('mapwrap')?.setAttribute('aria-hidden', any ? 'true' : 'false');
    if (any) $('mapwrap')?.setAttribute('inert', ''); else $('mapwrap')?.removeAttribute('inert');
  }
  function openModal(id) {
    const el = $(id);
    if (!el) return;
    if (!el.classList.contains('on')) modalReturn = document.activeElement;
    el.classList.add('on');
    syncMapAria();
    const first = el.querySelector('button:not([disabled]), [href], input, select, textarea');
    setTimeout(() => { try { (first || el.querySelector('.box'))?.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    const was = el.classList.contains('on');
    el.classList.remove('on');
    if (id === 'settings') el.classList.remove('overStart');
    el.querySelectorAll('[data-menu-back]').forEach((b) => { b.hidden = true; });
    syncMapAria();
    if (was) {
      if (modalReturn && document.contains(modalReturn)) { try { modalReturn.focus({ preventScroll: true }); } catch (e) {} }
      modalReturn = null;
    }
  }
  $('settings')?.addEventListener('click', (e) => { if (e.target.id === 'settings') closeModal('settings'); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if ($('permCard')?.classList.contains('on')) { $('permNo')?.click(); return; }
      // A page inside the menu: Escape goes back to the menu list first.
      if ($('menu')?.classList.contains('on') && $('menu').dataset.view !== 'home') { menuView('home'); return; }
      if (window.AurumSheet?.isOpen) { window.AurumSheet.stepDown(); return; }
      MODALS.forEach(closeModal); if (window.AurumCall?.isActive?.()) window.AurumCall.minimise();
    }
  });

  // No bottom sheet: full-screen map. Chat opens as its own modal from the
  // top-right chat icon; walks are chosen from the hamburger menu.
  function openChat() {
    beginConversation(); // capture position once when chat opens
    // The full intro bubble has now been seen: later visits get the short opener.
    if (msgs[0] && isGreeting(msgs[0]) && msgs[0].t === GREETING_FULL.t) markChatIntroduced();
    openModal('chat');
    const sc = $('chatBody');
    if (sc) sc.scrollTop = sc.scrollHeight;
  }
  $('pillAvatar')?.addEventListener('click', () => { if (!window.AurumCall?.isActive?.()) openChat(); }); // tap Hannah's picture = chat (not during a call)
  // iOS Safari doesn't resize the layout viewport for the keyboard: fit the chat to the visual viewport.
  const vv = window.visualViewport;
  if (vv) {
    const fitChat = () => {
      const el = $('chat'); if (!el) return;
      el.style.top = vv.offsetTop + 'px';
      el.style.height = vv.height + 'px';
      el.style.bottom = 'auto';
      if (el.classList.contains('on')) scrollMsgsTo(msgs.length - 1);
    };
    vv.addEventListener('resize', fitChat);
    vv.addEventListener('scroll', fitChat);
  }
  $('chatX')?.addEventListener('click', () => closeModal('chat'));
  $('chat')?.addEventListener('click', (e) => { if (e.target.id === 'chat') closeModal('chat'); });

  // ---- Banner / status ----
  let bt;
  let banAction = null;
  function noticeId(text) {
    return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'notice';
  }
  function logNotice(id, text, trigger, values) {
    try {
      window.AurumTelemetry?.log('notice', { id: id || noticeId(text), text: String(text || '').slice(0, 160), trigger: trigger || 'banner', values: values || null });
    } catch (e) {}
  }
  function banner(a, b, opts) {
    logNotice(opts?.id, a, opts?.trigger || 'banner', { sub: b || '', ms: opts?.ms || null, buttons: opts?.buttons ? opts.buttons.map((x) => x.label) : null });
    $('banT').textContent = a; $('banS').textContent = b;
    const bb = $('banBtns');
    banAction = opts?.onTap || null;
    if (bb) {
      if (opts?.buttons?.length) {
        bb.hidden = false;
        const [x, y] = opts.buttons;
        $('banA').textContent = x.label;
        $('banA').onclick = (e) => { e.stopPropagation(); $('banner').classList.remove('on'); x.onClick?.(); };
        const bB = $('banB');
        if (bB) {
          bB.hidden = !y;
          if (y) { bB.textContent = y.label; bB.onclick = (e) => { e.stopPropagation(); $('banner').classList.remove('on'); y.onClick?.(); }; }
          else bB.onclick = null;
        }
      } else { bb.hidden = true; $('banA').onclick = null; $('banB').onclick = null; }
    }
    $('banner').classList.add('on');
    clearTimeout(bt);
    bt = setTimeout(() => { if (!pendingReload) $('banner').classList.remove('on'); }, opts?.ms || 3800);
  }
  let pendingReload = false;
  $('banner')?.addEventListener('click', () => {
    $('banner').classList.remove('on');
    if (pendingReload) { location.reload(); return; }
    if (banAction) { const f = banAction; banAction = null; f(); return; }
    // Off-route re-route offer (item 7): banner text set by map.js.
    if ($('banT')?.textContent === 'Shall I re-route from here?') { M.rerouteFromHere(); return; }
    if ($('banT')?.textContent === "Signal's back. Call Hannah?") { window.AurumCall?.startCall?.(); return; }
    if (M.trail && M.walk.leg > 0) openStop(byId[M.trail.stops[M.walk.leg - 1]], !M.walk.run);
  });

  const IC = {
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
    walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="13" cy="4" r="2"/><path d="M10 21l2-6-3-3 1-5 4 3 3 1M9 12l-3 2"/></svg>',
    acc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="4" r="2"/><path d="M12 7v6h5l2 6M12 10H8M9 14a5 5 0 1 0 6 6"/></svg>'
  };

  // Floating walk controls: the walk pill is gone (session 10 follow-up);
  // the top card holds Pause / End walk, the bottom bar holds Pocket.
  let pocketOffered = false;
  let pocketHintTimer = null;
  function pulsePocket() {
    const b = $('pillPocket'); if (!b) return;
    b.classList.remove('pulse'); void b.offsetWidth; b.classList.add('pulse');
    setTimeout(() => b.classList.remove('pulse'), 4200);
  }
  function showPocketHint() {
    const h = $('pocketHint'); if (!h) return;
    h.hidden = false; h.classList.add('on');
    clearTimeout(pocketHintTimer);
    pocketHintTimer = setTimeout(() => { h.classList.remove('on'); h.hidden = true; }, 6000);
  }
  function updateWalkPill() {
    const t = M.trail;
    if (!t) {
      stopBatteryLog(); pocketOffered = false;
      const pb = $('pillPocket'); if (pb) pb.hidden = true;
      return;
    }
    const fin = M.walk.leg >= t.stops.length;
    if (fin) pocketOffered = false;
    const started = M.walk.run || M.walk.leg > 0 || M.walk.d > 0 || !!M.walk.startedAt;
    const pocketBtn = $('pillPocket');
    if (pocketBtn) pocketBtn.hidden = !started || fin;
    if (M.walk.run) startBatteryLog(); else if (fin) stopBatteryLog();
    // Session 11, Part C2: first walk start is a good moment to offer install.
    if (M.walk.run && !fin && !window.__installWalkOffered && !window.__restoringWalk) {
      window.__installWalkOffered = true;
      try { window.AurumInstall?.walkStarted?.(); } catch (e) {}
    }
    // Hannah offers pocket mode once per walk: by voice in a call, else a
    // one-line hint above the bottom bar; the Pocket button pulses 3 times.
    if (M.walk.run && !fin && !pocketOffered && !window.AurumPocket?.on) {
      pocketOffered = true;
      setTimeout(() => {
        if (!M.walk.run || window.AurumPocket?.on) return;
        // Not while Hannah rings about a stop: offer it on a later update.
        if (window.AurumCall?.isRinging?.()) { pocketOffered = false; return; }
        pulsePocket();
        if (window.AurumCall?.isActive?.() && window.AurumLive?.connected) {
          try { window.AurumLive.sendClientContent('Say now, briefly: "Want to pop your phone in your pocket? Tap Pocket and I\'ll guide you by voice."'); } catch (e) {}
        } else {
          showPocketHint();
        }
      }, 4000);
    }
  }

  function renderTrail() {
    const t = M.trail;
    updateWalkPill(); // pill appears only once a walk is selected
    if (!t) return;
    document.querySelectorAll('.walk').forEach((b) => b.classList.toggle('cur', b.dataset.t === t.title));
    // Session 13: edits to a saved walk save automatically.
    try { if (window.AurumSaved?.getActive?.()) window.AurumSaved.syncActive(t); } catch (e) {}
    status();
  }

  // Top card (session 10 follow-up, Part 1A): the walk. Left icon = next
  // turn (sat-nav style), main line = the turn instruction, distance to the
  // turn, second line = walk progress, then [Pause] [End walk]. Tapping the
  // card opens the stop list.
  const TURN_ICONS = {
    left: '<path d="M15 20V10a4 4 0 0 0-4-4H6"/><path d="M10 2L6 6l4 4"/>',
    right: '<path d="M9 20V10a4 4 0 0 1 4-4h5"/><path d="M14 2l4 4-4 4"/>',
    'slight-left': '<path d="M10 20V11l-4-4"/><path d="M6 11V7h4"/>',
    'slight-right': '<path d="M14 20V11l4-4"/><path d="M18 11V7h-4"/>',
    'sharp-left': '<path d="M10 20V8l-5 5"/><path d="M5 13V8h5"/>',
    'sharp-right': '<path d="M14 20V8l5 5"/><path d="M19 13V8h-5"/>',
    straight: '<path d="M12 21V4"/><path d="M7 9l5-5 5 5"/>',
    uturn: '<path d="M7 20V10a5 5 0 0 1 10 0v10"/><path d="M12 15l5 5 5-5" transform="translate(-5 0)"/>',
    'keep-left': '<path d="M12 21V9l-5 5"/><path d="M7 14V9h5"/>',
    'keep-right': '<path d="M12 21V9l5 5"/><path d="M17 14V9h-5"/>',
    roundabout: '<path d="M12 21v-5"/><path d="M12 16a5 5 0 1 1 5-5"/><path d="M17 11l-3-3 3-3"/>',
    arrive: '<path d="M6 21V4"/><path d="M6 5h11l-2 4 2 4H6"/>'
  };
  function turnIcon(name) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TURN_ICONS[name] || TURN_ICONS.straight}</svg>`;
  }
  function fmtTurnDist(m) {
    if (m == null) return '';
    if (m <= 15) return 'Now';
    if (m < 100) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
    if (m < 1000) return `${Math.round(m / 10) * 10} m`;
    return `${(m / 1000).toFixed(1)} km`;
  }
  // ---- Story / venue cards (session 12: place cards live in the bottom sheet) ----
  let sheetItem = null, sheetMode = null;
  const trCache = {};
  const trI18n = {};
  const TR_KEY = 'aurum-tr';
  let trSaved = null;
  function trLoadSaved() {
    if (trSaved) return trSaved;
    try { trSaved = JSON.parse(localStorage.getItem(TR_KEY) || '{}') || {}; } catch (e) { trSaved = {}; }
    return trSaved;
  }
  function trSave(key, text) {
    const all = trLoadSaved();
    all[key] = text;
    const keys = Object.keys(all);
    if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete all[k];
    try { localStorage.setItem(TR_KEY, JSON.stringify(all)); } catch (e) {}
  }
  function trLoadI18n(lg) {
    if (trI18n[lg]) return trI18n[lg];
    trI18n[lg] = fetch('/data/stories-i18n.' + lg + '.json')
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}));
    return trI18n[lg];
  }
  async function storyTranslation(s) {
    const lg = store.lang || 'en';
    if (lg === 'en') return s.s;
    const key = lg + s.id;
    if (trCache[key]) return trCache[key];
    const saved = trLoadSaved();
    if (saved[key]) { trCache[key] = saved[key]; return saved[key]; }
    const map = await trLoadI18n(lg);
    if (map && map[s.id]) { trCache[key] = map[s.id]; return map[s.id]; }
    try {
      if (!navigator.onLine) return s.s;
      const r = await fetch('/api/translate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: s.s, lang: lg, name: s.n })
      });
      if (r.ok) {
        const j = await r.json();
        if (j.text) { trCache[key] = j.text; trSave(key, j.text); return j.text; }
      }
    } catch (e) {}
    return s.s;
  }

  // ---- Session 12: place card + stop list in the shared bottom sheet ----
  const SHEET_IC = {
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 3"/></svg>',
    walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="13" cy="4" r="2"/><path d="M10 21l2-6-3-3 1-5 4 3 3 1M9 12l-3 2"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>',
    nav: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 11l18-8-8 18-2-8z"/></svg>',
    globe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>',
    speaker: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5L6 9H2v6h4l5 4V5z" fill="currentColor" stroke="none"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9.5 9.5 0 0 1 0 13"/></svg>'
  };
  let placeOpenedAt = 0;
  function sheetOpen(kind, html, height, onHeight, forceHeight, via, cardKind) {
    const S = window.AurumSheet;
    if (!S) return false;
    if (kind === 'place' && !S.isOpen) placeOpenedAt = Date.now();
    return S.open({ kind, html, height: height || (kind === 'place' ? 'half' : 'peek'), onHeight, forceHeight: !!forceHeight, via, cardKind, onClose: (reason) => {
      M.setSelected?.(null);
      if (kind !== 'place') return;
      const how = reason === 'x' ? 'x' : reason === 'drag' ? 'drag' : reason === 'map_tap' ? 'map_tap' : null;
      if (how) try { window.AurumTelemetry?.log('place_card', { action: 'close', how, secondsOpen: Math.round((Date.now() - placeOpenedAt) / 1000) }); } catch (e) {}
      // Closing a place card after an arrival resumes the walk (session 06 item 1).
      if (sheetMode === 'stop' && M.pendingBreak && M.trail?.venue) { M.pendingBreak = false; openVenue(M.trail.venue, true); return; }
      if (M.trail && M.walk.leg > 0 && M.walk.leg < M.trail.stops.length && !M.walk.run && !M.demo) M.continueWalk();
      if (M.trail && M.walk.leg >= M.trail.stops.length) setTimeout(showEndCard, 250);
    } });
  }
  // Re-render the open place card after the walk changes (Add/Remove button label).
  function refreshPlaceCard() {
    if (!window.AurumSheet?.isOpen || window.AurumSheet.kind !== 'place' || !sheetItem) return;
    const html = sheetMode === 'venue' ? venueCardHtml(sheetItem, '') : placeCardHtml(sheetItem, '');
    window.AurumSheet.setHtml(html);
    bindPlaceCard(sheetItem);
  }
  function bindPlaceCard(item) {
    const body = $('sheetBody');
    if (!body) return;
    body.onclick = (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (sheetMode === 'venue') {
        const v = item;
        if (act === 'hear') { window.AurumSheet?.close('hear'); window.AurumCall?.startCall?.(); return; }
        // Route to the venue itself, not a nearby landmark (review C2). During a
        // walk it is added as a detour, so the walk carries on afterwards.
        if (act === 'dir') {
          window.AurumSheet?.close('dir');
          if (v.lat == null) { banner(v.n, v.addr || 'Follow the map'); return; }
          M.startDetour('food', { id: v.id, name: v.n, lat: v.lat, lng: v.lng, kind: (v.kinds || [])[0] || 'cafe', venueId: v.id })
            .then((res) => { if (res?.ok) { banner(`Heading to ${v.n}`, 'Follow the route on the map'); status(); } else banner(`Couldn't plan a route to ${v.n}`, 'Try again in a moment'); });
          return;
        }
        if (act === 'web') { if (v.web) window.open(v.web, '_blank', 'noopener'); else window.open('https://www.google.com/maps/search/' + encodeURIComponent(v.n + ', Bath'), '_blank', 'noopener'); return; }
        if (act === 'break') { addVenueBreak(v); return; }
        return;
      }
      const s = item;
      if (act === 'hear') { window.AurumSheet?.close('hear'); window.AurumCall?.talkAbout?.(s); return; }
      if (act === 'toggle') { toggleStopOnWalk(s); return; }
      if (act === 'dir') { window.AurumSheet?.close('dir'); M.guideTo(s.id).then((ok) => { if (ok) banner(`Heading to ${s.n}`, 'Follow the route on the map'); }); return; }
      if (act === 'web') { window.open('https://www.google.com/maps/search/' + encodeURIComponent(s.n + ', Bath'), '_blank', 'noopener'); return; }
    };
  }
  function distLine(o) {
    if (M.distLabel) return M.distLabel(o);
    const d = Math.round(M.dist(M.me, o));
    const mins = Math.max(1, Math.round(walkMin(d * 1.3)));
    return `${mins} min walk · ${km(d)}`;
  }
  function hookOf(s) {
    const first = String(s.s || '').split(/(?<=[.!?])\s/)[0] || '';
    return first.length > 110 ? first.slice(0, 107).replace(/\s+\S*$/, '') + '…' : first;
  }
  function placeFacts(s) {
    const F = window.AurumFacts;
    if (!F?.ready?.()) return [];
    try {
      const near = F.nearby({ lat: s.lat, lng: s.lng }, { radiusM: 60, limit: 6, theme: store.theme || 'surprise' });
      return near.filter((g) => g.stop === s.id || g.title === s.n || g.distM <= 25).slice(0, 4);
    } catch (e) { return []; }
  }
  function placeCardHtml(s, mode) {
    const i = M.trail ? M.trail.stops.indexOf(s.id) : -1;
    const onWalk = i >= 0;
    const kick = i >= 0 ? `Stop ${i + 1} of ${M.trail.stops.length}${mode === 'walk' ? ' · You are here' : ''}` : 'Landmark nearby';
    const hero = `<div class="pc-hero">${s.img ? `<img src="${esc(s.img)}" alt="${esc(s.n)}" loading="lazy">` : art(s.a)}${s.imgCredit ? `<div class="img-credit">${esc(photoCredit(s.imgCredit))}</div>` : ''}</div>`;
    const addLabel = onWalk ? 'Remove from walk' : 'Add to walk';
    const addIcon = onWalk ? SHEET_IC.minus : SHEET_IC.plus;
    // Standing at the stop (mode 'walk'): no Remove, no Directions, only the
    // story and the website; Remove is never styled as a main button (live
    // review 5).
    const here = mode === 'walk';
    const actions = `<div class="pc-actions"><button type="button" class="btn pri" data-act="hear">${SHEET_IC.speaker}Hear the story</button></div>
      <div class="pc-row">${here ? '' : `<button type="button" class="btn${M.trail ? '' : ' is-off'}" data-act="toggle"${M.trail ? '' : ' aria-disabled="true"'}>${addIcon}${addLabel}</button><button type="button" class="btn" data-act="dir">${SHEET_IC.nav}Directions</button>`}<button type="button" class="btn" data-act="web">${SHEET_IC.globe}Website</button></div>`;
    const info = `<div class="pc-info"><span>${SHEET_IC.clock}Hours not in our guide yet</span><span>${SHEET_IC.ticket}Check before you go</span></div>`;
    const story = `<p class="pc-story">${esc(s.s)}${s.changeable ? ' Check before you go.' : ''}</p>`;
    const facts = placeFacts(s);
    const factsHtml = facts.length ? `<ul class="pc-facts">${facts.map((g) => `<li><b>${esc(g.title)}</b>${esc(g.fact)}</li>`).join('')}</ul>` : '';
    const more = `<div class="pc-more"><b>Good to know</b><br>${esc((s.t || []).filter((x) => x !== 'indoor').map((x) => x[0].toUpperCase() + x.slice(1)).join(' · '))}${s.m ? ` · about ${s.m} min to look around` : ''}${s.steep ? ' · includes a steep climb' : ''}${s.sf === false ? ' · not step-free' : ''}</div>`;
    return hero + `<div class="pc-kick">${esc(kick)}</div><h2 class="pc-name">${esc(s.n)}</h2>${here ? '' : `<div class="pc-sub">${esc(distLine(s))}</div>`}${actions}${info}${story}${factsHtml}${more}`;
  }
  function venueCardHtml(v, mode) {
    const Vv = window.AurumVenues;
    const kindLabel = { cafe: 'Café', lunch: 'Lunch', dinner: 'Dinner' }[(v.kinds && v.kinds[0]) || (v.k === 'coffee' ? 'cafe' : v.k === 'wine' ? 'dinner' : 'lunch')] || 'Place';
    const kick = `${v.partner ? 'Partner · ' : ''}${kindLabel}${v.band ? ' · ' + v.band : ''}${v.area ? ' · ' + v.area : ''}`;
    const hero = `<div class="pc-hero">${art('venue')}</div>`;
    const h = Vv?.hoursAt ? Vv.hoursAt(v, M.nowDate ? M.nowDate() : new Date()) : { text: 'hours not known' };
    const hoursLine = h.text === 'hours not known' ? 'Hours not in our guide yet' : `${h.text[0].toUpperCase() + h.text.slice(1)} · check before you go`;
    const priceLine = v.priceNote ? v.priceNote : (v.band ? `Price band ${v.band}` : 'Prices not in our guide yet');
    const actions = `<div class="pc-actions"><button type="button" class="btn pri" data-act="hear">${SHEET_IC.speaker}Hear about it</button></div>
      <div class="pc-row"><button type="button" class="btn" data-act="dir">${SHEET_IC.nav}Directions</button><button type="button" class="btn" data-act="web">${SHEET_IC.globe}Website</button><button type="button" class="btn" data-act="break">${SHEET_IC.plus}Break</button></div>`;
    const info = `<div class="pc-info"><span>${SHEET_IC.clock}${esc(hoursLine)}</span><span>${SHEET_IC.ticket}${esc(priceLine)}</span></div>`;
    const chips = (v.goodFor || []).length ? `<div class="pc-more"><b>Good for</b><br>${esc(v.goodFor.join(' · '))}</div>` : '';
    const dietTxt = (v.diet || []).map((d) => ({ vegan_only: 'Fully vegan', vegetarian_only: 'Vegetarian', vegan_options: 'Vegan options', veggie_options: 'Vegetarian options', gluten_free_options: 'Gluten-free options', halal: 'Halal' }[d] || d)).join(' · ');
    const dogsTxt = v.dogs === 'inside' ? 'Dogs welcome inside' : v.dogs === 'outside_only' ? 'Dogs welcome outside only' : v.dogs === 'no' ? 'No dogs' : '';
    const toiletsTxt = v.toilets === 'customers' ? 'Customer toilets' : v.toilets === 'no' ? 'No customer toilets' : (v.kinds || []).includes('cafe') ? 'Customer toilets (caf\u00E9)' : '';
    const more = `<div class="pc-more"><b>Good to know</b><br>${esc(v.d || '')}${v.cuisine ? `<br>Cuisine: ${esc(v.cuisine)}` : ''}${v.addr ? `<br>${esc(v.addr)}` : ''}${v.stepFree && v.stepFree !== 'unknown' ? `<br>Step-free: ${esc(String(v.stepFree))}` : ''}${v.booking ? `<br>Booking: ${esc(String(v.booking).replace(/_/g, ' '))}` : ''}${dietTxt ? `<br>Diet: ${esc(dietTxt)}` : ''}${dogsTxt ? `<br>${esc(dogsTxt)}` : ''}${toiletsTxt ? `<br>${esc(toiletsTxt)}` : ''}${v.sample ? '<br>Sample venue (demo).' : ''}</div>`;
    const ta = v.ta ? `<div class="pc-more"><a href="${esc(v.ta)}" target="_blank" rel="noopener">Reviews on Tripadvisor ↗</a></div>` : '';
    return hero + `<div class="pc-kick">${esc(kick)}</div><h2 class="pc-name">${esc(v.n)}</h2><div class="pc-sub">${esc(distLine(v))}</div>${actions}${info}${chips}${more}${ta}`;
  }
  // "Photo: Diliff · Wikimedia Commons", without saying Wikimedia Commons twice
  // when that is the credit itself (review U4).
  function photoCredit(c) {
    let who = String(c || '').replace(/\s+/g, ' ').trim();
    // Raw Commons credits read like "Thermae_Spa.jpg: NH53 derivative work:
    // Simple Bob (talk)": keep the last author only (live review 5).
    who = who.split(/derivative work:/i).pop();
    who = who.replace(/^[^:]*\.(jpe?g|png|tiff?|gif|webp|svg)\s*:\s*/i, '').replace(/\((talk|contribs?)\)/gi, '').replace(/\s+/g, ' ').trim();
    if (who.length > 48) who = who.slice(0, 46).trim() + '\u2026';
    const commons = /wikimedia commons/i.test(who);
    return commons ? `Photo: ${who}` : `Photo: ${who} · Wikimedia Commons`;
  }
  function openStop(s, walking, via) {
    sheetMode = 'stop'; sheetItem = s;
    M.setSelected?.({ kind: 'poi', id: s.id });
    const html = placeCardHtml(s, walking ? 'walk' : '');
    sheetOpen('place', html, 'half', null, false, via, 'poi');
    if ((store.lang || 'en') !== 'en') {
      storyTranslation(s).then((txt) => {
        if (sheetItem !== s) return;
        const el = document.querySelector('#sheetBody .pc-story');
        if (el) el.textContent = txt + (s.changeable ? ' Check before you go.' : '');
      }).catch(() => {});
    }
    bindPlaceCard(s);
  }
  function openVenue(v, walking, via) {
    sheetMode = 'venue'; sheetItem = v;
    M.setSelected?.({ kind: 'venue', id: v.id });
    const html = venueCardHtml(v, walking ? 'walk' : '');
    sheetOpen('place', html, 'half', null, false, via, 'venue');
    bindPlaceCard(v);
  }
  // B5: tapping a cluster at high zoom lists the places inside it.
  function openCluster(items) {
    if (!items || !items.length) return;
    sheetMode = 'cluster'; sheetItem = null;
    M.setSelected?.(null);
    const rows = items.map((it) => {
      const isVenue = it.type === 'venue';
      const sub = isVenue ? 'Place to eat or drink' : 'Landmark';
      return `<li class="sl-row"><span class="sl-n">${isVenue ? '🍽' : '★'}</span><span class="sl-t">${esc(it.name)}<span class="sl-s">${sub}</span></span><button type="button" class="sl-btn sl-skip" data-act="pick" data-type="${esc(it.type)}" data-id="${esc(it.id)}">Open</button></li>`;
    }).join('');
    const html = `<div class="sl-head"><h2>Places here</h2><div class="sl-meta">${items.length} places close together</div></div><ul class="sl-list">${rows}</ul>`;
    sheetOpen('place', html, 'half', null, true, 'list', 'poi');
    const body = $('sheetBody');
    if (body) body.onclick = (e) => {
      const b = e.target.closest('[data-act="pick"]'); if (!b) return;
      const type = b.dataset.type, id = b.dataset.id;
      if (type === 'venue') { const v = window.AurumVenues?.byId?.(id); if (v) openVenue(v, false, 'list'); return; }
      const s = byId[id]; if (s) openStop(s, false, 'list');
    };
  }
  // With no walk, Add to walk is greyed out and says how to get a walk;
  // Directions is the way to go somewhere (owner, Dec 2026: it used to start
  // a route, the same as Directions).
  function noWalkToAdd() {
    banner('No walk yet', 'Plan a walk first, then add places to it', { ms: 7000, id: 'no-walk-add', buttons: [{ label: 'Plan a walk', onClick: () => { window.AurumSheet?.close('add'); openPlanSheet(); } }] });
  }
  async function toggleStopOnWalk(s) {
    if (!M.trail) { noWalkToAdd(); return; }
    const i = M.trail.stops.indexOf(s.id);
    if (i >= 0) {
      if (i < M.walk.leg) { banner('Already visited', `${s.n} is behind you on this walk`); return; }
      const snap = await M.removeStop(i);
      if (!snap) { banner('Can\'t remove that stop', 'A walk needs at least one stop'); return; }
      if (snap.last) { await finishWalkEarly('last_stop_removed'); return; }
      try { window.AurumTelemetry?.log('walk_edit', { action: 'remove', stop: s.n, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {}
      tellHannahWalk('removed', s.n);
      window.AurumDialog?.showToast(`Removed ${s.n}`, 'Undo', async () => {
        const ok = await M.undoEdit(snap);
        if (ok) { try { window.AurumTelemetry?.log('walk_edit', { action: 'undo', stop: s.n, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {} tellHannahWalk('undo', s.n); refreshStopList(); refreshPlaceCard(); }
      });
      refreshStopList();
      refreshPlaceCard();
      return;
    }
    const extra = await M.addToWalk(s.id);
    if (extra >= 0) {
      try { window.AurumTelemetry?.log('walk_edit', { action: 'add', stop: s.n, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {}
      banner(`${s.n} added`, extra > 0 ? `Added — about ${extra} min extra` : 'Already on your walk');
      tellHannahWalk('added', s.n);
      refreshStopList();
      refreshPlaceCard();
    }
  }
  async function addVenueBreak(v) {
    if (!M.trail) { banner('Pick a walk first', 'Then add a café or meal as your break'); return; }
    window.AurumSheet?.close('break');
    // editTrail keeps the order and progress; a plain applyTrail re-sorted the
    // walk and sent a visitor mid-walk back to stop 1.
    const ok = await M.editTrail([...M.trail.stops], { venueId: v.id, brAfter: M.trail.brAfter });
    if (!ok) { banner(`Couldn't add ${v.n}`, M.lastApplyError || 'Try another place'); return; }
    banner(`${v.n} added as your break`, 'Your walk has been re-planned');
    tellHannahWalk('break', v.n);
  }
  function walkStopsLine() {
    const t = M.trail; if (!t) return '';
    const parts = [];
    t.stops.forEach((id, i) => {
      const s = byId[id];
      if (i === M.walk.leg) parts.push(`${s.n} (now)`);
      else if (M.skipped?.has(i)) parts.push(`${s.n} (skipped)`);
      else if (i < M.walk.leg) parts.push(`${s.n} (visited)`);
      else parts.push(s.n);
      if (t.venue && i === t.brAfter) parts.push(`${t.brKind === 'cafe' ? 'coffee' : t.brKind === 'dinner' ? 'dinner' : t.brKind === 'afternoon_tea' ? 'afternoon tea' : 'lunch'} break`);
    });
    return parts.join(', ');
  }
  function tellHannahWalk(what, name) {
    if (!window.AurumCall?.isActive?.() || !window.AurumLive?.connected) return;
    const verb = what === 'removed' ? 'removed' : what === 'skipped' ? 'skipped' : what === 'added' ? 'added' : what === 'undo' ? 'put back' : what === 'loop' ? 'changed the route to' : what === 'reordered' ? 'moved' : 'changed';
    const note = `[WALK] The visitor ${verb} ${name}. Stops now: ${walkStopsLine()}. Do not mention removed stops again.`;
    try { window.AurumLive.sendClientContent(note); } catch (e) {}
  }
  function refreshStopList() {
    if (window.AurumSheet?.isOpen && window.AurumSheet.kind === 'stops') renderStopList();
  }
  // Session 19: reorder mode (▲▼ buttons) and drag state.
  let reorderMode = false;
  let dragState = null;
  function stopListHtml() {
    const t = M.trail; if (!t) return '';
    const it = M.itinerary ? M.itinerary() : null;
    const tot = it?.totals;
    const realStops = t.stops.filter((id) => !byId[id]?.detour).length;
    const meta = `${realStops} stop${realStops === 1 ? '' : 's'}${t.venue ? ' + break' : ''}${tot ? ` · about ${fmt(tot.totalMinutes)} · ${km(tot.metres)}` : ''}`;
    const loopSeg = `<div class="opts sl-loop" role="group" aria-label="Route type"><button type="button" data-act="loop" data-loop="0" aria-pressed="${!t.loop}">One way</button><button type="button" data-act="loop" data-loop="1" aria-pressed="${!!t.loop}">Back to start</button></div>`;
    const warns = M.walkWarnings ? M.walkWarnings() : [];
    const warnLine = warns.length ? `<div class="sl-warn" role="status">${warns.map((w) => `<div>⚠ ${esc(w.text)}</div>`).join('')}</div>` : '';
    const rowWarn = (row) => { const w = warns.find((x) => x.row === row); return w ? `<span class="sl-s sl-warnrow">⚠ ${esc(w.text)}</span>` : ''; };
    const tools = `<div class="sl-tools"><button type="button" class="btn sl-reorder${reorderMode ? ' on' : ''}" data-act="reorder-toggle" aria-pressed="${reorderMode}">${reorderMode ? 'Done' : 'Reorder'}</button><button type="button" class="btn sl-best" data-act="best-order">Best order</button></div>`;
    let h = `<div class="sl-head"><h2>${esc(t.title)}${t.edited ? ' <span class="sl-edited">(edited)</span>' : ''}</h2><div class="sl-meta">${esc(meta)}</div>${loopSeg}${tools}${warnLine}</div><ul class="sl-list">`;
    let stopNo = 0;
    let rows = it ? it.rows : [];
    // While a debounced reorder is waiting for the route, show the new order
    // straight away with the times still to come.
    if (reorderPending) {
      const order = reorderPending.stops;
      const stopRows = rows.filter((r) => r.type === 'stop');
      const byStop = new Map(stopRows.map((r) => [r.id, r]));
      const ordered = order.map((id) => byStop.get(id)).filter(Boolean);
      let k = 0;
      rows = rows.map((r) => (r.type === 'stop' ? { ...ordered[k++], arrive: '…' } : r));
    }
    rows.forEach((r) => {
      if (r.type === 'walk') return;
      if (r.type === 'detour') {
        const label = r.kind === 'toilet' ? 'Toilet stop' : r.kind === 'cash' ? 'Cash machine' : r.kind === 'water' ? 'Water refill' : r.kind === 'pharmacy' ? 'Pharmacy' : r.kind === 'food' ? 'Food stop' : r.kind === 'coffee' ? 'Coffee stop' : r.kind === 'shelter' ? 'Out of the rain' : 'Stop';
        h += `<li class="sl-row det" data-detour="1"><span class="sl-n">WC</span><span class="sl-t">${esc(label)} · ${esc(r.name)}<span class="sl-s">${esc(r.arrive)} · ${r.minutes} min</span></span><button type="button" class="sl-btn sl-x" data-act="remove-detour" aria-label="Remove ${esc(r.name)}">×</button></li>`;
        return;
      }
      if (r.type === 'stop') {
        const i = stopNo++;
        const s = byId[r.id];
        const isSkipped = M.skipped?.has(i);
        const done = i < M.walk.leg && !isSkipped;
        // 'Now' and Skip only once the walk has started: a walk planned for
        // tomorrow has no current stop (live review 5).
        const now = i === M.walk.leg && walkStarted();
        const cls = isSkipped ? 'skipped' : done ? 'done' : now ? 'now' : '';
        const locked = M.isLockedRow ? M.isLockedRow(i) : false;
        const sub = isSkipped ? 'Skipped' : done ? `Visited · ${r.arrive === 'Visited' ? '' : ''}${r.arrive}` : now ? `Now${r.arrive ? ` · ${r.arrive}` : ''}` : r.arrive;
        const right = now ? `<button type="button" class="sl-btn sl-skip" data-act="skip">Skip</button>` : (!done && !isSkipped ? `<button type="button" class="sl-btn sl-x" data-act="remove" data-i="${i}" aria-label="Remove ${esc(s.n)}">×</button>` : '');
        const handle = locked ? '<span class="sl-handle locked" aria-hidden="true"></span>' : `<button type="button" class="sl-handle" data-act="drag-handle" data-i="${i}" aria-label="Drag to reorder ${esc(s.n)}">≡</button>`;
        const arrows = reorderMode && !locked ? `<span class="sl-arrows"><button type="button" class="sl-arrow" data-act="move-up" data-i="${i}" aria-label="Move ${esc(s.n)} up"${i === 0 ? ' disabled' : ''}>▲</button><button type="button" class="sl-arrow" data-act="move-down" data-i="${i}" aria-label="Move ${esc(s.n)} down"${i === t.stops.length - 1 ? ' disabled' : ''}>▼</button></span>` : '';
        h += `<li class="sl-row ${cls}${locked ? ' locked' : ''}" data-i="${i}" data-row="stop">${handle}<span class="sl-n">${done || isSkipped ? '✓' : i + 1}</span><span class="sl-t">${esc(s.n)}<span class="sl-s${now ? ' now' : ''}">${esc(sub)}</span></span>${arrows}${right}</li>`;
      } else if (r.type === 'break') {
        const icon = r.kind === 'dinner' ? '🍷' : r.kind === 'cafe' ? '☕' : '🍽';
        const bi = t.brAfter;
        const locked = M.isLockedRow ? M.isLockedRow(bi) : false;
        const handle = locked ? '<span class="sl-handle locked" aria-hidden="true"></span>' : `<button type="button" class="sl-handle" data-act="drag-handle" data-i="${bi}" data-break="1" aria-label="Drag to reorder ${esc(r.name)}">≡</button>`;
        const arrows = reorderMode && !locked ? `<span class="sl-arrows"><button type="button" class="sl-arrow" data-act="move-up" data-i="${bi}" data-break="1" aria-label="Move ${esc(r.name)} up"${bi === 0 ? ' disabled' : ''}>▲</button><button type="button" class="sl-arrow" data-act="move-down" data-i="${bi}" data-break="1" aria-label="Move ${esc(r.name)} down"${bi === t.stops.length - 1 ? ' disabled' : ''}>▼</button></span>` : '';
        h += `<li class="sl-row brk${locked ? ' locked' : ''}" data-break="1" data-i="${bi}" data-row="break">${handle}<span class="sl-n">${icon}</span><span class="sl-t">${esc(r.name)}<span class="sl-s">${esc(r.arrive)} · ${r.kind === 'afternoon_tea' ? 'afternoon tea' : r.kind} · ${r.minutes} min</span>${rowWarn('break')}</span>${arrows}<button type="button" class="sl-btn sl-x" data-act="remove-break" aria-label="Remove ${esc(r.name)}">×</button></li>`;
      } else if (r.type === 'return') {
        h += `<li class="sl-row ret"><span class="sl-n">⚑</span><span class="sl-t">Back to ${esc(r.to)}<span class="sl-s">${esc(r.arrive)} · ${r.minutes} min</span></span></li>`;
      }
    });
    h += '</ul>';
    h += `<button type="button" class="sl-add" data-act="add"><span class="sl-n">+</span>Add a stop</button><div id="slSearch"></div>`;
    return h;
  }
  // Session 19: one reorder path for drag, ▲▼, Best order and voice/chat.
  // Rapid moves are debounced 400 ms so several quick taps make one routing
  // request (brief Part B1). The list updates at once; the route recalculates
  // once the visitor stops moving rows.
  let reorderPending = null;
  function flushReorder() {
    const p = reorderPending;
    reorderPending = null;
    if (!p) return;
    (async () => {
      const before = p.before;
      const snap = await M.applyOrder(p.stops);
      if (!snap) { banner('That stop can\'t move', 'Visited and current stops stay where they are'); renderStopList(); return; }
      const after = M.itinerary ? M.itinerary() : null;
      const warns = M.walkWarnings ? M.walkWarnings().map((w) => w.text) : [];
      try {
        window.AurumTelemetry?.log('walk_edit', {
          action: 'reorder', via: p.via, fromIndex: p.from, toIndex: p.to,
          minutesBefore: before?.totals.totalMinutes ?? null, minutesAfter: after?.totals.totalMinutes ?? null,
          kmBefore: before ? Math.round(before.totals.metres / 100) / 10 : null,
          kmAfter: after ? Math.round(after.totals.metres / 100) / 10 : null,
          warnings: warns
        });
      } catch (e) {}
      tellHannahWalk('reordered', snap.name || 'a stop');
      window.AurumDialog?.showToast(`Moved ${snap.name || 'stop'}`, 'Undo', async () => {
        const ok = await M.undoEdit(snap);
        if (ok) {
          try { window.AurumTelemetry?.log('walk_edit', { action: 'undo', via: p.via, fromIndex: p.to, toIndex: p.from }); } catch (e) {}
          tellHannahWalk('undo', snap.name || 'stop');
          renderStopList();
        }
      });
      renderStopList();
    })();
  }
  async function doReorder(from, to, via) {
    if (!M.trail) return false;
    const t = M.trail;
    const base = reorderPending ? reorderPending.stops.slice() : t.stops.slice();
    if (from < 0 || from >= base.length || to < 0 || to >= base.length || from === to) return false;
    if (M.isLockedRow && (M.isLockedRow(from) || M.isLockedRow(to))) { banner('That stop can\'t move', 'Visited and current stops stay where they are'); return false; }
    // Show the new order straight away; the route catches up after 400 ms.
    const [moved] = base.splice(from, 1);
    base.splice(to, 0, moved);
    if (!reorderPending) {
      reorderPending = { stops: base, from, to, via: via || 'drag', before: M.itinerary ? M.itinerary() : null, timer: 0 };
    } else {
      reorderPending.stops = base;
      reorderPending.to = to;
      reorderPending.via = via || reorderPending.via;
    }
    renderStopList();
    clearTimeout(reorderPending.timer);
    reorderPending.timer = setTimeout(flushReorder, 400);
    return true;
  }
  async function doBestOrder(via) {
    if (!M.trail) return false;
    const before = M.itinerary ? M.itinerary() : null;
    const res = await M.bestOrder();
    if (!res) { banner('Nothing to reorder', 'Visited and current stops stay fixed'); return false; }
    const after = M.itinerary ? M.itinerary() : null;
    const warns = M.walkWarnings ? M.walkWarnings().map((w) => w.text) : [];
    try {
      window.AurumTelemetry?.log('walk_edit', {
        action: 'best_order', via: via || 'buttons',
        minutesBefore: before?.totals.totalMinutes ?? null, minutesAfter: after?.totals.totalMinutes ?? null,
        kmBefore: res.kmBefore, kmAfter: res.kmAfter, warnings: warns
      });
    } catch (e) {}
    const saved = res.kmBefore - res.kmAfter;
    banner(saved > 0.05 ? `Best order found — ${saved.toFixed(1)} km shorter` : 'Already in a good order', saved > 0.05 ? 'Tap Undo to go back' : '');
    window.AurumDialog?.showToast('Best order applied', 'Undo', async () => {
      const ok = await M.undoEdit(res);
      if (ok) {
        try { window.AurumTelemetry?.log('walk_edit', { action: 'undo', via: via || 'buttons' }); } catch (e) {}
        renderStopList();
      }
    });
    renderStopList();
    return true;
  }
  // Drag by the ≡ handle only (session 19, Part A). Pointer events so it works
  // with mouse and touch; the sheet's own drag and list scroll are untouched.
  function bindStopDrag(body) {
    body.onpointerdown = (e) => {
      const h = e.target.closest('[data-act="drag-handle"]');
      if (!h || h.classList.contains('locked')) return;
      const row = h.closest('.sl-row');
      if (!row) return;
      e.preventDefault();
      const i = Number(h.dataset.i);
      if (M.isLockedRow && M.isLockedRow(i)) return;
      const list = row.parentElement;
      const rows = [...list.querySelectorAll('.sl-row[data-row]')];
      dragState = { i, row, list, rows, startY: e.clientY, lastY: e.clientY, moved: false, target: i };
      row.classList.add('dragging');
      try { h.setPointerCapture?.(e.pointerId); } catch (err) {}
      try { navigator.vibrate && navigator.vibrate(8); } catch (err) {}
      const move = (ev) => {
        if (!dragState) return;
        const dy = ev.clientY - dragState.startY;
        if (Math.abs(dy) > 4) dragState.moved = true;
        dragState.row.style.transform = `translateY(${dy}px)`;
        // Find the row under the pointer and move the others aside.
        const y = ev.clientY;
        const others = dragState.rows.filter((r) => r !== dragState.row);
        let target = dragState.i;
        for (const r of others) {
          const rc = r.getBoundingClientRect();
          if (y > rc.top && y < rc.bottom) { target = Number(r.dataset.i); break; }
        }
        dragState.target = target;
        const h = dragState.row.getBoundingClientRect().height;
        for (const r of others) {
          const ri = Number(r.dataset.i);
          let shift = 0;
          if (target > dragState.i && ri > dragState.i && ri <= target) shift = -h;
          else if (target < dragState.i && ri >= target && ri < dragState.i) shift = h;
          r.style.transform = shift ? `translateY(${shift}px)` : '';
        }
        // Auto-scroll near the top/bottom edge of the sheet.
        const sc = $('sheetScroll');
        if (sc) {
          const sr = sc.getBoundingClientRect();
          if (y < sr.top + 60) sc.scrollTop -= 12;
          else if (y > sr.bottom - 60) sc.scrollTop += 12;
        }
        dragState.lastY = y;
      };
      const up = async () => {
        if (!dragState) return;
        const st = dragState;
        dragState = null;
        st.row.classList.remove('dragging');
        st.row.style.transform = '';
        for (const r of st.rows) r.style.transform = '';
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('pointercancel', up);
        if (!st.moved) return;
        // Work out the drop index from the pointer position over the rows.
        const y = st.lastY;
        let to = st.i;
        const others = st.rows.filter((r) => r !== st.row);
        for (const r of others) {
          const rc = r.getBoundingClientRect();
          if (y > rc.top && y < rc.bottom) { to = Number(r.dataset.i); break; }
        }
        if (to === st.i) {
          // Dropped between rows: use the nearest row centre.
          let best = Infinity;
          for (const r of others) {
            const rc = r.getBoundingClientRect();
            const d = Math.abs(y - (rc.top + rc.bottom) / 2);
            if (d < best) { best = d; to = Number(r.dataset.i); }
          }
        }
        if (to !== st.i) await doReorder(st.i, to, 'drag');
        else renderStopList();
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      document.addEventListener('pointercancel', up);
    };
  }
  function renderStopList() {
    const body = $('sheetBody');
    if (!body) return;
    body.innerHTML = stopListHtml();
    bindStopDrag(body);
    body.onclick = async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (act === 'skip') {
        const snap = await M.skipCurrent();
        if (!snap) return;
        if (!M.trail || M.walk.leg >= M.trail.stops.length) { await finishWalkEarly('last_stop_removed'); return; }
        try { window.AurumTelemetry?.log('walk_edit', { action: 'skip', stop: snap.name, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {}
        tellHannahWalk('skipped', snap.name);
        window.AurumDialog?.showToast(`Skipped ${snap.name}`, 'Undo', async () => {
          const ok = await M.undoEdit(snap);
          if (ok) { try { window.AurumTelemetry?.log('walk_edit', { action: 'undo', stop: snap.name, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {} tellHannahWalk('undo', snap.name); refreshStopList(); }
        });
        renderStopList();
        return;
      }
      if (act === 'remove') {
        const i = Number(b.dataset.i);
        const snap = await M.removeStop(i);
        if (!snap) { banner('Can\'t remove that stop', 'A walk needs at least one stop'); return; }
        if (snap.last) { await finishWalkEarly('last_stop_removed'); return; }
        try { window.AurumTelemetry?.log('walk_edit', { action: 'remove', stop: snap.name, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {}
        tellHannahWalk('removed', snap.name);
        window.AurumDialog?.showToast(`Removed ${snap.name}`, 'Undo', async () => {
          const ok = await M.undoEdit(snap);
          if (ok) { try { window.AurumTelemetry?.log('walk_edit', { action: 'undo', stop: snap.name, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {} tellHannahWalk('undo', snap.name); refreshStopList(); }
        });
        renderStopList();
        return;
      }
      if (act === 'remove-break') {
        const snap = await M.removeStop('break');
        if (!snap) return;
        try { window.AurumTelemetry?.log('walk_edit', { action: 'remove', stop: snap.name, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {}
        tellHannahWalk('removed', snap.name);
        window.AurumDialog?.showToast(`Removed ${snap.name}`, 'Undo', async () => {
          const ok = await M.undoEdit(snap);
          if (ok) { try { window.AurumTelemetry?.log('walk_edit', { action: 'undo', stop: snap.name, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {} tellHannahWalk('undo', snap.name); refreshStopList(); }
        });
        renderStopList();
        return;
      }
      if (act === 'remove-detour') { await skipDetourFromUi(); renderStopList(); return; }
      if (act === 'loop') {
        const want = b.dataset.loop === '1';
        if (!!M.trail?.loop === want) return;
        const ok = await M.setLoop(want);
        if (ok) {
          try { window.AurumTelemetry?.log('walk_loop', { loop: !!M.trail.loop, returnMin: M.trail.returnMin || 0 }); } catch (e) {}
          tellHannahWalk('loop', want ? 'back to start' : 'one way');
        }
        renderStopList();
        return;
      }
      if (act === 'reorder-toggle') { reorderMode = !reorderMode; renderStopList(); return; }
      if (act === 'best-order') { await doBestOrder('buttons'); return; }
      if (act === 'move-up' || act === 'move-down') {
        const i = Number(b.dataset.i);
        const to = act === 'move-up' ? i - 1 : i + 1;
        await doReorder(i, to, 'buttons');
        return;
      }
      if (act === 'add') { openAddStop(); return; }
      if (act === 'add-pick') {
        const id = b.dataset.id;
        const s = byId[id]; if (!s) return;
        const extra = await M.addToWalk(id);
        if (extra >= 0) {
          try { window.AurumTelemetry?.log('walk_edit', { action: 'add', stop: s.n, via: 'tap', stopsLeft: M.trail.stops.length }); } catch (e) {}
          tellHannahWalk('added', s.n);
          banner(`${s.n} added`, extra > 0 ? `Added — about ${extra} min extra` : 'Already on your walk');
        }
        renderStopList();
        return;
      }
    };
  }
  function openAddStop() {
    const box = $('slSearch');
    if (!box) return;
    const here = M.me;
    const list = S.filter((s) => !M.trail?.stops.includes(s.id))
      .map((s) => ({ s, d: M.dist(here, s) })).sort((a, b) => a.d - b.d).slice(0, 8);
    box.innerHTML = `<div class="sl-search"><input id="slQ" type="search" placeholder="Search places to add" aria-label="Search places to add"><div class="sl-res" id="slRes"></div></div>`;
    const res = $('slRes');
    const draw = (q) => {
      const low = String(q || '').toLowerCase().trim();
      const items = low ? S.filter((s) => !M.trail?.stops.includes(s.id) && s.n.toLowerCase().includes(low)).slice(0, 8).map((s) => ({ s, d: M.dist(here, s) })) : list;
      res.innerHTML = items.map(({ s, d }) => `<button type="button" data-act="add-pick" data-id="${esc(s.id)}">${esc(s.n)} <span style="color:var(--mute);font-weight:400">· ${esc(km(d))}</span></button>`).join('') || '<div class="sl-hint">No places match.</div>';
    };
    draw('');
    $('slQ')?.addEventListener('input', (e) => draw(e.target.value));
    setTimeout(() => { try { $('slQ')?.focus({ preventScroll: true }); } catch (e) {} }, 80);
  }
  function openWalkInfo() {
    const t = M.trail; if (!t) return;
    sheetMode = 'stops'; sheetItem = null;
    M.setSelected?.(null);
    sheetOpen('stops', stopListHtml(), 'half');
    renderStopList();
  }
  // Session 13: the walk summary card (mockup S13 02) — day, times, route
  // type, checks for that day, Save / Share link / Calendar and offline status.
  function walkSummaryHtml() {
    const t = M.trail; if (!t) return '';
    const it = M.itinerary ? M.itinerary() : null;
    const tot = it?.totals;
    const realStops = t.stops.filter((id) => !byId[id]?.detour).length;
    const when = t.plan?.date ? `${Sv.fmtDay(t.plan.date)}${t.plan.time ? ' · ' + t.plan.time : ''}` : Sv.getActive() ? 'Any day' : 'Today';
    // A walk built from the visitor's position is not a station start (W3);
    // the time after the day is the finish, so say so (W5).
    const start = t.startLabel || (t.origin && M.dist(t.origin, M.START) < 60 ? 'Bath Spa station' : 'Your location');
    const route = t.loop ? 'back to start' : 'one way';
    const meta = `${when}${tot ? ` · finishes about ${tot.endsAt}` : ''}`;
    const sub = `${start} · ${route} · ${realStops} stop${realStops === 1 ? '' : 's'}${tot ? ` · ${km(tot.metres)}` : ''}`;
    const checks = [];
    const day = t.plan?.date ? Sv.parseDateStr(t.plan.date) : M.londonDate();
    const sun = day ? M.sunsetHm(day) : null;
    if (sun && tot?.endsAt) { const dark = M.endsAfterDark(it, day); checks.push({ ok: !dark, text: dark ? `Finishes after dark · sunset ${sun}` : `Finishes in daylight · sunset ${sun}` }); }
    if (t.venue && t.brArrive) {
      const h = window.AurumVenues?.hoursAt?.(t.venue, t.brArrive);
      const closed = h && h.open === false;
      checks.push({ ok: !closed, text: closed ? `${t.venue.n} is ${h.text} at ${M.hm(t.brArrive)}` : `${t.brKind === 'cafe' ? 'Coffee' : t.brKind === 'dinner' ? 'Dinner' : t.brKind === 'afternoon_tea' ? 'Afternoon tea' : 'Lunch'} break at ${M.hm(t.brArrive)} · ${t.brMinutes} min` });
    }
    checks.push({ ok: true, text: `Landmark opening hours not in our data yet — check before you go` });
    const st = Sv.getActive() ? Sv.offlineStatus(Sv.getActive()) : null;
    // One start button on screen (live review 1): the turn card has Start,
    // except for a walk planned for a later day, whose card has none.
    const laterStart = !walkStarted() && isLaterPlan(t);
    const off = st?.status === 'ready' ? `Ready offline · ${st.sizeKB >= 1024 ? (st.sizeKB / 1024).toFixed(1) + ' MB' : st.sizeKB + ' KB'}` : 'Will download on Wi-Fi';
    return `<div class="sl-head"><h2>${esc(t.title)}</h2><div class="sl-meta">${esc(meta)}</div><div class="sl-meta">${esc(sub)}</div></div>
      <ul class="ws-checks">${checks.map((c) => `<li class="${c.ok ? 'ok' : 'warn'}">${c.ok ? '✓' : '!'} ${esc(c.text)}</li>`).join('')}</ul>
      <div class="row ws-btns"><button type="button" class="btn pri" data-act="ws-save"${Sv.getActive() ? ' aria-label="Saved. Tap to save changes"' : ''}>${Sv.getActive() ? '♥ Saved' : '♥ Save'}</button><button type="button" class="btn" data-act="ws-share">Share link</button><button type="button" class="btn" data-act="ws-cal">Calendar</button></div>
      <p class="note ws-off">${esc(off)}</p>
      <div class="row" style="margin-top:8px"><button type="button" class="btn" data-act="ws-stops" style="flex:1">Stops &amp; route</button>${laterStart ? '<button type="button" class="btn pri" data-act="ws-start" style="flex:1">Start now instead</button>' : ''}</div>`;
  }
  function openWalkSummary() {
    const t = M.trail; if (!t) return;
    sheetMode = 'summary'; sheetItem = null;
    M.setSelected?.(null);
    sheetOpen('summary', walkSummaryHtml(), 'half', null, true, 'sheet', 'summary');
    const body = $('sheetBody'); if (!body) return;
    body.onclick = async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (act === 'ws-save') {
        if (b.disabled) return;
        b.disabled = true; b.textContent = 'Saving…';
        const refresh = () => { if (sheetMode === 'summary' && M.trail) window.AurumSheet?.setHtml(walkSummaryHtml()); };
        const saved = await saveCurrentWalk({ onPack: refresh });
        if (saved) { banner('Saved to Saved walks', 'Find it in the menu'); refresh(); } else { b.disabled = false; b.textContent = '♥ Save'; }
        return;
      }
      if (act === 'ws-share') { const w = Sv.fromTrail(t, { id: Sv.getActive() }); await shareSavedWalk(w); return; }
      if (act === 'ws-cal') { const w = Sv.fromTrail(t, { id: Sv.getActive() }); calendarSavedWalk(w); return; }
      if (act === 'ws-stops') { openWalkInfo(); return; }
      if (act === 'ws-start') { window.AurumSheet?.close('start'); M.toggleWalk(); return; }
    };
  }
  function walkStarted() { return !!(M.walk.run || M.walk.leg > 0 || M.walk.d > 0 || M.walk.startedAt); }
  function isLaterPlan(t) { return !!(t && t.plan && t.plan.date && t.plan.date > Sv.todayStr()); }
  async function askEndWalk() {
    const t = M.trail; if (!t) return;
    // A walk not started yet is closed, not ended (live review 1). Ask only
    // when closing would lose it, i.e. it is not in Saved walks.
    if (!walkStarted()) {
      const wasSaved = !!Sv.getActive();
      if (!wasSaved) {
        const keep = await window.AurumDialog.showConfirm({ id: 'close-walk', title: 'Close this walk?', message: "It isn't saved. Save it from the walk details to find it later in Walks.", confirmText: 'Close', cancelText: 'Keep it', destructive: true });
        if (!keep) return;
      }
      endWalkAndClear('close', { silent: true, noNote: true });
      try { window.AurumCall?.closeTalk?.('endwalk'); } catch (e) {}
      banner('Walk closed', wasSaved ? 'It is still in Saved walks' : '', { id: 'walk-ended', ms: 6000, buttons: [{ label: 'Choose another walk', onClick: () => openMenu('popular') }] });
      return;
    }
    const visited = Math.min(M.walk.leg, t.stops.length);
    const ok = await window.AurumDialog.showConfirm({
      id: 'end-walk',
      title: 'End the walk?',
      message: `You've visited ${visited} of ${t.stops.length} stops. You can start it again later from Walks.`,
      confirmText: 'End walk', cancelText: 'Keep going', destructive: true
    });
    if (ok) endWalk();
  }
  // One end-walk path (session 18): every way a walk can end calls this.
  // Clears the map/state/storage first, then closes walk-related UI, tells
  // Hannah during a call, logs the end and shows the "Walk ended" banner.
  // The last stop was skipped or taken off. If anything was visited, mark it
  // skipped and show the end card (summary, rating, share), then clear;
  // otherwise just clear (review B5).
  async function finishWalkEarly(via) {
    try {
      if (M.trail && M.walk.leg > 0) {
        if (M.walk.leg < M.trail.stops.length) await M.skipCurrent();
        if (M.trail && M.walk.leg >= M.trail.stops.length) showEndCard({ force: true });
      }
    } catch (e) {}
    if (M.trail) endWalkAndClear(via);
  }
  function endWalkAndClear(reason, opts = {}) {
    const t = M.trail;
    if (!t) return false;
    const stopsTotal = t.stops.length;
    const stopsVisited = Math.min(M.walk.leg, stopsTotal);
    // The walk on the map is no longer a saved walk: later walks must not be
    // written into it (review W1). startSavedWalk sets it again after this.
    try { window.AurumSaved?.setActive?.(null); } catch (e) {}
    M.stopWalk();
    try { window.AurumPocket?.exit?.(); } catch (e) {}
    const S = window.AurumSheet;
    if (S?.isOpen) {
      const walkSheet = S.kind === 'stops' || sheetMode === 'stops' || sheetMode === 'toilet' || sheetMode === 'detour';
      if (walkSheet) { S.close('walk_end'); sheetMode = null; sheetItem = null; }
    }
    if (!opts.keepEndCard) {
      closeModal('walkEnd');
      endSummary = null; endThumbCanvas = null; endThumbShare = null;
    }
    closeModal('pocketIntro');
    try { window.AurumDialog?.cancelConfirm?.(); } catch (e) {}
    try { window.AurumDialog?.hideToast?.(); } catch (e) {}
    try { window.AurumVoice?.stopSpeaking?.(); } catch (e) {}
    try { window.speechSynthesis?.cancel?.(); } catch (e) {}
    const ph = $('pocketHint'); if (ph) { ph.classList.remove('on'); ph.hidden = true; }
    clearTimeout(pocketHintTimer);
    stopBatteryLog();
    endShownFor = null;
    if (!opts.silent && !opts.noNote && window.AurumCall?.isActive?.() && window.AurumLive?.connected) {
      try { window.AurumLive.sendClientContent('[WALK] The visitor has ended the walk. Acknowledge briefly and do not mention the next stop or the walk again unless they ask.'); } catch (e) {}
    }
    try { window.AurumTelemetry?.log('walk', { action: 'end', reason: reason || 'button', stopsVisited, stopsTotal }); } catch (e) {}
    if (!opts.silent) {
      banner('Walk ended', '', { id: 'walk-ended', ms: 10000, buttons: [{ label: 'Choose another walk', onClick: () => openMenu('popular') }] });
    }
    return true;
  }
  function endWalk() {
    endWalkAndClear('button', { noNote: true });
    try { window.AurumCall?.closeTalk?.('endwalk'); } catch (e) {}
  }

  // ---- Session 14: visitor needs (B3), kept on the phone only ----
  const NEEDS_KEY = 'aurum-needs';
  const NEED_LABELS = {
    vegan: 'Vegan', vegetarian: 'Vegetarian', coeliac: 'Coeliac', gluten_free: 'Gluten-free',
    dog: 'With a dog', dogs: 'With a dog', buggy: 'With a buggy', wheelchair: 'Wheelchair',
    step_free: 'Step-free', baby: 'Baby', halal: 'Halal'
  };
  function loadNeeds() {
    try { const a = JSON.parse(localStorage.getItem(NEEDS_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  let needs = loadNeeds();
  function saveNeeds() { try { localStorage.setItem(NEEDS_KEY, JSON.stringify(needs)); } catch (e) {} }
  function normNeed(n) {
    const s = String(n || '').toLowerCase().trim().replace(/[\s-]+/g, '_');
    if (s === 'dog' || s === 'dogs' || s === 'with_a_dog' || s === 'dog_friendly') return 'dog';
    if (s === 'coeliac' || s === 'celiac' || s === 'gluten' || s === 'gluten_free') return 'coeliac';
    if (s === 'vegan') return 'vegan';
    if (s === 'vegetarian' || s === 'veggie') return 'vegetarian';
    if (s === 'buggy' || s === 'pushchair' || s === 'pram') return 'buggy';
    if (s === 'wheelchair' || s === 'step_free' || s === 'mobility') return 'wheelchair';
    if (s === 'baby' || s === 'baby_change') return 'baby';
    if (s === 'halal') return 'halal';
    return s;
  }
  function setNeeds(list) {
    const arr = (Array.isArray(list) ? list : [list]).map(normNeed).filter(Boolean);
    needs = [...new Set(arr)];
    saveNeeds();
    // GDPR-SENSITIVE: visitor needs (diet, religion, health) in the sensitive field only
    try { window.AurumTelemetry?.log('needs', { count: needs.length }, { needs: needs.slice() }); } catch (e) {}
    return needs.slice();
  }
  function clearNeeds() {
    needs = []; saveNeeds();
    try { window.AurumTelemetry?.log('needs', { count: 0 }, { needs: [] }); } catch (e) {}
    return [];
  }
  function getNeeds() { return needs.slice(); }
  function needsFilters() {
    const f = {};
    if (needs.includes('vegan')) f.vegan = true;
    if (needs.includes('vegetarian')) f.vegetarian = true;
    if (needs.includes('coeliac') || needs.includes('gluten_free')) f.gluten_free = true;
    if (needs.includes('dog')) f.dogs = true;
    if (needs.includes('wheelchair') || needs.includes('buggy')) f.step_free = true;
    return f;
  }
  function toiletNeedsFilters() {
    const f = {};
    if (needs.includes('wheelchair')) f.accessible = true;
    if (needs.includes('baby')) f.baby_change = true;
    return f;
  }
  function needLabel(n) { return NEED_LABELS[n] || n; }

  // ---- Session 14: Nearby sheet (Part D) ----
  const NEARBY_TILES = [
    { id: 'toilets', label: 'Toilets', ic: 'WC' },
    { id: 'coffee', label: 'Coffee', ic: '\u2615' },
    { id: 'food', label: 'Food', ic: '🍽' },
    { id: 'cash', label: 'Cash machine', ic: '\u00A3' },
    { id: 'pharmacy', label: 'Pharmacy', ic: '+' },
    { id: 'water', label: 'Water refill', ic: '💧' },
    { id: 'shelter', label: 'Out of the rain', ic: '\u2602' },
    { id: 'getting_back', label: 'Getting back', ic: '🚉' },
    { id: 'help', label: 'Help', ic: '!' }
  ];
  const FOOD_CHIPS = [
    ['open_now', 'Open now'], ['vegan', 'Vegan'], ['vegetarian', 'Vegetarian'], ['gluten_free', 'Gluten-free'],
    ['dogs', 'Dogs welcome'], ['kids', 'Kids'], ['step_free', 'Step-free'], ['outdoor', 'Outdoor seating'],
    ['quick', 'Quick bite'], ['band', '\u00A3']
  ];
  const MEAL_CHIPS = [['coffee', 'Coffee'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['afternoon_tea', 'Afternoon tea']];
  let nearbyState = { tile: null, filters: {}, meal: 'coffee' };

  function nearbyNeedsHtml() {
    if (!needs.length) return '';
    return `<div class="nb-needs"><span class="nb-lbl">For you</span>${needs.map((n) => `<button type="button" class="nb-chip on" data-need="${esc(n)}" aria-label="Remove ${esc(needLabel(n))}">${esc(needLabel(n))} \u00D7</button>`).join('')}</div>`;
  }
  function nearbyTilesHtml() {
    return `<div class="nb-grid">${NEARBY_TILES.map((t) => `<button type="button" class="nb-tile${nearbyState.tile === t.id ? ' on' : ''}" data-tile="${t.id}"><span class="nb-ic">${t.ic}</span><span>${esc(t.label)}</span></button>`).join('')}</div>`;
  }
  function nearbyResultRow(r, kind) {
    const mins = r.walkMin != null ? (M.distLabel ? M.distLabel(r, { short: true }) : `${r.walkMin} min`) : '';
    const hours = r.openNow === true && r.closesAt ? `Open till ${r.closesAt}` : r.openNow === false ? 'Closed' : (r.hoursText && r.hoursText !== 'hours not known' ? r.hoursText : 'Hours not known');
    const SUBKIND_LABEL = { taxi: 'Taxi rank', bus_station: 'Bus station', station: 'Station', police: 'Police station', hospital: 'Hospital (A&E)', cash: 'Cash machine', pharmacy: 'Pharmacy', water: 'Water refill' };
    const tags = (r.tags || []).filter((t) => !['public', 'customers', 'free', '20p', 'unknown'].includes(t)).map((t) => SUBKIND_LABEL[t] || t).slice(0, 4).join(' · ');
    const sub = r.sublabel ? `<div class="nb-tags">${esc(r.sublabel)}</div>` : '';
    const miss = (r.missing || []).length ? `<div class="nb-miss">${esc(r.missing.join(' · '))}</div>` : '';
    const note = r.note ? `<div class="nb-note">${esc(r.note)}</div>` : '';
    const actions = kind === 'help' ? '' : `<div class="nb-acts"><button type="button" class="btn pri" data-act="go" data-id="${esc(r.id)}" data-kind="${esc(kind)}">Go now</button><button type="button" class="btn${M.trail ? '' : ' is-off'}" data-act="add" data-id="${esc(r.id)}" data-kind="${esc(kind)}"${M.trail ? '' : ' aria-disabled="true"'}>Add to walk</button></div>`;
    return `<div class="nb-row" data-id="${esc(r.id)}" data-kind="${esc(kind)}" data-row="1"><div class="nb-row-t"><b>${esc(r.name)}</b><span>${esc(mins)}${r.cuisine ? ' · ' + esc(r.cuisine) : ''}</span></div><div class="nb-hours">${esc(hours)}</div>${sub}${tags ? `<div class="nb-tags">${esc(tags)}</div>` : ''}${miss}${note}${actions}</div>`;
  }
  async function renderNearby() {
    const body = $('sheetBody');
    if (!body) return;
    const A = window.AurumAmenities;
    if (!A?.ready?.()) { body.innerHTML = '<div class="sl-hint">Loading nearby places?</div>'; return; }
    let h = nearbyNeedsHtml() + nearbyTilesHtml();
    const tile = nearbyState.tile;
    if (!tile) {
      h += '<div class="sl-hint">Pick what you need nearby.</div>';
    } else if (tile === 'help') {
      h += `<div class="nb-help"><p class="nb-help-t">Emergency: call 999 first.</p><a class="btn pri" href="tel:999">Call 999</a><p class="nb-help-t">Urgent but not an emergency: NHS 111.</p><a class="btn" href="tel:111">Call 111</a></div>`;
      const rows = await A.find('help', {}, M.me, M.nowDate ? M.nowDate() : new Date());
      h += rows.slice(0, 5).map((r) => nearbyResultRow(r, 'help')).join('');
    } else if (tile === 'toilets') {
      const f = { ...toiletNeedsFilters() };
      const rows = await A.find('toilets', f, M.me, M.nowDate ? M.nowDate() : new Date());
      if (!rows.length) h += '<div class="sl-hint">Nothing I know of is open near here right now.</div>';
      else {
        h += `<button type="button" class="btn pri nb-go" data-act="go" data-id="${esc(rows[0].id)}" data-kind="toilets">Go to nearest · ${esc(rows[0].name)}</button>`;
        h += rows.slice(0, 6).map((r) => nearbyResultRow(r, 'toilets')).join('');
      }
    } else if (tile === 'food' || tile === 'coffee') {
      const meal = nearbyState.meal || (tile === 'coffee' ? 'coffee' : 'lunch');
      h += `<div class="nb-chips">${MEAL_CHIPS.map(([id, n]) => `<button type="button" class="nb-chip${meal === id ? ' on' : ''}" data-meal="${id}">${n}</button>`).join('')}</div>`;
      h += `<div class="nb-chips">${FOOD_CHIPS.map(([id, n]) => `<button type="button" class="nb-chip${nearbyState.filters[id] ? ' on' : ''}" data-filter="${id}">${n}</button>`).join('')}</div>`;
      const f = { ...nearbyState.filters, ...needsFilters() };
      if (f.band) f.band = '\u00A3';
      const res = await A.findFood(meal, f, M.me, M.nowDate ? M.nowDate() : new Date());
      if (res.exact) {
        h += res.results.slice(0, 8).map((r) => nearbyResultRow(r, 'food')).join('');
      } else {
        h += '<div class="sl-hint">No exact match nearby.</div>';
        h += res.near.map((r) => nearbyResultRow(r, 'food')).join('');
      }
    } else {
      const rows = await A.find(tile, {}, M.me, M.nowDate ? M.nowDate() : new Date());
      if (!rows.length) h += '<div class="sl-hint">Nothing found nearby.</div>';
      else h += rows.slice(0, 5).map((r) => nearbyResultRow(r, tile)).join('');
    }
    body.innerHTML = h;
    body.onclick = async (e) => {
      const b = e.target.closest('[data-tile],[data-need],[data-meal],[data-filter],[data-act]');
      if (!b) return;
      if (b.dataset.tile) { nearbyState.tile = b.dataset.tile; if (b.dataset.tile === 'food' && nearbyState.meal === 'coffee') nearbyState.meal = 'lunch'; try { window.AurumTelemetry?.log('nearby', { kind: b.dataset.tile, filters: nearbyState.filters, via: 'sheet', results: null, chosenRank: null, walkMin: null, mode: null, addedMin: 0, noneOpen: false }); } catch (e) {} renderNearby(); return; }
      if (b.dataset.need) { setNeeds(needs.filter((n) => n !== b.dataset.need)); renderNearby(); return; }
      if (b.dataset.meal) { nearbyState.meal = b.dataset.meal; renderNearby(); return; }
      if (b.dataset.filter) { const k = b.dataset.filter; nearbyState.filters[k] = !nearbyState.filters[k]; renderNearby(); return; }
      if (b.dataset.act === 'go') { await nearbyGo(b.dataset.kind, b.dataset.id); return; }
      if (b.dataset.act === 'add') { await nearbyAdd(b.dataset.kind, b.dataset.id); return; }
      if (b.dataset.row) {
        const kind = b.dataset.kind, id = b.dataset.id;
        const A = window.AurumAmenities;
        const rows = await A.find(kind, kind === 'toilets' ? toiletNeedsFilters() : {}, M.me, M.nowDate ? M.nowDate() : new Date());
        const r = rows.find((x) => x.id === id);
        if (!r) return;
        if (kind === 'toilets') { openToiletCard(r, 'list'); return; }
        if (kind === 'food' || kind === 'coffee') { const v = window.AurumVenues?.byId?.(r.venueId || r.id); if (v) openVenue(v, false, 'list'); return; }
        openToiletCard(r, 'list');
      }
    };
  }
  async function nearbyGo(kind, id) {
    const A = window.AurumAmenities;
    const rows = await A.find(kind, kind === 'toilets' ? toiletNeedsFilters() : {}, M.me, M.nowDate ? M.nowDate() : new Date());
    const r = rows.find((x) => x.id === id) || rows[0];
    if (!r) return;
    window.AurumSheet?.close('go');
    if (kind === 'getting_back') {
      const t = M.trail;
      const stopsLeft = t && M.walk.leg < t.stops.length;
      if (stopsLeft) {
        const ok = await window.AurumDialog.showConfirm({ id: 'end-walk-station', title: 'End the walk here?', message: 'Hannah will take you to ' + r.name + '.', confirmText: 'End walk', cancelText: 'Keep going', destructive: true });
        if (!ok) return;
      }
      endWalkAndClear('button', { silent: true });
      const res = await M.startDetour('getting_back', r);
      if (res.ok) banner(`Heading to ${r.name}`, `About ${r.walkMin} min walk`);
      return;
    }
    const res = await M.startDetour(kind, r);
    if (res.ok) {
      cacheDetourClip({ name: r.name, kind });
      try { window.AurumTelemetry?.log('nearby', { kind, filters: nearbyState.filters, via: 'sheet', results: rows.length, chosenRank: rows.indexOf(r), walkMin: r.walkMin, mode: 'detour', addedMin: res.addedMin || 0, noneOpen: false }); } catch (e) {}
      banner(`Heading to ${r.name}`, `About ${r.walkMin} min walk`);
    }
  }
  async function nearbyAdd(kind, id) {
    if (!M.trail) { noWalkToAdd(); return; }
    const A = window.AurumAmenities;
    const rows = await A.find(kind, {}, M.me, M.nowDate ? M.nowDate() : new Date());
    const r = rows.find((x) => x.id === id);
    if (!r) return;
    window.AurumSheet?.close('add');
    if (kind === 'food' || kind === 'coffee') {
      const v = window.AurumVenues?.byId?.(r.venueId || r.id);
      if (v) { await addVenueBreak(v); return; }
    }
    const res = await M.startDetour(kind, r);
    if (res.ok) banner(`${r.name} added`, 'Temporary stop on your walk');
  }
  function openNearby(tile) {
    nearbyState = { tile: tile || null, filters: {}, meal: tile === 'food' ? 'lunch' : 'coffee' };
    sheetMode = 'nearby'; sheetItem = null;
    M.setSelected?.(null);
    sheetOpen('nearby', '<div class="sl-hint">Loading nearby places?</div>', 'half');
    renderNearby();
  }

  // ---- Session 14: detour arrival card + skip ----
  function detourArrive(det) {
    const label = det.kind === 'toilet' ? 'Toilet stop' : det.kind === 'cash' ? 'Cash machine' : det.kind === 'water' ? 'Water refill' : det.kind === 'pharmacy' ? 'Pharmacy' : det.kind === 'food' ? 'Food stop' : det.kind === 'coffee' ? 'Coffee stop' : det.kind === 'shelter' ? 'Out of the rain' : 'Stop';
    try { window.AurumTelemetry?.log('detour', { action: 'arrive', kind: det.kind, pauseSec: 0 }); } catch (e) {}
    // Hannah clip: outside a call, speak the arrival line; in a call, send it.
    const line = `Here we are. Your walk's paused, so take your time. Tap Continue when you're ready.`;
    const clipKey = 'aurum-detour-clip-' + det.name;
    try { localStorage.setItem(clipKey, line); } catch (e) {}
    if (window.AurumCall?.isActive?.() && window.AurumLive?.connected) {
      try { window.AurumLive.sendClientContent(`[NAV] Say now, briefly: ${line}`); } catch (e) {}
    } else {
      try { window.AurumNav?.say?.(line, 'detour-arrive'); } catch (e) {}
    }
    banner(`${label} · Walk paused`, 'Tap Continue walk when you are ready', { ms: 8000 });
    status();
  }
  function cacheDetourClip(det) {
    if (!det) return;
    const line = `Here we are. Your walk's paused, so take your time. Tap Continue when you're ready.`;
    try { localStorage.setItem('aurum-detour-clip-' + det.name, line); } catch (e) {}
  }
  async function skipDetourFromUi() {
    const ok = await M.skipDetour();
    if (ok) {
      banner('Toilet stop skipped', 'Heading to the next stop');
      tellHannahWalk('skipped', 'the detour stop');
    }
  }
  function openToiletCard(r, via) {
    if (!r) return;
    const status = r.status === 'to_check' ? 'Not checked yet' : '';
    const hours = r.openNow === true && r.closesAt ? `Open till ${r.closesAt}` : r.openNow === false ? 'Closed' : 'Hours not known';
    const dist = M.distLabel ? M.distLabel(r) : `${r.walkMin} min walk`;
    const html = `<div class="pc-hero">${art('venue')}</div><div class="pc-kick">Nearby</div><h2 class="pc-name">${esc(r.name)}</h2><div class="pc-sub">${esc(dist)} · ${esc(hours)}</div><div class="pc-actions"><button type="button" class="btn pri" data-act="toilet-go">Go now</button></div>${r.note ? `<div class="pc-more">${esc(r.note)}</div>` : ''}${status ? `<div class="pc-more">${esc(status)}</div>` : ''}`;
    sheetMode = 'toilet'; sheetItem = r;
    sheetOpen('place', html, 'half', null, false, via, 'amenity');
    const body = $('sheetBody');
    if (body) body.onclick = async (e) => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'toilet-go') { window.AurumSheet?.close('go'); const res = await M.startDetour('toilet', r); if (res.ok) banner(`Heading to ${r.name}`, `About ${r.walkMin} min walk`); } };
  }
  function openDetourCard(det, via) {
    if (!det) return;
    const html = `<div class="pc-hero">${art('venue')}</div><div class="pc-kick">${det.kind === 'toilet' ? 'Toilet stop' : 'Stop'}</div><h2 class="pc-name">${esc(det.name)}</h2><div class="pc-sub">${det.dwellMin || 0} min · Temporary stop on your walk</div><div class="pc-actions"><button type="button" class="btn pri" data-act="det-skip">Skip this stop</button></div>`;
    sheetMode = 'detour'; sheetItem = det;
    sheetOpen('place', html, 'half', null, false, via, 'amenity');
    const body = $('sheetBody');
    if (body) body.onclick = (e) => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'det-skip') { window.AurumSheet?.close('skip'); skipDetourFromUi(); } };
  }


  function hm12(d) {
    const x = M.londonDate ? M.londonDate(d) : d;
    const h = x.getHours(), m = String(x.getMinutes()).padStart(2, '0');
    return `${h % 12 || 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
  }

  function status() {
    updateWalkPill();
    const t = M.trail;
    const st = $('status');
    if (!t) { if (st) { st.hidden = true; st.innerHTML = ''; st.onclick = null; } return; }
    const fin = M.walk.leg >= t.stops.length;
    const started = M.walk.run || M.walk.leg > 0 || M.walk.d > 0 || !!M.walk.startedAt;
    st.hidden = false;
    const prog = `<div class="prog">${t.stops.map((id, i) => byId[id]?.detour ? '' : `<i class="${i < M.walk.leg ? 'on' : ''}${M.skipped?.has(i) ? ' skipped' : ''}"></i>`).join('')}</div>`;
    // Session 13: a circular walk's last step is the return leg to the start.
    const onReturn = fin && t.loop && t.returnLeg;
    if (fin && !onReturn) {
      st.innerHTML = `<div class="nav-row"><span class="nav-arrow" aria-hidden="true">${turnIcon('arrive')}</span><div class="nav-main"><div class="turn-main">Walk complete</div><div class="turn-sub">Well walked!</div></div></div>${prog}`;
      return;
    }
    // Live review 1: a walk planned for a later day and not started is a
    // preview, not navigation. No directions, no Start (the summary sheet has
    // the one start button), no End walk: just its day and a Close button.
    if (!started && isLaterPlan(t)) {
      const startLbl = t.plan.start?.label || t.startLabel || '';
      const when = `${esc(Sv.fmtDay(t.plan.date))}${t.plan.time ? ' at ' + esc(t.plan.time) : ''}`;
      st.innerHTML = `<div class="nav-row"><span class="nav-arrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg></span><div class="nav-main"><div class="turn-main">${esc(t.title || 'Your walk')}</div><div class="turn-sub">Planned for ${when}${startLbl ? ' · from ' + esc(startLbl) : ''}</div></div><span class="turn-chev" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></div><div class="turn-btns"><button class="turn-btn" id="turnDetails">Walk details</button><button class="turn-btn end" id="turnEnd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>Close</button></div>`;
      $('turnDetails')?.addEventListener('click', (e) => { e.stopPropagation(); openWalkSummary(); });
      $('turnEnd')?.addEventListener('click', (e) => { e.stopPropagation(); askEndWalk(); });
      st.onclick = (e) => { if (e.target.closest('button')) return; openWalkSummary(); };
      return;
    }
    const nx = onReturn ? { n: t.startLabel || 'the start', steep: false, id: '__start__' } : byId[t.stops[M.walk.leg]];
    const L = onReturn ? t.returnLeg : t.legs[M.walk.leg];
    const left = Math.max(0, L.len - M.walk.d);
    const det = M.detour || null;
    const detPaused = !!M.detourPaused;
    const isDetourStop = !!(nx && nx.detour);
    const nt = window.AurumNav?.nextTurn?.() || null;
    const eta = Math.max(1, Math.round(walkMin(left) * (nx.steep ? 1.25 : 1)));
    const arriveAt = hm12(new Date((M.nowDate ? M.nowDate() : new Date()).getTime() + eta * 60000));
    const legPct = L.len > 0 ? Math.min(100, Math.round((M.walk.d / L.len) * 100)) : 0;
    // "I'm at …" only once the walk has started (live review 1).
    const locOff = started && !M.demo && (M.gpsPerm === 'denied' || M.gpsPerm === 'unavailable');
    const locLine = locOff
      ? `<div class="turn-sub">Location is off — allow it for automatic stops</div><button class="btn pri" id="manualArrive" style="margin-top:6px">I'm at ${esc(nx.n)}</button>`
      : '';
    const previewLine = t.preview
      ? `<div class="turn-sub">You're not in Bath yet — this preview starts at Bath Spa station. It will start from where you are when you arrive.</div>`
      : '';
    const approxLine = t.approx
      ? `<div class="turn-sub">Approximate route — street routing unavailable right now</div>`
      : '';
    const paused = !M.walk.run;
    const atStop = started && paused && M.walk.leg > 0 && !M.walk.d;
    const icon = atStop ? 'arrive' : (nt?.icon || 'straight');
    const main = atStop ? `At ${nx.n}` : (nt?.text || `Head towards ${nx.n}`);
    const dist = !atStop && nt?.distM != null ? fmtTurnDist(nt.distM) : '';
    const stopLine = onReturn ? `Back to ${esc(nx.n)}` : `${esc(nx.n)} · stop ${M.walk.leg + 1} of ${t.stops.length}`;
    const sub = atStop
      ? `stop ${M.walk.leg} of ${t.stops.length}${arriveAt ? ` · arrive ${arriveAt}` : ''}`
      : started
        ? `${stopLine}${arriveAt ? ` · arrive ${arriveAt}` : ''}${paused ? ' · Paused' : ''}`
        : `${stopLine}<br>${M.distLabel ? M.distLabel(nx, { walkMin: eta }) : `About ${eta} min walk`}`;
    const playBtn = detPaused
      ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>Continue walk'
      : !started
        ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>Start'
        : paused
          ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>Resume'
          : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>Pause';
    // The plan line belongs to the preview; once walking it is clutter.
    const planLine = !started && t.plan && t.plan.date ? `<div class="turn-sub">${t.plan.date === window.AurumSaved?.todayStr?.() ? 'Planned for today' : 'Planned for ' + esc(window.AurumSaved?.fmtDay?.(t.plan.date) || t.plan.date)}${t.plan.time ? ' at ' + esc(t.plan.time) : ''}${t.plan.start?.label ? ' · from ' + esc(t.plan.start.label) : ''}</div>` : '';
    const skipDetBtn = (isDetourStop || detPaused) ? `<button class="turn-btn det-skip" id="turnSkipDet">Skip ${det && det.kind === 'toilet' ? 'toilet stop' : 'stop'}</button>` : '';
    const playCls = (!started || paused || detPaused) ? 'turn-btn go' : 'turn-btn';
    st.innerHTML = `<div class="nav-row"><span class="nav-arrow" aria-hidden="true">${turnIcon(icon)}</span><div class="nav-main">${dist ? `<div class="turn-dist">${esc(dist)}</div>` : ''}<div class="turn-main">${esc(main)}</div><div class="turn-sub">${sub}</div></div><span class="turn-chev" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></div><div class="turn-btns"><button class="${playCls}" id="turnPause">${playBtn}</button><button class="turn-btn end" id="turnEnd"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>${started ? 'End walk' : 'Close'}</button></div>${skipDetBtn}<div class="nav-bar"><i style="width:${legPct}%"></i></div>${locLine}${previewLine}${approxLine}${planLine}${prog}`;
    $('manualArrive')?.addEventListener('click', () => { M.manualArrive(); });
    $('turnPause')?.addEventListener('click', (e) => { e.stopPropagation(); if (detPaused) { M.resumeDetour('tap'); } else M.toggleWalk(); });
    $('turnEnd')?.addEventListener('click', (e) => { e.stopPropagation(); askEndWalk(); });
    $('turnSkipDet')?.addEventListener('click', (e) => { e.stopPropagation(); skipDetourFromUi(); });
    st.onclick = (e) => { if (e.target.closest('button')) return; openWalkSummary(); };
  }

  // (Stop list lives in the walk-details modal — see pillInfo below.)

  let lastArrivalAt = 0;
  function arrive(i, via) {
    lastArrivalAt = Date.now();
    const s = byId[M.trail.stops[i]];
    try { window.AurumTelemetry?.log('milestone', { name: 'arrival', stop: s.n, via: via || 'gps' }); } catch (e) {}
    // Dog warning before a stop, from data (B3): unknown means "check at the door".
    if (needs.includes('dog') && s && !s.detour) {
      const d = s.dogs || '';
      if (d === 'no') banner(`Dogs aren't allowed inside ${s.n}`, 'Last time I checked', { ms: 6000 });
      else if (d === 'grounds_only') banner(`Dogs are only allowed in the grounds at ${s.n}`, 'Last time I checked', { ms: 6000 });
      else if (!d) banner(`I'm not sure about dogs at ${s.n}`, 'Check at the door', { ms: 6000 });
    }
    M.pendingBreak = !!(M.trail.venue && i === M.trail.brAfter);
    renderTrail();
    // Last stop: the end-of-walk card is shown once the story card closes
    // (or straight away when there is no ringing call to answer).
    if (M.walk.leg >= M.trail.stops.length && !window.AurumCall?.isActive?.() && store.ring === false) {
      setTimeout(showEndCard, 900);
    }
    if (window.AurumCall?.isActive?.()) { window.AurumCall.arrivalInCall(s); return; }
    if (store.ring !== false) { setTimeout(() => window.AurumCall.incomingCall(s), 500); return; }
    try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch (e) {}
    banner(`You've arrived at ${s.n}`, 'Tap to hear its story');
    setTimeout(() => openStop(s, true), 900);
  }


  // ---- Walk builder (AI via /api/chat, offline keyword fallback) ----
  const KW = [[/roman|ancient|medieval|abbey|church|history|historic/, 'history'], [/georgian|crescent|regency/, 'georgian'], [/architect|building/, 'architecture'], [/austen|jane|book|novel|literat/, 'austen'], [/park|garden|green|outdoor|picnic/, 'outdoor'], [/kid|child|family/, 'family'], [/science|star|space|astronom|planet/, 'science'], [/shop|indie|independent|market|vintage|maker/, 'shops'], [/spa|relax|chill|swim|slow/, 'relax'], [/theatre|museum|gallery|art|culture/, 'culture'], [/rain|indoor|wet/, 'indoor']];
  function parseBudget(q) {
    q = q.toLowerCase(); let mins = 90;
    const h = q.match(/(\d+(?:\.\d+)?)\s*(?:h\b|hr|hour)/), m = q.match(/(\d+)\s*min/);
    if (h) mins = parseFloat(h[1]) * 60; else if (m) mins = +m[1];
    else if (/half.?day/.test(q)) mins = 210; else if (/two hours/.test(q)) mins = 120;
    else if (/three hours/.test(q)) mins = 180; else if (/an hour|one hour/.test(q)) mins = 60;
    else if (/whole day|all day|full day/.test(q)) mins = 240;
    return Math.min(240, Math.max(30, Math.round(mins)));
  }
  function local(q) {
    q = q.toLowerCase(); const mins = parseBudget(q);
    const sf = /pushchair|buggy|pram|wheelchair|step.?free|accessib|mobility|walking stick|gentle|easy/.test(q);
    const tags = KW.filter(([r]) => r.test(q)).map(([, t]) => t);
    // Break parsing: "cheap lunch", "nice dinner", "afternoon tea", "coffee stop", "end with wine" -> {kind, band}
    const brBand = /cheap|budget|inexpensive/.test(q) ? '£' : /fancy|posh|expensive|special occasion|fine dining/.test(q) ? '£££' : '££';
    const brKind = /afternoon tea/.test(q) ? 'afternoon_tea'
      : /coffee|cake|tea\b|caf/.test(q) ? 'cafe'
      : /dinner|evening meal|supper|wine|pub|beer|cocktail|cider/.test(q) ? 'dinner'
      : /lunch|eat|food|brunch|hungry|sandwich|bite|meal/.test(q) ? 'lunch' : null;
    const br = brKind ? ({ cafe: 'coffee', lunch: 'food', dinner: 'wine' }[brKind]) : null;
    const allowEdge = /long|active|hike|hill|edge|far|out of town|whole day|half.?day/.test(q);
    const pool = S.filter((s) => !(sf && s.sf === false) && !(sf && s.steep) && (allowEdge || s.zone !== 'edge'))
      .map((s) => ({ s, sc: s.t.filter((t) => tags.includes(t)).length }));
    pool.sort((a, b) => b.sc - a.sc || a.s.p - b.s.p);
    const n = Math.max(3, Math.min(8, Math.round((mins - (br ? 30 : 0)) / 17)));
    const T = { history: 'History', georgian: 'Georgian', architecture: 'Architecture', austen: 'Austen', outdoor: 'Parks', family: 'Family', science: 'Science', shops: 'Shopping', relax: 'Relaxed', culture: 'Culture', indoor: 'Rainy day' };
    const title = tags.includes('science') && tags.includes('outdoor') ? 'Science & parks walk'
      : tags.includes('indoor') ? 'Rainy day walk'
      : tags.length ? `${T[tags[0]]} walk` : 'Bath highlights';
    return { title, intro: '', stops: pool.slice(0, n).map((x) => x.s.id), br, brKind, brBand, gentle: sf, allowEdge, budgetMin: mins, hungry: /hungry|eat|food|bite|meal/.test(q) };
  }

  function isOffline() {
    return !navigator.onLine || net.lastPingFailed === true;
  }

  async function build(q, fromMenu) {
    q = q.trim();
    const qEl = fromMenu ? $('qMenu') : $('q');
    const btnEl = fromMenu ? $('buildMenu') : $('build');
    const msgEl = fromMenu ? $('bmsgMenu') : $('bmsg');
    if (!q) { qEl?.focus(); return; }
    if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Planning your walk…'; }
    if (msgEl) msgEl.textContent = '';
    let r = null;
    let fallbackKind = null; // 'offline' | 'unreachable'
    const offlineNow = isOffline();
    if (offlineNow) {
      fallbackKind = 'offline';
    } else {
      let slowTimer = null;
      try {
        const ctrl = new AbortController();
        // Server can legitimately take ~24s (Lite 12s + Flash 12s fallback).
        const timer = setTimeout(() => ctrl.abort(), 25000);
        slowTimer = setTimeout(() => { if (btnEl) btnEl.textContent = 'Still planning…'; }, 8000);
        const res = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'build', message: q, lang: store.lang || 'en', context: context() }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (res.ok) {
          const j = await res.json();
          if (j.set_walk && Array.isArray(j.set_walk.stops) && j.set_walk.stops.some((i) => byId[i])) {
            r = { title: j.set_walk.title || 'Your walk', intro: j.text || '', stops: j.set_walk.stops.map(normId), br: j.set_walk.br === 'none' ? null : j.set_walk.br, brKind: j.set_walk.br_kind || null, brBand: j.set_walk.br_band || '££', venueId: j.set_walk.venue || null, budgetMin: j.set_walk.budget_minutes || undefined };
          }
        }
      } catch (e) { fallbackKind = 'unreachable'; }
      finally { clearTimeout(slowTimer); }
    }
    if (!r) { r = local(q); if (!fallbackKind) fallbackKind = 'unreachable'; }
    r.fixed = 0;
    r.gentle = r.gentle || /pushchair|buggy|pram|wheelchair|step.?free|accessib|mobility|walking stick|gentle/.test(q.toLowerCase());
    r.withChildren = r.withChildren || /child|kid|family|toddler|baby/.test(q.toLowerCase());
    r.hungry = r.hungry || /hungry|eat|food|bite|meal/.test(q.toLowerCase());
    r.budgetMin = r.budgetMin || parseBudget(q);
    r.source = 'chat';
    await M.applyTrail(r, false, { replace: true });
    window.AurumUIEnsureGpsExplained?.();
    if (fallbackKind === 'offline') r.intro = "I've planned this one offline. I can refine it when you have signal. " + (r.intro || '');
    else if (fallbackKind === 'unreachable') r.intro = "I couldn't reach my planner, so here's a simpler walk. " + (r.intro || '');
    if (msgEl) msgEl.textContent = r.intro || 'Your walk is ready. Press Start when you are.';
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = 'Create my walk'; }
    if (fromMenu) closeModal('menu');
  }
  const preHtml = PRE.map((p) => {
    const first = byId[p.stops[0]];
    const artHtml = first && first.img
      ? `<img src="${esc(first.img)}" alt="${esc(first.n)}" loading="lazy" data-fallback="${esc(p.a)}">`
      : art(p.a);
    const meta = p.mins ? `${fmt(p.mins)} · ${km(p.km)} · ${p.stops.length} stops` : `${esc(p.d)} · ${p.stops.length} stops`;
    return `<button class="walk" data-t="${esc(p.title)}"><span class="art">${artHtml}</span><span class="tx"><b>${esc(p.title)}</b><span>${meta}</span></span></button>`;
  }).join('');
  if ($('preMenu')) $('preMenu').innerHTML = preHtml;
  // Photo failed to load on a walk card -> swap in the themed illustration
  document.querySelectorAll('.walk .art img[data-fallback]').forEach((img) => {
    img.addEventListener('error', () => { img.outerHTML = art(img.dataset.fallback); });
  });
  async function pickPreset(title) {
    const p = PRE.find((x) => x.title === title);
    if (p) {
      const pp = pendingPlan && Date.now() - pendingPlan.at < 15 * 60000 ? pendingPlan : null;
      pendingPlan = null;
      await M.applyTrail({ ...p, fixed: 1, preset: 1, source: 'preset', ...(pp ? planAsTrail(pp) : {}) }, false, { replace: true });
      if (pp && M.trail) { closeModal('menu'); openWalkSummary(); return; }
      if (window.AurumCall?.isActive?.() && window.AurumLive?.connected) {
        const stops = (M.trail?.stops || p.stops).map((id) => byId[id]?.n || id);
        try { window.AurumLive.sendClientContent(window.AurumCall.presetNote?.(p.title, stops) || `[WALK] The visitor has started the ready-made walk "${p.title}": ${stops.join(', ')}. Talk about this walk. Do not replace it with show_walk unless the visitor asks to change it.`); } catch (e) {}
      }
    }
    closeModal('menu');
    window.AurumUIEnsureGpsExplained?.();
  }
  $('preMenu')?.addEventListener('click', (e) => { const b = e.target.closest('.walk'); if (!b) return; pickPreset(b.dataset.t); });

  // ---- Hamburger menu + walk pill + walk details ----
  // Live review 3: the menu is a short list (home); Popular walks and Create
  // your own are pages inside it, the other options open their own screens.
  const MENU_HEADS = { home: 'menuH', popular: 'menuPopH' };
  function refreshMenuHome() {
    const t = M.trail, row = $('menuWalk');
    if (row) {
      row.hidden = !t;
      if (t) {
        const started = walkStarted();
        const fin = M.walk.leg >= t.stops.length;
        $('menuWalkT').textContent = t.title || 'Your walk';
        $('menuWalkS').textContent = fin ? 'Finished' : started ? `In progress · stop ${Math.min(M.walk.leg + 1, t.stops.length)} of ${t.stops.length}`
          : isLaterPlan(t) ? `Planned for ${Sv.fmtDay(t.plan.date)}${t.plan.time ? ' at ' + t.plan.time : ''}` : `Ready to start · ${t.stops.length} stop${t.stops.length === 1 ? '' : 's'}`;
      }
    }
    const n = (Sv?.all?.() || []).length;
    const sn = $('menuSavedN'); if (sn) sn.textContent = n ? `${n} saved walk${n === 1 ? '' : 's'}` : 'None yet: tap ♡ on a walk to keep it';
  }
  function menuView(v) {
    const m = $('menu'); if (!m) return;
    if (!MENU_HEADS[v]) v = 'home';
    m.querySelectorAll('.mv').forEach((s) => { s.hidden = s.dataset.v !== v; });
    m.dataset.view = v;
    m.setAttribute('aria-labelledby', MENU_HEADS[v]);
    if (v === 'home') refreshMenuHome();
    if (v === 'popular') syncPresetHearts();
    const box = m.querySelector('.box'); if (box) box.scrollTop = 0;
    if (m.classList.contains('on')) setTimeout(() => { try { $(MENU_HEADS[v])?.focus({ preventScroll: true }); } catch (e) {} }, 80);
  }
  function openMenu(v = 'home') {
    menuView(v);
    openModal('menu');
    setTimeout(() => { try { $(MENU_HEADS[$('menu').dataset.view])?.focus({ preventScroll: true }); } catch (e) {} }, 80);
  }
  $('menuBtn')?.addEventListener('click', () => openMenu());
  // Saved walks and Settings opened from the menu get a round ‹ back button;
  // opened from anywhere else they keep only Done.
  function markFromMenu(id) {
    const el = $(id); if (!el) return;
    el.querySelectorAll('[data-menu-back]').forEach((b) => { b.hidden = false; });
  }
  function openFromMenu(id) { openModal(id); markFromMenu(id); }
  ['settings', 'savedWalks'].forEach((id) => {
    $(id)?.addEventListener('click', (e) => { if (e.target.closest('[data-menu-back]')) { closeModal(id); openMenu(); } });
  });
  $('menuPopular')?.addEventListener('click', () => menuView('popular'));
  $('menuWalk')?.addEventListener('click', () => { closeModal('menu'); if (M.trail) openWalkSummary(); });
  $('menuChat')?.addEventListener('click', () => { closeModal('menu'); openChat(); });
  $('menuNearby')?.addEventListener('click', () => { closeModal('menu'); openNearby(); });
  $('menuX')?.addEventListener('click', () => closeModal('menu'));
  $('menu')?.addEventListener('click', (e) => {
    if (e.target.id === 'menu') { closeModal('menu'); return; }
    if (e.target.closest('[data-back]')) { menuView('home'); return; }
    if (e.target.closest('[data-done]')) { closeModal('menu'); return; }
    const go = e.target.closest('[data-go]'); if (go) { if (go.dataset.go === 'plan') { closeModal('menu'); openPlanSheet(); } else menuView(go.dataset.go); }
  });
  $('pillPocket')?.addEventListener('click', () => window.AurumPocket?.start());


  // ---- End-of-walk card (session 06 item 1) ----
  let endShownFor = null;
  let endRating = 0;
  let endSummary = null;
  let endTrail = null; // the finished walk, for Save on the end card (it is cleared from the map)
  let endThumbCanvas = null;
  let endThumbShare = null;
  let backLegNoted = null;
  function showEndCard(opts = {}) {
    const t = M.trail;
    if (!t || M.walk.leg < t.stops.length) return;
    // A 'back to start' walk is complete at the start, not at its last stop:
    // keep guiding the visitor back (live review 5: the summary showed and
    // the walk was cleared 0.9 km from the station). checkReturnArrival
    // stops the walk there and calls this again.
    if (!opts.force && t.loop && t.returnLeg && M.walk.run) {
      const k = t.title + '|' + (M.walk.startedAt || 0);
      if (backLegNoted !== k) { backLegNoted = k; banner('That was the last stop', `Now back to ${t.startLabel || 'the start'}: follow the card at the top`, { id: 'back-leg', ms: 7000 }); }
      return;
    }
    const key = t.title + '|' + t.stops.join(',') + '|' + (M.walk.startedAt || 0);
    if (endShownFor === key) return;
    endShownFor = key;
    const sum = M.walkSummary ? M.walkSummary() : null;
    if (!sum) return;
    endSummary = sum;
    endThumbCanvas = M.walkThumb ? M.walkThumb(600, 300) : null;
    endThumbShare = M.walkThumb ? M.walkThumb(1080, 540) : null;
    $('weTitle').textContent = sum.title;
    const visitedN = sum.visited.length;
    const meta = [`${visitedN} of ${sum.total} stop${sum.total === 1 ? '' : 's'} visited`];
    if (sum.skipped.length) meta.push(`${sum.skipped.length} skipped`);
    meta.push(km(sum.distanceM));
    meta.push(fmt(sum.minutes));
    $('weMeta').innerHTML = meta.map((x) => `<span>${esc(x)}</span>`).join('');
    const th = $('weThumb');
    if (th) {
      th.innerHTML = '';
      if (endThumbCanvas) th.appendChild(endThumbCanvas);
    }
    const fb = $('weFact');
    if (fb) {
      if (sum.fact) {
        fb.hidden = false;
        $('weFactT').textContent = sum.fact.title || '';
        $('weFactB').textContent = sum.fact.fact || '';
      } else fb.hidden = true;
    }
    const rb = $('weRateBox'); if (rb) rb.hidden = true;
    const rm = $('weRateMsg'); if (rm) rm.textContent = '';
    const cm = $('weComment'); if (cm) cm.value = '';
    const send = $('weSend'); if (send) send.disabled = false;
    endRating = 0;
    document.querySelectorAll('#weStars button').forEach((b) => b.classList.remove('on'));
    try { window.AurumTelemetry?.log('milestone', { name: 'walk-complete', title: sum.title, visited: visitedN, skipped: sum.skipped.length, metres: sum.distanceM, minutes: sum.minutes }); } catch (e) {}
    // The walk is finished: clear it from the map and storage now, keeping
    // the card's captured summary and thumbnail on screen.
    // Save on the card works on a copy: the walk is cleared next. A walk that
    // is already saved says so. No banner left over the card (journey audit).
    endTrail = M.trail;
    const wasSaved = !!Sv.getActive();
    const ws = $('weSave'); if (ws) { ws.disabled = wasSaved; ws.textContent = wasSaved ? '♥ Saved' : '♥ Save walk'; }
    $('banner')?.classList.remove('on');
    endWalkAndClear('finished', { silent: true, keepEndCard: true });
    const st = $('status'); if (st) { st.hidden = true; st.innerHTML = ''; st.onclick = null; }
    openModal('walkEnd');
  }
  function closeEndCard() {
    closeModal('walkEnd');
    if (M.trail) endWalkAndClear('finished', { silent: true, keepEndCard: true });
    endSummary = null; endThumbCanvas = null; endThumbShare = null; endTrail = null;
  }
  $('weX')?.addEventListener('click', closeEndCard);
  $('walkEnd')?.addEventListener('click', (e) => { if (e.target.id === 'walkEnd') closeEndCard(); });
  $('weAnother')?.addEventListener('click', () => { closeEndCard(); openMenu('popular'); });
  $('weRate')?.addEventListener('click', () => {
    const rb = $('weRateBox');
    if (rb) { rb.hidden = false; rb.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  });
  $('weStars')?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    endRating = Number(b.dataset.v) || 0;
    document.querySelectorAll('#weStars button').forEach((x) => x.classList.toggle('on', Number(x.dataset.v) <= endRating));
  });
  $('weSend')?.addEventListener('click', () => {
    const msg = $('weRateMsg');
    if (!endRating) { if (msg) msg.textContent = 'Tap a star first.'; return; }
    const sum = endSummary || (M.walkSummary ? M.walkSummary() : null);
    const comment = ($('weComment')?.value || '').trim().slice(0, 500);
    try {
      // GDPR-SENSITIVE: free-text walk rating comment (full mode only)
      window.AurumTelemetry?.log('walk_rated', { title: sum?.title || '', stars: endRating, visited: sum?.visited.length || 0, metres: sum?.distanceM || 0, minutes: sum?.minutes || 0 }, { comment });
    } catch (e) {}
    if (msg) msg.textContent = 'Thank you — your rating has been saved.';
    const send = $('weSend'); if (send) send.disabled = true;
  });
  $('weShare')?.addEventListener('click', async () => {
    const sum = endSummary || (M.walkSummary ? M.walkSummary() : null);
    if (!sum) return;
    const text = `${sum.title} — ${sum.visited.length} stops, ${km(sum.distanceM)}, ${fmt(sum.minutes)} with Hannah, my guide to Bath.${sum.fact ? ` Favourite fact: ${sum.fact.title} — ${sum.fact.fact}` : ''}`;
    const canvas = endThumbShare || (M.walkThumb ? M.walkThumb(1080, 540) : null);
    let file = null;
    if (canvas && canvas.toBlob) {
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
      if (blob && typeof File === 'function') {
        try { file = new File([blob], 'hannah-walk.png', { type: 'image/png' }); } catch (e) {}
      }
    }
    try {
      if (navigator.share && file && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ title: sum.title, text, files: [file] });
        try { window.AurumTelemetry?.log('milestone', { name: 'walk-shared', via: 'image' }); } catch (e) {}
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: sum.title, text });
        try { window.AurumTelemetry?.log('milestone', { name: 'walk-shared', via: 'text' }); } catch (e) {}
        return;
      }
    } catch (e) {
      if (e && e.name === 'AbortError') return;
    }
    // No Web Share: download the image and copy the text.
    if (canvas) {
      try {
        const a = document.createElement('a');
        a.href = canvas.toDataURL('image/png');
        a.download = 'hannah-walk.png';
        a.click();
      } catch (e) {}
    }
    try { await navigator.clipboard.writeText(text); } catch (e) {}
    banner('Walk summary saved', 'Image downloaded and text copied — paste it to share');
    try { window.AurumTelemetry?.log('milestone', { name: 'walk-shared', via: 'download' }); } catch (e) {}
  });

  // ---- Single persistent guide memory (calls + chat + photos share one context) ----
  // 19 Dec brief, Part A: the full introduction shows only the first time on
  // this phone ('hannah.introduced', shared with call.js). Later visits get a
  // short name-free opener.
  const GREETING_FULL = { r: 'g', t: "Good day, and welcome to Bath. I'm Hannah, your guide. Ask me about anything you see, or tell me what kind of walk you'd like and I'll plan it for you." };
  const GREETING_AGAIN = { r: 'g', t: "Hi! What can I do for you? Ask me about anything you see, or tell me what kind of walk you'd like." };
  function chatIntroduced() { try { return localStorage.getItem('hannah.introduced') === '1'; } catch (e) { return false; } }
  function markChatIntroduced() { try { localStorage.setItem('hannah.introduced', '1'); } catch (e) {} }
  function greetingMsg() { return chatIntroduced() ? { ...GREETING_AGAIN } : { ...GREETING_FULL }; }
  function isGreeting(m) { return !!m && m.r === 'g' && (m.t === GREETING_FULL.t || m.t === GREETING_AGAIN.t); }
  let msgs = [];
  try {
    const saved = JSON.parse(localStorage.getItem('aurum-memory') || 'null');
    msgs = Array.isArray(saved) && saved.length ? saved : [greetingMsg()];
    if (isGreeting(msgs[0])) msgs[0] = greetingMsg();
  } catch (e) { msgs = [greetingMsg()]; }
  function saveMemory() {
    try {
      const trimmed = msgs.slice(-60).map((m) => ({ r: m.r, t: m.t })); // photos not stored (size)
      localStorage.setItem('aurum-memory', JSON.stringify(trimmed));
    } catch (e) {}
  }
  function renderMsgs() {
    $('msgs').innerHTML = msgs.map((m) => `<div class="m ${m.r}"><span class="av">${m.r === 'g' ? '<img src="/img/guide-sm.jpg" alt="">' : 'A'}</span><div class="ph">${m.img ? `<img src="${esc(m.img)}" alt="Your photo">` : ''}${m.off ? '<span class="off-tag">Offline answer</span>' : ''}<p>${esc(m.t)}</p></div></div>`).join('');
  }
  // New messages: scroll to the bottom, but keep the start of a long answer in view.
  function scrollMsgsTo(i) {
    const sc = $('chatBody'); if (!sc || !$('chat')?.classList.contains('on')) return;
    const el = $('msgs').children[i];
    if (!el) { sc.scrollTop = sc.scrollHeight; return; }
    const top = el.offsetTop - sc.offsetTop;
    if (el.offsetHeight > sc.clientHeight - 24) sc.scrollTop = Math.max(0, top - 8);
    else sc.scrollTop = sc.scrollHeight;
  }
  let typedEcho = null;
  function consumeTypedEcho(t) {
    if (!typedEcho) return false;
    const a = String(t || '').trim().toLowerCase(), b = String(typedEcho).trim().toLowerCase();
    if (a && (a === b || a.includes(b) || b.includes(a))) { typedEcho = null; return true; }
    return false;
  }
  function pushMsg(r, t, img) { msgs.push({ r, t, img }); saveMemory(); renderMsgs(); scrollMsgsTo(msgs.length - 1); return msgs.length - 1; }
  function setMsg(i, t, off) {
    if (!msgs[i]) return;
    msgs[i].t = t; if (off) msgs[i].off = true; saveMemory();
    const sc = $('chatBody'); const keep = sc ? sc.scrollTop : 0;
    renderMsgs();
    if (!sc) return;
    const el = $('msgs').children[i];
    // Short answer: keep the newest message in view. Long answer: don't yank the view away from its start.
    if (el && el.offsetHeight <= sc.clientHeight - 24) sc.scrollTop = sc.scrollHeight;
    else sc.scrollTop = keep;
  }
  function recentHistory(n) { return msgs.slice(-n).map((m) => ({ r: m.r, t: m.img ? '[sent a photo] ' + m.t : m.t })); }
  function clearMemory() {
    msgs = [greetingMsg()];
    convoContext = null;
    try { localStorage.removeItem('aurum-memory'); } catch (e) {}
    saveMemory(); renderMsgs();
    banner('Guide memory cleared', 'Hannah has forgotten this conversation');
  }
  $('clearMemory')?.addEventListener('click', clearMemory);
  function nearestPlaces() {
    const here = M.me;
    const ls = S.filter((s) => s.zone !== 'edge' || M.dist(here, s) < 1500).map((s) => ({ n: s.n, d: M.dist(here, s) })).sort((a, b) => a.d - b.d).slice(0, 4)
      .map((x) => `${x.n} (${Math.round(x.d)} m away)`).join(', ');
    const vs = (window.AurumVenues?.ready?.() ? window.AurumVenues.all() : []).map((v) => ({ n: v.n, d: M.dist(here, v) })).sort((a, b) => a.d - b.d).slice(0, 2)
      .map((x) => `${x.n} (${Math.round(x.d)} m)`).join(', ');
    return { ls, vs };
  }
  function updateLocLabel() {
    const el = $('locLabel'); if (!el) return;
    if (!M.gpsFixed) { el.textContent = '📍 Locating you… (allow Location for accurate answers)'; return; }
    const near = S.filter((s) => s.zone !== 'edge' || M.dist(M.me, s) < 1500).map((s) => ({ n: s.n, d: M.dist(M.me, s) })).sort((a, b) => a.d - b.d);
    const acc = M.gpsAccuracy != null ? ` · GPS ±${Math.round(M.gpsAccuracy)} m` : '';
    if (near[0] && near[0].d <= 500) {
      el.textContent = `📍 You are near: ${near.slice(0, 3).map((x) => `${x.n} (${Math.round(x.d)} m away)`).join(', ')}${acc}`;
    } else if (near[0] && near[0].d > 5000) {
      el.textContent = `📍 You're about ${(near[0].d / 1000).toFixed(0)} km from Bath${acc}`;
    } else {
      el.textContent = `📍 You're outside central Bath — nearest landmark ${near[0].n} is ${Math.round(near[0].d)} m away${acc}`;
    }
  }
  function factsContext() {
    const F = window.AurumFacts;
    if (!F?.ready?.()) return '';
    const near = F.nearby(M.me, { radiusM: 120, limit: 8, theme: store.theme || 'surprise', heading: M.gpsHeading });
    if (!near.length) return '';
    const lines = near.map((g) => `- ${g.title} (${g.distM} m): ${g.fact}${g.confidence === 'legend' ? ' [legend — tell as a story]' : ''}${g.verified === false ? ' [unverified — medium confidence, do not stress exact dates/numbers]' : ''}`);
    const chg = near.some((g) => g.changeable);
    return `Nearby facts (use ONLY these for specific facts about what is around the visitor; if asked about something not covered, say so and offer the nearest of these):\n${lines.join('\n')}${chg ? '\nSome of these places change (opening, contents, shops): add "check before you go".' : ''}`;
  }
  function context() {
    const { ls, vs } = nearestPlaces();
    const pos = M.gpsFixed
      ? `Visitor's LIVE GPS position: ${M.me.lat.toFixed(5)}, ${M.me.lng.toFixed(5)} (accuracy ±${M.gpsAccuracy != null ? Math.round(M.gpsAccuracy) : '?'} m). Nearest landmarks: ${ls}. Nearest venues: ${vs}. Use this position to answer where the visitor is and what is nearby — do not assume they are at the walk start. For food/drink use find_food (voice) or the venues in context; never give ratings or review quotes.`
      : `Visitor position unknown (GPS not yet fixed; last known ${M.me.lat.toFixed(5)}, ${M.me.lng.toFixed(5)}). Nearest landmarks to last known position: ${ls}.`;
    const fc = factsContext();
    const themeLine = `Visitor's chosen theme: ${(VISITOR_THEMES.find((t) => t.id === (store.theme || 'surprise')) || VISITOR_THEMES[0]).n}. Prefer facts matching this theme, but answer any question asked.`;
    // Session 13: planning mode — never use the visitor's current location.
    if (isPlanning()) {
      const pl = planningLine();
      const t = M.trail;
      const walkLine = t ? `Planned walk "${t.title}": ${t.stops.map((i) => byId[i].n).join(' → ')}${t.loop ? ' → back to ' + (t.startLabel || 'the start') : ''}.` : 'No walk selected yet.';
      return `${pl} ${walkLine} ${themeLine}${fc ? '\n' + fc : ''}`;
    }
    if (!M.trail) return `No walk selected. ${pos} ${themeLine}${fc ? '\n' + fc : ''}`;
    const nx = M.walk.leg < M.trail.stops.length ? byId[M.trail.stops[M.walk.leg]].n : 'none (walk finished)';
    const last = M.walk.leg ? byId[M.trail.stops[M.walk.leg - 1]].n : 'the walk start (visitor\'s current position when the walk was planned)';
    return `Current walk "${M.trail.title}": ${M.trail.stops.map((i) => byId[i].n).join(' → ')}${M.trail.loop ? ' → back to ' + (M.trail.startLabel || 'the start') : ''}. The visitor is at or just left: ${last}. Next stop: ${nx}. ${pos} ${themeLine}${fc ? '\n' + fc : ''}`;
  }
  // Position is captured ONCE when a conversation starts (call answered / chat
  // opened) and reused for the whole conversation — not sent on every message.
  let convoContext = null;
  function beginConversation() {
    convoContext = context();
    try { M.refreshPosition(); } catch (e) {}
    return convoContext;
  }
  function freshContext() {
    if (!convoContext) convoContext = context();
    return Promise.resolve(convoContext);
  }
  // "Take me to X / guide me to X" with no walk running: go straight there
  // from the visitor's position, with on-path POIs as guidance stops.
  const GUIDE_RE = /\b(take me|guide me|lead me|get me|direct me|show me the way|how do i get|how to get|navigate|directions? to)\b/i;
  function findPlace(q) {
    const low = q.toLowerCase();
    const station = byId[M.STATION_ID];
    if (station && M.isStationQuery?.(q)) return station;
    const hit = S.find((s) => low.includes(s.n.toLowerCase().replace(/^the /, '')) || low.includes(s.id.replace(/_/g, ' ')));
    // "the Circus restaurant" is not The Circus (review A8).
    if (hit && window.AurumLive?.kindConflict?.(q, hit.n)) return null;
    return hit || null;
  }
  // Old merged ids still resolve in saved walks / AI replies.
  const normId = (i) => M.normId ? M.normId(i) : i;
  function noWalkRunning() {
    return !M.trail || (!M.walk.run && M.walk.leg === 0 && M.walk.d === 0);
  }
  async function guideRequest(q) {
    if (!GUIDE_RE.test(q) || !noWalkRunning()) return null;
    // The exact-name check misses "Sally Lunn's" (the stop is "Sally Lunn's
    // Bun"): fall back to the same matcher the AI tools use, on the words
    // after "to" (live review 2).
    let s = findPlace(q);
    if (!s) {
      const m = q.match(/\b(?:to|towards|for)\s+(.+?)[\s?.!]*$/i);
      if (m) s = window.AurumLive?.findPlaceMatch?.(m[1])?.place || null;
    }
    if (!s) return null;
    const ok = await M.guideTo(s.id);
    if (!ok || !M.trail) return null;
    const names = M.trail.stops.map((i) => byId[i].n);
    return `Of course — I've put a route on the map from where you are to ${s.n}${names.length > 1 ? ', passing ' + names.slice(0, -1).join(', ') : ''}. Press Start on the pill when you're ready.`;
  }

  // Practical help offline (session 06 item 2): toilets, water, benches,
  // pharmacies, taxis, step-free entrances, cafés and the way back to the station.
  function offlinePractical(q) {
    const low = q.toLowerCase();
    const A = window.AurumAmenities;
    const kindRe = [
      ['toilets', /\b(toilet|toilets|loo|wc|restroom|bathroom|washroom|public conveniences?|need to go|spend a penny)\b/],
      ['drinking_water', /\b(drinking water|water fountain|fountain|refill|tap water|drink water)\b/],
      ['benches', /\b(bench|benches|sit down|somewhere to sit|seating|rest my legs)\b/],
      ['pharmacy', /\b(pharmacy|pharmacies|chemist|medicine|medication|prescription)\b/],
      ['taxi', /\b(taxi|taxis|cab|taxi rank)\b/],
      ['step_free_entrance', /\b(step.?free|wheelchair|accessible entrance|ramp)\b/],
      ['cash', /\b(cash machine|atm|cashpoint|bank|money)\b/],
      ['shelter', /\b(out of the rain|raining|rain|shelter|indoors)\b/],
      ['help', /\b(emergency|police|hospital|a&e|ambulance|999|111)\b/]
    ];
    for (const [kind, re] of kindRe) {
      if (!re.test(low)) continue;
      if (!A?.ready?.()) return null;
      if (kind === 'toilets') {
        const list = A.nearby(M.me, 'toilets', 3);
        if (!list.length) return "I don't have any toilets listed near here. Try asking again when you have signal, or check your maps app.";
        return `Nearest toilets: ${list.map((x) => A.describe(x)).join('; ')}. Check before you go.`;
      }
      const list = A.nearby(M.me, kind, 3);
      if (!list.length) return `I don't have any ${A.label(kind)} listed near here. Try asking again when you have signal, or check your maps app.`;
      const lines = list.map((x) => A.describe(x));
      return `Nearest ${A.label(kind)}: ${lines.join('; ')}.${kind === 'pharmacy' ? ' Check before you go.' : ''}`;
    }
    // Cafés / a sit-down drink: real venues from the local list.
    if (/\b(cafe|café|coffee|tea room|tearoom|somewhere for a drink|cup of tea)\b/.test(low)) {
      const Vv = window.AurumVenues;
      if (Vv?.ready?.()) {
        const list = Vv.all().filter((v) => (v.kinds || []).includes('cafe'))
          .map((v) => ({ v, d: M.dist(M.me, v) })).sort((a, b) => a.d - b.d).slice(0, 3);
        if (list.length) return `Cafés nearby: ${list.map((x) => `${x.v.n} (${Math.round(x.d)} m, ${x.v.band || '££'})`).join('; ')}. Opening hours can change — check before you go.`;
      }
    }
    // The way back to the station.
    if (/\b(back to the station|to the station|bath spa station|train station|get the train|catch the train|back to bath spa)\b/.test(low)) {
      const station = byId[M.STATION_ID];
      if (station) {
        const d = Math.round(M.dist(M.me, station));
        const mins = Math.max(1, Math.round(walkMin(d * 1.3)));
        const line = M.distLabel ? M.distLabel(station) : `about ${km(d)} away — roughly ${mins} min walk`;
        return `Bath Spa station is ${line}. Tap "Take me there" or ask me to guide you when you have signal, and I'll put the route on the map.`;
      }
    }
    return null;
  }

  function offline(q) {
    const low = q.toLowerCase();
    const s = findPlace(q);
    // Opening times / prices / tickets: never answer with the story.
    if (/\b(open|opening|close|closing|hours|price|prices|cost|ticket|tickets|entry|admission|book|booking)\b/.test(low)) {
      const Vv = window.AurumVenues;
      const v = Vv?.ready?.() ? Vv.all().find((x) => low.includes(x.n.toLowerCase())) : null;
      if (v) return `I can't check live opening times without signal. ${v.n}: ${Vv.hoursText(v)}.`;
      if (s) return `I can't check opening times or prices without signal — it's best to check at the door or online. I can still tell you the story of ${s.n} if you'd like.`;
      return "I can't check opening times or prices without signal — it's best to check at the door or online.";
    }
    // "How long is the rest of my route?" while walking: answer, never replace the walk.
    if (M.trail && /\b(how long|how far|remaining|rest of|left)\b/.test(low)) {
      const leg = M.walk?.leg ?? 0;
      const legs = M.trail.legs || [];
      let m = 0;
      for (let i = leg; i < legs.length; i++) {
        const len = Math.max(0, legs[i].len - (i === leg ? (M.walk?.d || 0) : 0));
        m += M.walkMin(len) * (byId[M.trail.stops[i]]?.steep ? 1.25 : 1) + (byId[M.trail.stops[i]]?.m || 0);
      }
      const left = Math.max(1, Math.round(m));
      return `About ${left} minutes left on "${M.trail.title}" (${Math.max(0, M.trail.stops.length - leg)} stop${M.trail.stops.length - leg === 1 ? '' : 's'} to go).`;
    }
    const practical = offlinePractical(q);
    if (practical) return practical;
    if (s && !GUIDE_RE.test(q)) return s.s;
    if (/walk|trail|route|plan/i.test(q)) {
      if (M.trail && !noWalkRunning()) {
        return `I can't plan a new walk without signal, and I don't want to replace "${M.trail.title}" while you're on it. Shall I plan a new walk instead of this one when you have signal?`;
      }
      const w = local(q);
      M.applyTrail(w, false, { replace: true });
      return `I've planned this one offline. I can refine it when you have signal. I've put "${w.title}" on the map: ${w.stops.map((i) => byId[i].n).join(', ')}.`;
    }
    const F = window.AurumFacts;
    if (F?.ready?.()) {
      const hits = F.search(q, { me: M.me, theme: store.theme || 'surprise', limit: 3 });
      if (hits.length) {
        for (const h of hits) F.markTold(h.id);
        return hits.map((h) => `${h.title}: ${h.fact}`).join(' ');
      }
      const near = F.nearby(M.me, { radiusM: 120, limit: 3, theme: store.theme || 'surprise', heading: M.gpsHeading });
      if (near.length && /what|here|around|near|look/i.test(q)) {
        for (const h of near) F.markTold(h.id);
        return near.map((h) => `${h.title} (${h.distM} m): ${h.fact}`).join(' ');
      }
    }
    if (/look for|here|next/i.test(q) && M.trail && M.walk.leg > 0) return byId[M.trail.stops[M.walk.leg - 1]].s;
    return "My live answers aren't available right now, but I can tell you the story of any landmark. Try asking about one by name, or ask me to plan a walk.";
  }

  let busy = false;
  const CHAT_MAX_ROUNDS = 5;
  const CHAT_TIMEOUT_MS = 20000;
  function parseSseChunk(buf, onEvent) {
    let nl;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      if (line.startsWith('event:')) { onEvent.event = line.slice(6).trim(); continue; }
      if (!line.startsWith('data:')) continue;
      try {
        const j = JSON.parse(line.slice(5).trim());
        onEvent(j, onEvent.event || null);
      } catch (e) {}
      onEvent.event = null;
    }
    return buf;
  }
  async function ask(q, opts) {
    q = q.trim(); if (!q || busy) return; busy = true;
    if (!opts?.noPush) pushMsg('u', q);
    // GDPR-SENSITIVE: typed chat message (full mode only)
    try { window.AurumTelemetry?.log('chat', { phase: 'sent' }, { message: q }); } catch (e) {}
    // During a voice call: the typed line goes into the same Live session.
    if (window.AurumCall?.isActive?.() && window.AurumLive?.available !== false) {
      typedEcho = q;
      try { window.AurumLive.sendClientContent(q); } catch (e) {}
      busy = false;
      return;
    }
    const idx = pushMsg('g', '\u2026');
    let text = '';
    let streamed = '';
    let dropped = false;
    let serverErr = null; // error sent mid-stream by /api/chat (review A12)
    const t0 = Date.now();
    const toolNames = [];
    let toolRounds = 0;
    let ok = true;
    try {
      if (!navigator.onLine) throw new Error('offline');
      const ctx = await freshContext();
      const history = recentHistory(20).filter((m) => m.t !== '\u2026');
      const contents = [];
      for (const m of history) contents.push({ role: m.r === 'u' ? 'user' : 'model', parts: [{ text: String(m.t || '') }] });
      if (!contents.length || contents[contents.length - 1].parts[0].text !== q) contents.push({ role: 'user', parts: [{ text: q }] });
      let finalText = '';
      for (let round = 0; round < CHAT_MAX_ROUNDS; round++) {
        const left = CHAT_TIMEOUT_MS - (Date.now() - t0);
        if (left <= 0) { dropped = true; break; }
        const ctrl = new AbortController();
        let idleTimer = null;
        const armIdle = () => { clearTimeout(idleTimer); idleTimer = setTimeout(() => { dropped = true; ctrl.abort(); }, 8000); };
        const timer = setTimeout(() => { dropped = true; ctrl.abort(); }, Math.min(10000, left));
        armIdle();
        const r = await fetch('/api/chat?stream=1', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'chat', message: q, lang: store.lang || 'en', context: ctx, history, contents }),
          signal: ctrl.signal
        });
        clearTimeout(timer);
        if (!r.ok || !r.body || !(r.headers.get('content-type') || '').includes('text/event-stream')) {
          clearTimeout(idleTimer);
          throw new Error('chat ' + r.status);
        }
        const reader = r.body.getReader();
        const dec = new TextDecoder();
        let buf = '', final = null;
        const calls = [];
        const onEvent = (j, evName) => {
          if (evName === 'tool' || j.name) { calls.push(j); return; }
          if (j.delta) { streamed += j.delta; setMsg(idx, streamed); }
          if (j.done) final = j;
          // A flag, not a throw: parseSseChunk swallows throws, so the partial
          // reply used to look complete (review A12).
          if (j.error) serverErr = String(j.error);
        };
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            armIdle();
            buf += dec.decode(value, { stream: true });
            buf = parseSseChunk(buf, onEvent);
          }
        } catch (e) { if (!dropped) throw e; }
        clearTimeout(idleTimer);
        if (dropped || serverErr) break;
        if (calls.length) {
          toolRounds++;
          const modelParts = [];
          const respParts = [];
          for (const c of calls) {
            toolNames.push(c.name);
            const res = await window.AurumLive.runTool(c.name, c.args || {}, { via: 'chat' });
            const fc = { name: c.name, args: c.args || {} };
            if (c.id) fc.id = c.id;
            const fr = { name: c.name, response: { result: res } };
            if (c.id) fr.id = c.id;
            // Gemini 3.x: echo the thoughtSignature back on the functionCall part.
            modelParts.push(c.thoughtSignature ? { functionCall: fc, thoughtSignature: c.thoughtSignature } : { functionCall: fc });
            respParts.push({ functionResponse: fr });
          }
          contents.push({ role: 'model', parts: modelParts });
          contents.push({ role: 'user', parts: respParts });
          streamed = '';
          setMsg(idx, '\u2026');
          continue;
        }
        finalText = final?.text || streamed;
        break;
      }
      if (serverErr) {
        ok = false;
        // Keep what arrived, marked as cut off; with nothing, the fallback below answers.
        text = streamed ? streamed + ' \u2026 (I was cut off. Please ask again in a moment.)' : '';
      } else if ((toolRounds >= CHAT_MAX_ROUNDS && !finalText) || (dropped && !finalText)) {
        text = 'Sorry, that took too long. Could you ask again?';
        ok = false;
      } else {
        text = finalText || streamed;
      }
    } catch (e) { ok = false; }
    if (dropped && streamed && !text) {
      text = streamed + ' (connection dropped \u2014 ask again when you have signal)';
    } else if (!text) {
      const g = await guideRequest(q);
      text = g || offline(q);
      if (!g) setMsg(idx, text, true);
      try { window.AurumTelemetry?.log('milestone', { name: 'offline-fallback' }); } catch (e) {}
    }
    // GDPR-SENSITIVE: Hannah typed reply (full mode only)
    try { window.AurumTelemetry?.log('chat', { phase: 'answered' }, { reply: text }); } catch (e) {}
    try { window.AurumTelemetry?.log('chat_turn', { toolRounds, tools: toolNames, ms: Date.now() - t0, ok }); } catch (e) {}
    setMsg(idx, text);
    busy = false;
  }
  $('gform')?.addEventListener('submit', (e) => { e.preventDefault(); const v = $('gin').value; $('gin').value = ''; ask(v); });

  // ---- Photo (session 08 item 9) ----
  // Shrink to <=1024px JPEG q0.7 (<=150KB target); 768px when the link is slow.
  function shrink(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file); const im = new Image();
      im.onload = () => {
        const slow = (window.AurumNet?.lastRttMs ?? 0) > 600;
        const m = slow ? 768 : 1024, sc = Math.min(1, m / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        const tryQ = (q) => c.toBlob((b) => {
          if (!b) return rej(new Error('no image'));
          if (b.size > 150 * 1024 && q > 0.5) return tryQ(Math.max(0.5, q - 0.15));
          res(b);
        }, 'image/jpeg', q);
        tryQ(0.7);
      };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('bad image')); };
      im.src = u;
    });
  }
  function nearHere() {
    const here = M.me;
    const ls = S.filter((s) => s.zone !== 'edge' || M.dist(here, s) < 1500).map((s) => ({ n: s.n, d: M.dist(here, s) })).sort((a, b) => a.d - b.d).slice(0, 4).map((x) => `${x.n} (${Math.round(x.d)} m)`).join(', ');
    const vs = (window.AurumVenues?.ready?.() ? window.AurumVenues.all() : []).map((v) => ({ v, d: M.dist(here, v) })).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => `${x.v.n} (${(x.v.kinds || []).join('/')} ${x.v.band || ''}, ${Math.round(x.d)} m)`).join(', ');
    return `The visitor's position is near: ${ls}. Nearby venues: ${vs}.`;
  }
  async function askPhoto(file) {
    if (!file || busy) return;
    const inCall = window.AurumCall?.isActive?.();
    if (!inCall) openChat();
    let blob;
    try { blob = await shrink(file); } catch (e) { pushMsg('g', "Sorry, I couldn't open that picture. Could you try another one?"); return; }
    const q = $('gin').value.trim(); $('gin').value = '';
    // GDPR-SENSITIVE: photo question text only, never the photo (full mode only)
    try { window.AurumTelemetry?.log('photo', {}, { question: q || 'What is this?' }); } catch (e) {}
    busy = true;
    pushMsg('u', q || 'What is this?', URL.createObjectURL(blob));
    const idx = pushMsg('g', 'Let me have a look…');
    let text = '';
    try {
      const fd = new FormData();
      fd.append('image', blob, 'photo.jpg');
      fd.append('question', q || 'What is this?');
      fd.append('lang', store.lang || 'en');
      fd.append('near', nearHere());
      if (M.gpsFixed && M.me) { fd.append('lat', String(M.me.lat)); fd.append('lng', String(M.me.lng)); }
      const r = await fetch('/api/photo', { method: 'POST', body: fd });
      if (r.ok) { const j = await r.json(); text = j.text || ''; }
    } catch (e) {}
    if (!text) text = "Photo questions need a connection right now. In the meantime, you can ask me about any landmark by name — try the Roman Baths or the Royal Crescent.";
    setMsg(idx, text);
    busy = false;
    // In a voice call: speak what Aurum sees and invite a follow-up question
    if (inCall && window.AurumCall?.isActive?.()) {
      window.AurumCall.speakPhotoResult(text);
    }
  }
  $('photo')?.addEventListener('change', (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; askPhoto(f); });
  $('camFab')?.addEventListener('click', () => $('photo').click());
  $('camG')?.addEventListener('click', () => $('photo').click());
  $('tPhoto')?.addEventListener('click', () => $('photo').click());

  // ---- Mic buttons (chat / walk builder) ----
  $('micG')?.addEventListener('click', () => window.AurumVoice.dictateTo($('gin'), $('micG')));

  // ---- Settings ----
  function applyPrefs() {
    document.documentElement.dataset.style = 'modern'; // single logo theme
    document.documentElement.style.setProperty('--fs', ({ s: '15px', m: '16px', l: '19px' })[store.size || 'm']);
    $('sizes').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === (store.size || 'm')));
    $('lang').value = store.lang || 'en';
    $('ringOpt').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.id === 'on') === (store.ring !== false)));
    $('layerOpt')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String((store.layers || [1, 2, 3]).includes(+b.dataset.id))));
    $('themeOpt')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === (store.theme || 'surprise')));
    $('chattyOpt')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === (store.chatty || 'occasional')));
    $('pttOpt')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.id === 'on') === (store.ptt === true)));
    $('traceOpt')?.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.id === 'on') === (store.trace !== false)));
    window.AurumVoice?.setLang(store.lang || 'en');
    const sl = $('startLang')?.querySelector('span'); if (sl) sl.textContent = (store.lang || 'en').toUpperCase();
    renderLangSheet();
  }
  $('sizes').innerHTML = [['s', 'Standard'], ['m', 'Large'], ['l', 'Extra large']].map(([id, n]) => `<button data-id="${id}">${n}</button>`).join('');
  $('sizes')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.size = b.dataset.id; save(); applyPrefs(); });
  $('ringOpt').innerHTML = '<button data-id="on">Yes, call me</button><button data-id="off">No, just show it</button>';
  $('ringOpt')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.ring = b.dataset.id === 'on'; save(); applyPrefs(); });
  $('layerOpt').innerHTML = LAYERS.map((l) => `<button data-id="${l.id}">${esc(l.n)}</button>`).join('');
  $('layerOpt')?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = +b.dataset.id;
    let cur = (store.layers || [1, 2, 3]).slice();
    cur = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].sort();
    if (!cur.length) cur = [1]; // always keep at least Icons visible
    store.layers = cur; save(); applyPrefs(); M.drawPins();
  });
  $('lang').innerHTML = LANGS.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
  $('lang')?.addEventListener('change', () => { store.lang = $('lang').value; save(); applyPrefs(); });
  if ($('themeOpt')) {
    $('themeOpt').innerHTML = VISITOR_THEMES.map((t) => `<button data-id="${t.id}" title="${esc(t.n)}"><span aria-hidden="true">${t.ic}</span>${esc(t.short)}</button>`).join('');
    $('themeOpt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.theme = b.dataset.id; save(); applyPrefs(); });
  }
  if ($('chattyOpt')) {
    $('chattyOpt').innerHTML = '<button data-id="off">Off</button><button data-id="occasional">Occasional</button><button data-id="chatty">Chatty</button>';
    $('chattyOpt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.chatty = b.dataset.id; save(); applyPrefs(); });
  }
  if ($('pttOpt')) {
    $('pttOpt').innerHTML = '<button data-id="off">No, hands-free</button><button data-id="on">Yes, hold to talk</button>';
    $('pttOpt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.ptt = b.dataset.id === 'on'; save(); applyPrefs(); });
  }
  if ($('traceOpt')) {
    $('traceOpt').innerHTML = '<button data-id="on">On</button><button data-id="off">Off</button>';
    $('traceOpt').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.trace = b.dataset.id === 'on'; save(); applyPrefs(); });
  }
  $('openSetMenu')?.addEventListener('click', () => { closeModal('menu'); openFromMenu('settings'); });
  $('attrib')?.addEventListener('click', () => openModal('settings'));
  $('setX')?.addEventListener('click', () => closeModal('settings'));

  // ---- Layout: keep the map sized to its container ----
  function layout() {
    M.map.invalidateSize();
  }
  layout();
  new ResizeObserver(layout).observe($('mapwrap'));

  // ---- Slow-4G: signal ping, diagnostics, prefetch (session 08 items 0, 7, 8) ----
  // Tiny no-store ping every 30s while a walk runs (never during a call).
  // Probes are logged locally via AurumTelemetry (js/telemetry.js); nothing
  // is uploaded. Prefetch pauses during calls so voice gets the link.
  const net = { lastRttMs: null, good: false, lastPingFailed: false, samples: [], lastPingAt: 0, pingFailStreak: 0, pingSlowStreak: 0, fastStreak: 0 };
  window.AurumNet = net;

  // Wrap fetch once for telemetry: category, duration, status, outcome.
  // Bodies are never recorded. Successes are sampled (10%) to save space;
  // all failures/timeouts are kept. The ping probe logs as type=probe.
  const _fetch = window.fetch.bind(window);
  function fetchCategory(url) {
    const u = String(url);
    if (u.includes('/api/chat')) return 'api-chat';
    if (u.includes('/api/live-token')) return 'api-live-token';
    if (u.includes('/api/photo')) return 'api-photo';
    if (u.includes('/api/translate')) return 'api-translate';
    if (u.includes('/api/ping')) return 'probe';
    if (u.includes('routing.openstreetmap.de')) return 'routing';
    if (u.includes('basemaps.cartocdn.com') || u.includes('tile.openstreetmap.org')) return 'tiles';
    if (u.includes('cdn.jsdelivr.net') || u.includes('esm.run')) return 'sdk';
    if (u.startsWith('/api/')) return 'api';
    return 'static';
  }
  // ?debug=1 overlay: pending requests + durations, so Mac can see what
  // hangs in town. Off by default.
  const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
  const pendingReqs = new Map();
  let debugEl = null;
  function renderDebug() {
    if (!DEBUG) return;
    if (!debugEl) {
      debugEl = document.createElement('div');
      debugEl.id = 'netDebug';
      document.body.appendChild(debugEl);
    }
    const now = Date.now();
    const lines = [...pendingReqs.values()].map((p) => `${p.cat} ${Math.round((now - p.t0) / 1000)}s ${p.url.slice(0, 60)}`);
    // Edge-to-edge check (session 10 follow-up, Part 2b): if the bottom inset
    // is 0, viewport-fit=cover is not active in the installed app.
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;bottom:0;height:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
    const insetB = Math.round(probe.getBoundingClientRect().height);
    probe.remove();
    const edge = `insetB ${insetB}px · innerH ${window.innerHeight} · screenH ${window.screen?.height ?? '?'} · ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0] || 'Chrome ?'}`;
    const tr = (window.AurumToolTrace || []).slice(-10).map((x) => {
      const tm = new Date(x.t).toTimeString().slice(0, 8);
      const a = JSON.stringify(x.args || {}).slice(0, 48);
      return `${tm} ${x.via} ${x.name} ${a} ${x.ok ? 'ok' : 'error: ' + String(x.error || '').slice(0, 40)}`;
    });
    debugEl.textContent = (lines.length ? 'Pending:\n' + lines.join('\n') : 'No pending requests') + '\n' + edge + (tr.length ? '\nTools:\n' + tr.join('\n') : '');
  }
  if (DEBUG) setInterval(renderDebug, 1000);

  window.fetch = async function (input, init) {
    const url = typeof input === 'string' ? input : input?.url || '';
    const cat = fetchCategory(url);
    const t0 = Date.now();
    const key = cat + ' ' + url + ' ' + t0;
    if (DEBUG) { pendingReqs.set(key, { cat, url, t0 }); renderDebug(); }
    try {
      const r = await _fetch(input, init);
      const ms = Date.now() - t0;
      const outcome = r.ok ? 'ok' : 'fail';
      const tileInfo = cat === 'tiles' ? tileHostPath(url) : null;
      if (cat === 'probe') {
        window.AurumTelemetry?.log('probe', { category: cat, durationMs: ms, status: r.status, outcome });
      } else if (!r.ok || Math.random() < 0.1) {
        window.AurumTelemetry?.log('request', { category: cat, durationMs: ms, status: r.status, outcome, ...(tileInfo || {}) });
      }
      return r;
    } catch (e) {
      const ms = Date.now() - t0;
      const outcome = e?.name === 'AbortError' ? 'timeout' : 'network-error';
      const tileInfo = cat === 'tiles' ? tileHostPath(url) : null;
      if (cat === 'probe') window.AurumTelemetry?.log('probe', { category: cat, durationMs: ms, outcome });
      else window.AurumTelemetry?.log('request', { category: cat, durationMs: ms, outcome, ...(tileInfo || {}) });
      throw e;
    } finally {
      if (DEBUG) { pendingReqs.delete(key); renderDebug(); }
    }
  };

  function tileHostPath(url) {
    try {
      const u = new URL(url, location.href);
      return { host: u.host, path: u.pathname };
    } catch (e) { return null; }
  }

  async function pingSignal(timeoutMs = 5000) {
    if (window.AurumCall?.isActive?.()) return { ok: false, skipped: true }; // call gets all the bandwidth
    if (document.hidden) return { ok: false, skipped: true }; // no pings across screen-offs
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const t0 = Date.now();
      const r = await fetch('/api/ping', { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      const ms = Date.now() - t0;
      if (!r.ok) throw new Error('ping ' + r.status);
      net.lastRttMs = ms;
      net.lastPingFailed = false;
      net.good = ms < 150;
      net.lastPingAt = Date.now();
      net.pingFailStreak = 0;
      net.pingSlowStreak = ms > 3000 ? net.pingSlowStreak + 1 : 0;
      net.fastStreak = ms < 800 ? net.fastStreak + 1 : 0;
      net.samples.push({ ms, at: Date.now(), lat: M.me.lat, lng: M.me.lng });
      if (net.samples.length > 120) net.samples.shift();
      console.log(`[net] ping ${ms}ms ${net.good ? '(good)' : ''}`);
      if (net.good) prefetchAhead();
      if (net.fastStreak >= 2) { try { window.AurumCall?.signalBack?.(); } catch (e) {} }
      return { ok: true, ms };
    } catch (e) {
      clearTimeout(timer);
      net.lastRttMs = null; net.good = false; net.lastPingFailed = true;
      net.lastPingAt = Date.now();
      net.pingFailStreak++; net.pingSlowStreak = 0; net.fastStreak = 0;
      console.log('[net] ping failed');
      return { ok: false, ms: null };
    } finally {
      try { window.AurumCall?.refreshCallIcon?.(); } catch (e) {}
    }
  }
  setInterval(pingSignal, 30000);
  // Pre-call signal check: use the last ping if under 30 s old, else ping now
  // with a 2.5 s timeout. Weak = failed or slower than 2 s.
  net.checkSignal = async function () {
    const now = Date.now();
    if (net.lastPingAt && now - net.lastPingAt < 30000) {
      return { ok: !net.lastPingFailed && net.lastRttMs != null && net.lastRttMs <= 2000, ms: net.lastRttMs, cached: true };
    }
    const r = await pingSignal(2500);
    return { ok: !!r.ok && r.ms != null && r.ms <= 2000, ms: r.ms };
  };

  // Prefetch along the route on good signal: vector tiles (z15-16, ~150m
  // either side of each leg), stop photos, and a Live token near the next stop.
  const TILE_TMPL = 'https://tiles.basemaps.cartocdn.com/v/20261118-01/vectortiles/carto.streets/v2/{z}/{x}/{y}.mvt';
  const prefetchedTiles = new Set();
  function tileFor(lat, lng, z) {
    const n = Math.pow(2, z);
    const x = Math.floor((lng + 180) / 360 * n);
    const r = lat * Math.PI / 180;
    const y = Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n);
    return TILE_TMPL.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  }
  function prefetchAhead() {
    if (window.AurumCall?.isActive?.()) return;
    const t = M.trail;
    if (!t) return;
    const pts = [t.origin, ...t.stops.map((id) => byId[id])].filter(Boolean);
    const urls = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      for (let f = 0; f <= 4; f++) {
        const lat = a.lat + (b.lat - a.lat) * f / 4, lng = a.lng + (b.lng - a.lng) * f / 4;
        for (const z of [15]) urls.push(tileFor(lat, lng, z));
      }
    }
    for (const id of t.stops) { const s = byId[id]; if (s?.img) urls.push(s.img); }
    let n = 0;
    for (const u of urls) {
      if (prefetchedTiles.has(u) || n >= 40) continue;
      prefetchedTiles.add(u); n++;
      fetch(u, { cache: 'force-cache' }).catch(() => {});
    }
    // Token ahead of the next stop (~150m / ~2 min away).
    const nx = M.walk.leg < t.stops.length ? byId[t.stops[M.walk.leg]] : null;
    if (nx && M.dist(M.me, nx) < 150) window.AurumLive?.prefetchToken?.().catch(() => {});
  }

  // Weak-signal notice hook (item 10): live.js reports drops; call.js speaks
  // it once. Also surface it as a banner when no call is active.
  function onSignalDrop(count) {
    try { window.AurumCall?.onSignalDrop?.(count); } catch (e) {}
    if (!window.AurumCall?.isActive?.() && count >= 3) {
      banner('Signal is weak here', 'Hannah may pause now and then — tap her picture to type instead');
    }
  }

  // ---- Expose for map.js / call.js ----
  window.AurumUI = {
    openModal, closeModal, openStop, openVenue, openCluster, renderTrail, status, arrive, banner, logNotice, showEndCard, openWalkInfo, askEndWalk, endWalk, endWalkAndClear, finishWalkEarly,
    refreshStopList, walkStopsLine, tellHannahWalk, detourArrive, skipDetourFromUi, openDetourCard, openToiletCard, openNearby, cacheDetourClip,
    setNeeds, clearNeeds, getNeeds, needsFilters, toiletNeedsFilters, needLabel,
    lastArrivalAt: () => lastArrivalAt,
    openChat, pushMsg, setMsg, recentHistory, context, freshContext, beginConversation, offline, trCache, storyTranslation, consumeTypedEcho, renderDebug,
    ask, build, local, updateLocLabel, guideRequest, findPlace, noWalkRunning, onSignalDrop, prefetchAhead,
    openPlanSheet, openSavedWalks, renderSavedWalks, saveCurrentWalk, startSavedWalk, planningLine, isPlanning, planningBanner, openWalkSummary,
    doReorder, doBestOrder,
    refreshSaved() { renderSavedWalks(); renderWelcome(); },
    setTheme(id) { if (VISITOR_THEMES.some((t) => t.id === id)) { store.theme = id; save(); applyPrefs(); return true; } return false; },
    getTheme() { return store.theme || 'surprise'; },
    themeName(id) { return (VISITOR_THEMES.find((t) => t.id === id) || VISITOR_THEMES[0]).n; }
  };

  // ---- Session 13: planning ahead, saved walks, one way or circular ----
  const Sv = window.AurumSaved;
  const PLAN_KEY = 'aurum-plan';
  let plan = null;
  try { plan = JSON.parse(localStorage.getItem(PLAN_KEY) || 'null'); } catch (e) { plan = null; }
  function savePlan() { try { if (plan) localStorage.setItem(PLAN_KEY, JSON.stringify(plan)); else localStorage.removeItem(PLAN_KEY); } catch (e) {} }
  function isPlanning() {
    if (plan && plan.date && plan.date !== Sv.todayStr()) return true;
    if (M.gpsPerm === 'denied' || M.gpsPerm === 'unavailable') return true;
    if (M.gpsFixed && M.dist(M.me, { lat: 51.38148, lng: -2.35873 }) > 15000) return true;
    return false;
  }
  function planningLine() {
    const t = M.trail;
    const p = t?.plan || plan;
    if (!p || !p.date) return '';
    const day = Sv.fmtDay(p.date);
    const time = p.time || '10:00';
    const start = p.start?.label || 'Bath Spa station';
    return `The visitor is planning ahead for ${day} at ${time}, starting at ${start}. They are not in Bath now. Do not use their current location or say how far away they are. Talk about 'on the day'.`;
  }
  function planningBanner() {
    if (!isPlanning()) return;
    if (M.trail && M.walk.run) return;
    banner("You're not in Bath right now. Planning ahead?", '', { id: 'planning-ahead', ms: 9000, buttons: [{ label: 'Plan a walk', onClick: () => openPlanSheet() }] });
  }
  function todaysSavedWalk() {
    const today = Sv.todayStr();
    return (Sv.all() || []).find((w) => w.date === today) || null;
  }
  function savedWalkToTrail(w) {
    const start = w.start || { label: 'Bath Spa station', lat: M.START.lat, lng: M.START.lng, kind: 'station' };
    return {
      title: w.name || 'Your walk', stops: (w.stops || []).slice(), fixed: 1, preset: w.presetId ? 1 : 0,
      venueId: w.break?.venueId || null, brAfter: w.break?.after != null ? w.break.after : null,
      loop: !!w.loop, plan: w.date || w.time ? { date: w.date || null, time: w.time || null, start } : null,
      start, source: 'saved'
    };
  }
  async function startSavedWalk(w, opts = {}) {
    if (!w) return false;
    const ok = await M.applyTrail(savedWalkToTrail(w), false, { replace: true });
    if (!ok) { banner('Could not open that walk', M.lastApplyError || 'Try again'); return false; }
    Sv.setActive(w.id);
    if (w.needs?.length) setNeeds(w.needs);
    Sv.log('start', { offline: Sv.offlineStatus(w.id).status, sizeKB: Sv.offlineStatus(w.id).sizeKB || 0 });
    closeModal('savedWalks');
    window.AurumUIEnsureGpsExplained?.();
    // Away from the saved start (on its day, or an "Any day" walk): ask once
    // where to start from (review W4).
    if (!opts.noAsk && (!w.date || w.date === Sv.todayStr()) && M.gpsFixed && !M.trail.preview && M.dist(M.me, M.trail.origin) > 80) {
      banner('Start from here?', `Or start at ${w.start?.label || 'Bath Spa station'}`, {
        id: 'start-from-here', ms: 12000,
        buttons: [
          { label: 'Start from here', onClick: async () => { await M.startFromHere(); M.toggleWalk(); } },
          { label: `Start at ${w.start?.label || 'Bath Spa station'}`, onClick: () => { M.toggleWalk(); } }
        ]
      });
    }
    return true;
  }
  function savedCardHtml(w) {
    const st = Sv.offlineStatus(w.id);
    const off = st.status === 'ready' ? `Ready offline · ${st.sizeKB >= 1024 ? (st.sizeKB / 1024).toFixed(1) + ' MB' : st.sizeKB + ' KB'}` : 'Will download on Wi-Fi';
    const when = w.date ? `${Sv.fmtDay(w.date)}${w.time ? ' · ' + w.time : ''}` : 'Any day';
    const past = Sv.isPast(w);
    const start = w.start?.label || 'Bath Spa station';
    const route = w.loop ? 'back to start' : 'one way';
    const mins = w.mins || null;
    return `<div class="sw-card${past ? ' past' : ''}" data-id="${esc(w.id)}">
      <div class="sw-top"><b>${esc(w.name)}</b><span class="sw-when">${esc(past ? 'Past' : when)}</span></div>
      <div class="sw-meta">From ${esc(start)} · ${esc(route)}</div>
      <div class="sw-meta">${(w.stops || []).length} stop${(w.stops || []).length === 1 ? '' : 's'}${mins ? ` · ${esc(fmt(mins))}` : ''}</div>
      <div class="sw-foot"><span class="sw-off${st.status === 'ready' ? ' ok' : ''}">${esc(past ? 'Start again any day' : off)}</span><button type="button" class="btn pri sw-start" data-act="start" data-id="${esc(w.id)}">Start</button><button type="button" class="btn sw-more" data-act="more" data-id="${esc(w.id)}" aria-label="More options for ${esc(w.name)}">⋯</button></div>
    </div>`;
  }
  function renderSavedWalks() {
    const box = $('swList'); if (!box) return;
    const list = Sv.all() || [];
    box.innerHTML = list.length ? list.map(savedCardHtml).join('') : '<p class="note">No saved walks yet. Save a walk from its summary, or plan one for later.</p>';
  }
  function openSavedWalks() {
    renderSavedWalks();
    openModal('savedWalks');
  }
  $('swX')?.addEventListener('click', () => closeModal('savedWalks'));
  $('savedWalks')?.addEventListener('click', (e) => { if (e.target.id === 'savedWalks') closeModal('savedWalks'); });
  $('swList')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const w = Sv.get(b.dataset.id); if (!w) return;
    if (b.dataset.act === 'start') { await startSavedWalk(w); return; }
    if (b.dataset.act === 'more') { openSavedMenu(w); return; }
  });
  async function openSavedMore(w) {
    const choice = await window.AurumDialog.showConfirm({
      id: 'saved-more', title: w.name, message: 'Edit stops, rename, share, add to calendar or delete this saved walk.',
      confirmText: 'Edit stops', cancelText: 'Close'
    });
    if (choice) { await startSavedWalk(w, { noAsk: true }); openWalkInfo(); }
  }
  // A proper ⋯ action sheet for a saved walk (mockup S13 03).
  function openSavedMenu(w) {
    const box = $('swList'); if (!box) return;
    const old = box.querySelector('.sw-menu'); if (old) old.remove();
    const m = document.createElement('div');
    m.className = 'sw-menu';
    m.innerHTML = `<button type="button" data-m="edit">Edit stops</button><button type="button" data-m="rename">Rename</button><button type="button" data-m="share">Share link</button><button type="button" data-m="calendar">Add to calendar</button><button type="button" data-m="delete" class="danger">Delete</button><button type="button" data-m="close">Cancel</button>`;
    m.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-m]'); if (!b) return;
      const act = b.dataset.m;
      m.remove();
      if (act === 'edit') { await startSavedWalk(w, { noAsk: true }); openWalkInfo(); }
      else if (act === 'rename') await renameSavedWalk(w);
      else if (act === 'share') await shareSavedWalk(w);
      else if (act === 'calendar') calendarSavedWalk(w);
      else if (act === 'delete') await deleteSavedWalk(w);
    });
    box.appendChild(m);
  }
  // Save the current walk (heart button on the summary / preset).
  async function saveCurrentWalk(opts = {}) {
    const T = opts.trail || M.trail;
    if (!T) return null;
    const existing = opts.trail ? null : Sv.getActive();
    const w = Sv.fromTrail(T, { id: existing || null, name: opts.name || (existing ? Sv.get(existing)?.name : null), needs: getNeeds() });
    const saved = await Sv.save(w);
    // A finished walk (end card) is saved but not made active: the next walk
    // must not be written into it (review W1).
    if (!opts.trail) Sv.setActive(saved.id);
    Sv.log('save', { offline: Sv.offlineStatus(saved.id).status, sizeKB: Sv.offlineStatus(saved.id).sizeKB || 0 });
    renderWelcome();
    // The offline map downloads in the background: the walk is saved now, so
    // say so at once (live review 4: Save looked dead for seconds and was
    // tapped three times).
    Sv.offlinePack(saved, T).then((pack) => {
      Sv.log('save', { offline: pack.status, sizeKB: pack.sizeKB });
      renderWelcome();
      try { opts.onPack?.(pack); } catch (e) {}
    }).catch(() => {});
    return saved;
  }
  // Plan sheet (mockup S13 01).
  let planDraft = null;
  function planDays() {
    const out = [];
    const base = Sv.parseDateStr(Sv.todayStr());
    for (let i = 0; i < 7; i++) {
      // Step by calendar day: adding 24 h repeated a day when the clocks went
      // back (review W11).
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      out.push({ date: Sv.dateStr(d), label: i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : Sv.fmtDay(Sv.dateStr(d)) });
    }
    return out;
  }
  function planSheetHtml() {
    const d = planDraft;
    const days = planDays();
    // One row: Now, Today, Tomorrow, Other day (owner, Dec 2026: seven date
    // chips took three rows). A date picked further ahead shows on the last chip.
    const near = days.slice(0, 2), other = !d.now && !near.some((x) => x.date === d.date);
    const dayChips = `<button type="button" data-act="day" data-date="now" aria-pressed="${!!d.now}">Now</button>` + near.map((x) => `<button type="button" data-act="day" data-date="${x.date}" aria-pressed="${!d.now && d.date === x.date}">${esc(x.label)}</button>`).join('') + `<button type="button" data-act="pick-date" aria-pressed="${other}">${other ? esc(Sv.fmtDay(d.date)) : 'Other day'}</button>`;
    const times = [];
    for (let h = 7; h <= 20; h++) for (const m of [0, 15, 30, 45]) times.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    // Today: only times that haven't passed (Bath time) (review W11).
    if (d.date === Sv.todayStr()) {
      const now = M.hm(M.nowDate());
      const left = times.filter((x) => x > now);
      times.length = 0; times.push(...(left.length ? left : ['20:45']));
      if (!times.includes(d.time)) d.time = times[0];
    }
    const timeOpts = times.map((t) => `<option value="${t}"${t === d.time ? ' selected' : ''}>${t}</option>`).join('');
    const meOpt = inBathNow() ? `<option value="me"${d.start?.id === 'me' ? ' selected' : ''}>Where I am</option>` : '';
    const starts = meOpt + M.STARTS.map((s) => `<option value="${s.id}"${d.start?.id === s.id ? ' selected' : ''}>${esc(s.label)}</option>`).join('') + `<option value="pin"${d.start?.id === 'pin' ? ' selected' : ''}>Drop a pin on the map</option><option value="address"${d.start?.id === 'address' ? ' selected' : ''}>Search an address (hotel)</option>`;
    const themes = VISITOR_THEMES.map((t) => `<button type="button" data-act="theme" data-id="${t.id}" aria-pressed="${d.theme === t.id}"><span aria-hidden="true">${t.ic}</span>${esc(t.short)}</button>`).join('');
    return `<div class="sl-head"><h2>Create a walk</h2></div>
      <p class="lbl">When</p><div class="chips" id="planDays">${dayChips}</div>
      <div class="row" style="margin-top:10px">${d.now ? '' : `<div class="grow"><p class="lbl">Start time</p><select id="planTime" aria-label="Start time">${timeOpts}</select></div>`}<div class="grow"><p class="lbl">Start from</p><select id="planStart" aria-label="Start from">${starts}</select></div></div>
      <div id="planAddr" hidden><p class="lbl">Address or hotel</p><div class="row"><input id="planAddrQ" type="search" placeholder="e.g. Royal Hotel, Bath" aria-label="Search an address"><button type="button" class="btn" data-act="addr-go">Search</button></div><div id="planAddrRes" class="sl-res"></div><p class="note">Address search © OpenStreetMap contributors (Nominatim).</p></div>
      <p class="lbl">Route</p><div class="opts" id="planLoop" role="group" aria-label="Route type"><button type="button" data-act="loop" data-loop="0" aria-pressed="${!d.loop}">One way</button><button type="button" data-act="loop" data-loop="1" aria-pressed="${!!d.loop}">Back to start</button></div>
      <p class="lbl">How long</p><div class="opts" id="planLen" role="group" aria-label="How long"><button type="button" data-act="len" data-min="60" aria-pressed="${d.minutes === 60}">1 h</button><button type="button" data-act="len" data-min="120" aria-pressed="${d.minutes === 120}">2 h</button><button type="button" data-act="len" data-min="210" aria-pressed="${d.minutes === 210}">Half day</button></div>
      <p class="lbl">Theme <span class="lbl-hint">(pick one)</span></p><div class="chips" id="planThemes">${themes}</div>
      <p class="lbl">Anything else? <span class="lbl-hint">(optional)</span></p><div class="row plan-extra"><textarea id="planExtra" rows="2" placeholder="For example: step-free please, finish with a glass of wine" aria-label="Anything else for your walk">${esc(d.extra || '')}</textarea><button type="button" class="btn mic" data-act="plan-mic" id="planMic" aria-label="Speak instead of typing"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button></div>
      <div class="row plan-cta" style="margin-top:14px"><button type="button" class="btn pri grow" data-act="plan-show" id="planShow">Show my walk</button></div>
      <p class="note" id="planMsg" role="status" aria-live="polite"></p>`;
  }
  // One planner for now and later (owner, Dec 2026: 'Create your own walk' and
  // 'Plan for another day' were two ways to do one thing).
  function inBathNow() { return !!(M.me && M.dist(M.me, M.START) < 6000); }
  function meStart() { return { id: 'me', label: 'Where you are', lat: M.me.lat, lng: M.me.lng, kind: 'address' }; }
  function openPlanSheet() {
    const today = Sv.todayStr();
    const t0 = Sv.parseDateStr(today);
    const tomorrow = Sv.dateStr(new Date(t0.getFullYear(), t0.getMonth(), t0.getDate() + 1));
    const here = inBathNow();
    planDraft = planDraft || { now: here, date: here ? today : tomorrow, time: '10:00', start: here ? meStart() : { id: 'station', label: 'Bath Spa station', lat: M.START.lat, lng: M.START.lng, kind: 'station' }, loop: true, minutes: 120, theme: store.theme || 'surprise', extra: '' };
    sheetMode = 'plan'; sheetItem = null;
    sheetOpen('plan', planSheetHtml(), 'full', null, true, 'sheet', 'plan');
    bindPlanSheet();
  }
  function bindPlanSheet() {
    const body = $('sheetBody'); if (!body) return;
    body.onclick = async (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (act === 'day') {
        if (b.dataset.date === 'now') { planDraft.now = true; planDraft.date = Sv.todayStr(); if (inBathNow() && planDraft.start?.id !== 'me' && planDraft.start?.kind === 'station') planDraft.start = meStart(); }
        else { planDraft.now = false; planDraft.date = b.dataset.date; }
        refreshPlanSheet(); return;
      }
      if (act === 'plan-mic') { window.AurumVoice?.dictateTo?.($('planExtra'), b); return; }
      if (act === 'pick-date') {
        const td = Sv.parseDateStr(Sv.todayStr());
        const inp = document.createElement('input'); inp.type = 'date'; inp.min = Sv.todayStr(); inp.max = Sv.dateStr(new Date(td.getFullYear(), td.getMonth(), td.getDate() + 60));
        inp.value = planDraft.date; inp.style.cssText = 'position:fixed;left:-999px'; document.body.appendChild(inp);
        inp.addEventListener('change', () => { if (inp.value) { planDraft.now = false; planDraft.date = inp.value; refreshPlanSheet(); } inp.remove(); });
        inp.click(); return;
      }
      if (act === 'loop') { planDraft.loop = b.dataset.loop === '1'; refreshPlanSheet(); return; }
      if (act === 'len') { planDraft.minutes = Number(b.dataset.min) || 120; refreshPlanSheet(); return; }
      if (act === 'theme') { planDraft.theme = b.dataset.id; refreshPlanSheet(); return; }
      if (act === 'addr-go') { await searchPlanAddress(); return; }
      if (act === 'addr-pick') { planDraft.start = { id: 'address', label: b.dataset.label, lat: Number(b.dataset.lat), lng: Number(b.dataset.lng), kind: 'address' }; planDraft.loop = true; refreshPlanSheet(); return; }
      if (act === 'plan-show') { await showPlannedWalk(); return; }
    };
    body.oninput = (e) => { if (e.target.id === 'planExtra') planDraft.extra = e.target.value; };
    body.onchange = (e) => {
      const t = e.target;
      if (t.id === 'planTime') { planDraft.time = t.value; return; }
      if (t.id === 'planStart' && t.value === 'me' && M.me) { planDraft.start = meStart(); planDraft.loop = true; refreshPlanSheet(); return; }
      if (t.id === 'planStart') {
        const id = t.value;
        if (id === 'pin') { closePlanSheet(); banner('Tap the map to drop a pin', 'Then plan your walk from there'); window.__planPin = true; return; }
        if (id === 'address') { const a = $('planAddr'); if (a) a.hidden = false; return; }
        const s = M.startById(id);
        if (s) { planDraft.start = { id: s.id, label: s.label, lat: s.lat, lng: s.lng, kind: s.kind }; planDraft.loop = M.defaultLoop(s); refreshPlanSheet(); }
      }
    };
  }
  function refreshPlanSheet() {
    const ex = $('planExtra'); if (ex && planDraft) planDraft.extra = ex.value;
    if (window.AurumSheet?.isOpen && window.AurumSheet.kind === 'plan') {
      window.AurumSheet.setHtml(planSheetHtml());
      bindPlanSheet();
    }
  }
  function closePlanSheet() { window.AurumSheet?.close('plan'); }
  let lastAddrAt = 0;
  async function searchPlanAddress() {
    const q = ($('planAddrQ')?.value || '').trim();
    if (!q) return;
    const wait = Math.max(0, 1100 - (Date.now() - lastAddrAt));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    lastAddrAt = Date.now();
    // GDPR-SENSITIVE: only that a search happened is logged; the text stays out.
    try { window.AurumTelemetry?.log('plan', { mode: 'ahead', start: 'address', via: 'sheet', search: true }); } catch (e) {}
    const res = $('planAddrRes'); if (res) res.innerHTML = '<div class="sl-hint">Searching…</div>';
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=gb&q=${encodeURIComponent(q + ', Bath')}`, { headers: { 'Accept': 'application/json' } });
      const j = await r.json();
      if (res) res.innerHTML = (j || []).map((x) => `<button type="button" data-act="addr-pick" data-label="${esc(x.display_name.split(',')[0])}" data-lat="${x.lat}" data-lng="${x.lon}">${esc(x.display_name)}</button>`).join('') || '<div class="sl-hint">No addresses found.</div>';
    } catch (e) { if (res) res.innerHTML = '<div class="sl-hint">Address search unavailable — pick a start point instead.</div>'; }
  }
  // "Show my walk": plan the walk from the sheet (Hannah's planner when online,
  // the built-in planner offline), draw it, and open its summary with Save,
  // Share link and Calendar. No call needed.
  let pendingPlan = null;
  const THEME_WORDS = {
    surprise: 'history georgian culture', 'roman-waters': 'roman history', georgian: 'georgian architecture', austen: 'austen georgian',
    famous: 'history culture', hidden: 'history', 'legends-screen': 'culture history', christmas: 'market shops culture',
    halloween: 'history', 'regency-days': 'georgian austen', festivals: 'culture theatre'
  };
  function planAsTrail(d) {
    if (d.now) return { plan: d.start ? { date: null, time: null, start: d.start } : null, loop: !!d.loop };
    return { plan: { date: d.date, time: d.time, start: d.start || null }, loop: !!d.loop };
  }
  async function showPlannedWalk() {
    const d = planDraft; if (!d) return;
    const btn = $('planShow'), msg = $('planMsg');
    if (btn) { btn.disabled = true; btn.textContent = 'Planning your walk…'; }
    const theme = VISITOR_THEMES.find((x) => x.id === d.theme) || VISITOR_THEMES[0];
    const len = d.minutes >= 210 ? 'half a day' : `${Math.round(d.minutes / 60)} hours`.replace(/^1 hours/, '1 hour');
    const extra = String(d.extra || $('planExtra')?.value || '').trim().slice(0, 300);
    const q = `A ${len} walk about ${theme.n.toLowerCase()}, starting from ${d.start?.id === 'me' ? 'where I am now' : d.start?.label || 'Bath Spa station'}${d.loop ? ' and back to the start' : ''}.${extra ? ' ' + extra : ''}`;
    let r = null;
    if (!isOffline()) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 25000);
        const res = await fetch('/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'build', message: q, lang: store.lang || 'en', context: context() }), signal: ctrl.signal
        });
        clearTimeout(timer);
        if (res.ok) {
          const j = await res.json();
          if (j.set_walk && Array.isArray(j.set_walk.stops) && j.set_walk.stops.some((i) => byId[normId(i)])) {
            r = { title: j.set_walk.title || `${theme.short} walk`, intro: j.text || '', stops: j.set_walk.stops.map(normId), br: j.set_walk.br === 'none' ? null : j.set_walk.br, brKind: j.set_walk.br_kind || null, brBand: j.set_walk.br_band || '££', venueId: j.set_walk.venue || null };
          }
        }
      } catch (e) {}
    }
    if (!r) {
      r = local(`${d.minutes} min ${THEME_WORDS[d.theme] || ''} ${extra}`);
      if (d.theme !== 'surprise') r.title = `${theme.short} walk`;
    }
    r.fixed = 0; r.budgetMin = d.minutes; r.source = 'plan';
    Object.assign(r, planAsTrail(d));
    store.theme = d.theme; save(); applyPrefs();
    Sv.logPlan({ mode: d.now ? 'now' : d.date === Sv.todayStr() ? 'today' : 'ahead', daysAhead: d.now ? 0 : Sv.daysAhead(d.date), start: d.start?.id === 'me' ? 'me' : d.start?.kind || 'station', loop: d.loop, via: 'sheet-show' });
    const ok = await M.applyTrail(r, false, { replace: true });
    if (btn) { btn.disabled = false; btn.textContent = 'Show my walk'; }
    if (!ok) { if (msg) msg.textContent = M.lastApplyError || "Couldn't plan that walk. Try a different start or length."; return; }
    // Swap the summary into the open sheet: closing first and reopening at
    // once collides with the pane being torn down, and nothing shows.
    openWalkSummary();
  }
  // Share link, calendar, rename, delete.
  async function shareSavedWalk(w) {
    const url = Sv.shareUrl(w);
    Sv.log('share', { offline: Sv.offlineStatus(w.id).status, sizeKB: Sv.offlineStatus(w.id).sizeKB || 0 });
    try {
      if (navigator.share) { await navigator.share({ title: w.name, text: 'Open this walk in Hannah', url }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); banner('Share link copied', 'Open it on any device to restore this walk'); } catch (e) { banner('Share link', url, { ms: 12000 }); }
  }
  function calendarSavedWalk(w) {
    const stops = (w.stops || []).map((id) => byId[id]).filter(Boolean);
    // The saved walk's own length; the walk on the map only if it is this one
    // (review W10).
    const it = M.itinerary && M.trail && w.id && Sv.getActive() === w.id ? M.itinerary() : null;
    Sv.downloadIcs(w, stops, { minutes: it?.totals.totalMinutes || w.mins || 120 });
    Sv.log('calendar', { offline: Sv.offlineStatus(w.id).status, sizeKB: Sv.offlineStatus(w.id).sizeKB || 0 });
  }
  async function renameSavedWalk(w) {
    const name = window.prompt('Name this walk', w.name || '');
    if (name == null) return;
    const n = String(name).trim().slice(0, 60);
    if (!n) return;
    await Sv.update(w.id, { name: n });
    Sv.log('rename', { offline: Sv.offlineStatus(w.id).status, sizeKB: Sv.offlineStatus(w.id).sizeKB || 0 });
    renderSavedWalks(); renderWelcome();
  }
  async function deleteSavedWalk(w) {
    const ok = await window.AurumDialog.showConfirm({ id: 'delete-saved', title: 'Delete this saved walk?', message: `"${w.name}" and its offline map will be removed from this phone.`, confirmText: 'Delete', cancelText: 'Keep', destructive: true });
    if (!ok) return;
    await Sv.remove(w.id);
    Sv.log('delete', { offline: 'ready', sizeKB: 0 });
    renderSavedWalks(); renderWelcome();
  }
  // Share link on load: /?walk=<base64url JSON>
  async function openSharedWalk() {
    let code = null;
    try { code = new URLSearchParams(location.search).get('walk'); } catch (e) {}
    if (!code) return false;
    // Read the link once: a reload (iOS reloads background tabs) must not
    // import it again and restart the walk (review D1).
    try {
      const u = new URL(location.href);
      u.searchParams.delete('walk');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    } catch (e) {}
    const known = S.map((s) => s.id);
    const dec = Sv.decode(code, known);
    if (!dec || !dec.walk || !dec.walk.stops.length) { banner('That walk link could not be read', 'Ask for the link again'); return false; }
    const w = dec.walk;
    const same = (Sv.all() || []).find((x) => x.name === w.name && JSON.stringify(x.stops) === JSON.stringify(w.stops));
    const saved = same || await Sv.save(w);
    if (dec.dropped.length) banner('Some stops were not recognised', `${dec.dropped.length} stop${dec.dropped.length === 1 ? '' : 's'} dropped from this walk`);
    if (hasWalkInProgress()) {
      const open = await window.AurumDialog?.showConfirm?.({
        id: 'shared-walk', title: 'Open the shared walk?',
        message: `You have a walk in progress. Opening "${saved.name}" ends it. Either way, "${saved.name}" is in Saved walks.`,
        confirmText: 'Open shared walk', cancelText: 'Keep my walk'
      });
      if (!open) { renderWelcome(); return false; }
    }
    Sv.setActive(saved.id);
    await startSavedWalk(saved, { noAsk: true });
    renderWelcome();
    return true;
  }
  // Map pin for "Drop a pin on the map" in the plan sheet.
  M.map?.on('click', (e) => {
    if (!window.__planPin) return;
    window.__planPin = false;
    const lat = e.latlng.lat, lng = e.latlng.lng;
    planDraft = planDraft || { date: Sv.todayStr(), time: '10:00', loop: true, minutes: 120, theme: store.theme || 'surprise' };
    planDraft.start = { id: 'pin', label: 'Dropped pin', lat, lng, kind: 'pin' };
    planDraft.loop = false;
    openPlanSheet();
  });
  // Wire the menu buttons.
  $('menuPlan')?.addEventListener('click', () => { closeModal('menu'); openPlanSheet(); });
  $('menuSaved')?.addEventListener('click', () => { closeModal('menu'); openSavedWalks(); markFromMenu('savedWalks'); });
  // Heart Save button on the walk summary (end card) and preset cards.
  function addSaveButton() {
    const btns = document.querySelector('#walkEnd .btns');
    if (btns && !$('weSave')) {
      const b = document.createElement('button');
      b.className = 'btn'; b.id = 'weSave'; b.textContent = '♥ Save walk';
      b.addEventListener('click', async () => {
        if (b.disabled) return;
        b.disabled = true; b.textContent = 'Saving…';
        const saved = await saveCurrentWalk(M.trail ? {} : { trail: endTrail });
        b.disabled = false;
        if (saved) { b.disabled = true; b.textContent = '♥ Saved'; banner('Saved to Saved walks', 'Find it in the menu'); } else b.textContent = '♥ Save walk';
      });
      btns.insertBefore(b, btns.firstChild);
    }
  }
  addSaveButton();
  // Preset cards: a small heart on each card.
  function addPresetHearts() {
    document.querySelectorAll('#preMenu .walk').forEach((card) => {
      if (card.querySelector('.walk-save')) return;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'walk-save'; b.setAttribute('aria-label', 'Save this walk'); b.textContent = '♡';
      b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const p = PRE.find((x) => x.title === card.dataset.t);
        if (!p || b.disabled) return;
        // Tap again to unsave (owner, Dec 2026: the heart only ever saved, so
        // each tap added another copy). Undo puts them back.
        const mine = Sv.all().filter((x) => x.presetId === p.title);
        if (mine.length) {
          b.disabled = true;
          for (const x of mine) { await Sv.remove(x.id); if (Sv.getActive() === x.id) Sv.setActive(null); }
          b.disabled = false;
          syncPresetHearts(); renderWelcome();
          preMsg(`${p.title} removed from Saved walks.`, async () => { for (const x of mine) await Sv.save(x); syncPresetHearts(); renderWelcome(); preMsg(`${p.title} is back in Saved walks.`); });
          return;
        }
        const w = { name: p.title, presetId: p.title, stops: p.stops.slice(), break: p.br ? { kind: p.br, venueId: null, after: p.brAt != null ? p.brAt : null } : null, start: { label: 'Bath Spa station', lat: M.START.lat, lng: M.START.lng, kind: 'station' }, date: null, time: null, loop: false, needs: getNeeds() };
        const saved = await Sv.save(w);
        Sv.log('favourite', { offline: 'pending', sizeKB: 0 });
        syncPresetHearts(); renderWelcome();
        preMsg(`${p.title} saved. Tap ♥ again to remove it.`);
        Sv.offlinePack(saved, null);
      });
      card.appendChild(b);
    });
    syncPresetHearts();
  }
  // Feedback for the hearts shows on the Popular walks page itself: a banner
  // sits behind the open menu, where it can't be read or tapped.
  let preMsgTimer = 0;
  function preMsg(text, undo) {
    const box = $('preMsg'); if (!box) { banner(text, ''); return; }
    $('preMsgT').textContent = text;
    const u = $('preUndo');
    if (u) { u.hidden = !undo; u.onclick = undo ? () => { u.hidden = true; undo(); } : null; }
    box.hidden = false;
    clearTimeout(preMsgTimer);
    preMsgTimer = setTimeout(() => { box.hidden = true; }, 8000);
  }
  // Each heart shows whether that walk is in Saved walks now.
  function syncPresetHearts() {
    const saved = new Set((Sv.all() || []).map((x) => x.presetId).filter(Boolean));
    document.querySelectorAll('#preMenu .walk').forEach((card) => {
      const b = card.querySelector('.walk-save'); if (!b) return;
      const on = saved.has(card.dataset.t);
      b.textContent = on ? '♥' : '♡';
      b.classList.toggle('on', on);
      b.setAttribute('aria-label', on ? 'Saved. Tap to remove from Saved walks' : 'Save this walk');
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  addPresetHearts();
  // ---- Welcome screen (session 11, Part A) ----
  const FEATURES = { cardCode: false };
  const WELCOME_SHOWN_AT = Date.now();
  function hasWalkInProgress() {
    try {
      const w = JSON.parse(localStorage.getItem('aurum-walk') || 'null');
      if (!w || !Array.isArray(w.stops) || !w.stops.length) return false;
      if (Date.now() - (w.savedAt || 0) > (M.WALK_RESTORE_MS || 8 * 3600 * 1000)) return false;
      if ((w.leg || 0) >= w.stops.length) return false;
      return !!(w.run || w.startedAt || (w.leg || 0) > 0);
    } catch (e) { return false; }
  }
  function welcomeLog(choice) {
    try { window.AurumTelemetry?.log('welcome', { choice, ms: Date.now() - WELCOME_SHOWN_AT }); } catch (e) {}
  }
  function hideWelcome() {
    const sp = $('startPage'); if (sp) sp.hidden = true;
    window.AurumSyncBarColour?.();
    // First visit: one tip, only if the visitor lands on the bare map in Bath
    // (someone planning from home gets the planning banner instead).
    if (!store.onboarded) {
      store.onboarded = true; save();
      setTimeout(() => {
        if (isPlanning() || document.querySelector('.modal.on') || window.AurumSheet?.isOpen || M.trail) return;
        banner('Welcome to Bath', 'Tap ☰ (top left) to choose a walk, tap a pin to learn about a place, or tap the green phone to talk to Hannah');
      }, 600);
    }
  }
  const PHONE_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25a11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.6a1 1 0 0 1-.25 1z"/></svg>';
  function renderWelcome() {
    const cont = hasWalkInProgress();
    const today = todaysSavedWalk();
    const pri = $('startPrimary'), sec = $('startSecondary');
    if (pri) pri.innerHTML = cont ? 'Continue your walk' : today ? `Start today's walk: ${esc(today.name)}${today.time ? ' at ' + esc(today.time) : ''}` : PHONE_SVG + '<span>Call Hannah</span>';
    if (sec) sec.textContent = cont ? 'Call Hannah' : 'Pick a ready-made walk';
    const sv = $('startSaved');
    if (sv) sv.hidden = !(window.AurumSaved?.all?.().length);
    const cc = $('startCardCode'); if (cc) cc.hidden = !FEATURES.cardCode;
    const lg = $('startLang');
    if (lg) { const s = lg.querySelector('span'); if (s) s.textContent = (store.lang || 'en').toUpperCase(); }
  }
  $('startPrimary')?.addEventListener('click', () => {
    const cont = hasWalkInProgress();
    const today = !cont ? todaysSavedWalk() : null;
    welcomeLog(cont ? 'continue' : today ? 'today' : 'call');
    hideWelcome();
    if (cont) { window.AurumUIEnsureGpsExplained?.(); window.AurumCall?.continueWalk?.(); }
    else if (today) startSavedWalk(today);
    else window.AurumCall?.startIntake?.();
  });
  $('startSecondary')?.addEventListener('click', () => {
    const cont = hasWalkInProgress();
    if (cont) { welcomeLog('call'); hideWelcome(); window.AurumCall?.startIntake?.(); }
    else { welcomeLog('walks'); hideWelcome(); openMenu('popular'); }
  });
  $('startSaved')?.addEventListener('click', () => { welcomeLog('saved'); hideWelcome(); openSavedWalks(); });
  $('startMap')?.addEventListener('click', (e) => {
    e.preventDefault();
    welcomeLog('map');
    hideWelcome();
    window.AurumExploreRequested = true;
    window.AurumUIEnsureGpsExplained?.();
  });
  function renderLangSheet() {
    const list = $('langList');
    if (!list) return;
    const cur = store.lang || 'en';
    list.innerHTML = LANGS.map(([id, n]) => `<button type="button" class="lang-row" role="option" data-lang="${id}" aria-selected="${id === cur}"><span>${esc(n)}</span>${id === cur ? '<span class="lang-tick" aria-hidden="true">✓</span>' : ''}</button>`).join('');
  }
  $('startLang')?.addEventListener('click', () => {
    welcomeLog('language');
    renderLangSheet();
    openModal('langSheet');
  });
  $('langX')?.addEventListener('click', () => closeModal('langSheet'));
  $('langSheet')?.addEventListener('click', (e) => { if (e.target.id === 'langSheet') closeModal('langSheet'); });
  $('langList')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b) return;
    store.lang = b.dataset.lang; save(); applyPrefs();
    closeModal('langSheet');
  });
  // 'Plan a walk' opens the planner; 'Pick a ready-made walk' is the button
  // for Popular walks (live review 5: both opened Popular walks).
  $('chipWalk')?.addEventListener('click', () => { welcomeLog('plan'); hideWelcome(); openPlanSheet(); });
  $('chipAsk')?.addEventListener('click', () => { welcomeLog('chat'); hideWelcome(); openChat(); });
  $('chipFood')?.addEventListener('click', () => { welcomeLog('food'); hideWelcome(); openNearby('food'); });

  // ---- Permission explainers (session 11, Part B) ----
  const PERM_CFG = {
    mic: {
      title: 'Hannah needs your microphone',
      text: 'So you can talk to her. Your phone will ask you next.',
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>'
    },
    location: {
      title: 'Hannah needs your location',
      text: "So she can guide you and tell you about what's around you.",
      icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>'
    }
  };
  let permPending = null;
  function permLog(kind, step, result) {
    try { window.AurumTelemetry?.log('perm', { kind, step, result }); } catch (e) {}
  }
  async function permState(kind) {
    try {
      if (navigator.permissions?.query) {
        const st = await navigator.permissions.query({ name: kind === 'mic' ? 'microphone' : 'geolocation' });
        return st.state;
      }
    } catch (e) {}
    try {
      const f = localStorage.getItem('aurum-perm-' + kind);
      if (f === 'granted' || f === 'denied') return f;
    } catch (e) {}
    return 'prompt';
  }
  function permFlag(kind, v) { try { localStorage.setItem('aurum-perm-' + kind, v); } catch (e) {} }
  async function watchPromptResult(kind) {
    for (let i = 0; i < 24; i++) {
      await new Promise((r) => setTimeout(r, 500));
      const st = await permState(kind);
      if (st === 'granted' || st === 'denied') { permFlag(kind, st); permLog(kind, 'prompt', st); return; }
    }
  }
  function showPermExplainer(kind, cb) {
    const cfg = PERM_CFG[kind];
    if (!cfg) { cb?.(); return; }
    permPending = { kind, cb };
    $('permH').textContent = cfg.title;
    $('permT').textContent = cfg.text;
    $('permIcon').innerHTML = cfg.icon;
    openModal('permCard');
  }
  $('permNo')?.addEventListener('click', () => {
    const p = permPending; permPending = null;
    closeModal('permCard');
    if (p) permLog(p.kind, 'explainer', 'notnow');
  });
  $('permGo')?.addEventListener('click', () => {
    const p = permPending; permPending = null;
    closeModal('permCard');
    if (!p) return;
    permLog(p.kind, 'explainer', 'continue');
    permFlag(p.kind, 'asked');
    try { p.cb?.(); } catch (e) {}
    watchPromptResult(p.kind);
  });
  async function ensurePerm(kind, cb) {
    const st = await permState(kind);
    if (st === 'granted' || st === 'denied') { cb?.(); return true; }
    let asked = false;
    try { asked = localStorage.getItem('aurum-perm-' + kind) === 'asked'; } catch (e) {}
    if (asked) { cb?.(); return true; }
    showPermExplainer(kind, cb);
    return false;
  }
  window.AurumPerm = { ensure: ensurePerm, state: permState };

  // ---- PWA install pop-up, Android only (session 11, Part C) ----
  let deferredInstall = null;
  let installShownThisSession = false;
  let installPendingTrigger = null;
  let installRetryTimer = null;
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isTouch = () => !!window.matchMedia?.('(pointer: coarse)').matches;
  function installAsked() { try { return localStorage.getItem('aurum-install-asked') === '1'; } catch (e) { return false; } }
  function installLog(step, trigger, extra) {
    try { window.AurumTelemetry?.log('install', { step, trigger: trigger || null, ...(extra || {}) }); } catch (e) {}
  }
  function syncInstallItem() {
    const b = $('setInstall');
    if (b) b.hidden = !(deferredInstall && !isStandalone());
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    installLog('available', null);
    syncInstallItem();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    installLog('installed', null);
    window.AurumPopup?.close();
    syncInstallItem();
  });
  function canShowInstall() {
    return !!deferredInstall && !isStandalone() && isTouch() && !installAsked() && !installShownThisSession;
  }
  async function doInstall(trigger) {
    const ev = deferredInstall;
    if (!ev) return;
    installLog('accepted', trigger);
    try {
      ev.prompt();
      const choice = await ev.userChoice;
      const outcome = choice?.outcome || 'unknown';
      installLog('outcome', trigger, { outcome });
      if (outcome !== 'accepted') { try { localStorage.setItem('aurum-install-asked', '1'); } catch (e) {} }
    } catch (e) {}
    deferredInstall = null;
    syncInstallItem();
  }
  function showInstallPopup(trigger) {
    if (!canShowInstall()) return false;
    installShownThisSession = true;
    installLog('shown', trigger);
    window.AurumPopup?.open({
      icon: '/img/logo.png',
      title: 'Add Hannah to your home screen?',
      text: 'Opens full screen with her own icon, and pocket mode works best.',
      buttons: [
        { label: 'Continue in browser', onClick: () => { try { localStorage.setItem('aurum-install-asked', '1'); } catch (e) {} installLog('dismissed', trigger); } },
        { label: 'Install', primary: true, onClick: () => doInstall(trigger) }
      ]
    });
    return true;
  }
  function scheduleInstallCheck() {
    if (installRetryTimer) return;
    const wait = Math.max(0, 30000 - (Date.now() - WELCOME_SHOWN_AT));
    installRetryTimer = setTimeout(() => {
      installRetryTimer = null;
      if (!installPendingTrigger || !canShowInstall()) { installPendingTrigger = null; return; }
      const busy = window.AurumPocket?.on || (window.AurumCall?.isActive?.() && window.AurumLive?.state === 'speak') || window.AurumPopup?.isOpen?.();
      if (busy) { installRetryTimer = setTimeout(() => { installRetryTimer = null; scheduleInstallCheck(); }, 5000); return; }
      const tr = installPendingTrigger; installPendingTrigger = null;
      showInstallPopup(tr);
    }, wait);
  }
  function requestInstall(trigger) {
    if (!canShowInstall()) return;
    installPendingTrigger = trigger;
    scheduleInstallCheck();
  }
  $('setInstall')?.addEventListener('click', () => { doInstall('settings'); });
  window.AurumInstall = {
    walkStarted: () => requestInstall('walk'),
    callEnded: () => requestInstall('call'),
    show: showInstallPopup
  };

  // ---- Chatty asides: one short fact between stops (text card; spoken in-call) ----
  let lastAsideAt = 0;
  function asideAboutStop(g) {
    const t = M.trail; if (!t) return false;
    const ids = [t.stops[M.walk.leg - 1], t.stops[M.walk.leg]].filter(Boolean);
    return ids.some((id) => { const s = byId[id]; return s && (g.stop === id || g.title === s.n || (g.lat != null && M.dist(g, s) < 70) || String(g.fact || '').includes(s.n)); });
  }
  function chattyTick() {
    const level = store.chatty || 'occasional';
    if (level === 'off') return;
    if (!M.trail || !M.walk?.run) return; // only during an active walk
    if (window.AurumCall?.isActive?.() && window.AurumLive?.state === 'speak') return; // never while Hannah speaks
    const gap = level === 'chatty' ? 90000 : 210000; // ~90 s / ~3.5 min
    const now = Date.now();
    if (now - lastAsideAt < gap) return;
    const F = window.AurumFacts;
    if (!F?.ready?.()) return;
    const near = F.nearby(M.me, { radiusM: 40, limit: 4, theme: store.theme || 'surprise', heading: M.gpsHeading });
    // Asides are for what lies between stops: not the stop just visited or
    // the next one, whose story the visitor gets on arrival (live review 5).
    const g = near.find((x) => x.confidence === 'high' && x.visible && !asideAboutStop(x));
    if (!g) return;
    lastAsideAt = now;
    F.markTold(g.id);
    const text = `Quick one — ${g.title}: ${g.fact}`;
    if (window.AurumCall?.isActive?.() && window.AurumLive?.connected) {
      window.AurumLive.sendClientContent(`[Aside for the visitor, say it naturally in one breath: ${text}]`);
    } else {
      pushMsg('g', text);
      banner(g.title, g.fact);
    }
  }
  setInterval(chattyTick, 15000);
  // Keep the navigation pill's compass arrow live while walking.
  setInterval(() => { if (M.trail && M.walk?.run) status(); }, 1000);

  // ---- Field diagnostics export (Settings) ----
  // Local-only: copy/download the IndexedDB log as JSONL to paste into the
  // coding agent for analysis. Nothing is uploaded.
  async function refreshDiagCount() {
    const el = $('diagCount');
    if (!el) return;
    try {
      const n = await window.AurumTelemetry?.count?.();
      el.textContent = n != null ? `${n} events stored on this phone` : '';
    } catch (e) {}
  }
  $('diagCopy')?.addEventListener('click', async () => {
    try {
      const text = await window.AurumTelemetry?.exportText?.();
      if (!text) { banner('No diagnostics yet', 'Use the app first, then copy the log'); return; }
      if (text.length > 150000) { banner('Log too long to copy', 'Use Download log instead'); return; }
      await navigator.clipboard.writeText(text);
      banner('Diagnostics copied', 'Last 2 hours — paste it into the coding agent chat');
    } catch (e) {
      banner('Copy failed', 'Try Download instead');
    }
  });
  $('diagDownload')?.addEventListener('click', async () => {
    try {
      const text = await window.AurumTelemetry?.exportText?.();
      if (!text) { banner('No diagnostics yet', 'Use the app first, then download the log'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `hannah-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jsonl`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {}
  });
  $('diagDownloadAll')?.addEventListener('click', async () => {
    try {
      const text = await window.AurumTelemetry?.exportText?.(0);
      if (!text) { banner('No diagnostics yet', 'Use the app first, then download the log'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `hannah-diagnostics-all-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jsonl`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      const r = await window.AurumTelemetry?.exportRange?.();
      const fmt = (iso) => {
        const d = new Date(iso);
        if (isNaN(d)) return '';
        return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      };
      banner('Whole log downloaded', r ? `Log from ${fmt(r.from)} to ${fmt(r.to)}` : 'All stored events');
    } catch (e) {}
  });
  $('diagTrace')?.addEventListener('click', async () => {
    try {
      const text = await window.AurumTelemetry?.exportLastCall?.();
      if (!text) { banner('No call trace yet', 'Make a call with the trace on, then download it'); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = `hannah-call-trace-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jsonl`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {}
  });
  $('diagClear')?.addEventListener('click', async () => {
    try {
      await window.AurumTelemetry?.clearAll?.();
      banner('Diagnostics cleared', 'Stored log deleted from this phone');
      refreshDiagCount();
    } catch (e) {}
  });
  $('openSetMenu')?.addEventListener('click', () => setTimeout(refreshDiagCount, 300));

  // Session 14: POI dogs/indoor flags (blank = unknown; indoor from tags).
  for (const s of S) {
    if (s.dogs === undefined) s.dogs = '';
    if (s.indoor === undefined) s.indoor = (s.t || []).includes('indoor');
  }
  // ---- Start ----
  syncBarColour();
  applyPrefs();
  renderWelcome();
  renderMsgs();
  updateLocLabel();
  // GPS timing (session 11, Part B): never prompt on the welcome screen.
  // Start at once only when location is already granted; otherwise the
  // explainer card appears the first time the map or a walk needs it.
  let gpsStarted = false;
  function ensureGps() {
    if (gpsStarted) return;
    gpsStarted = true;
    M.startGps();
  }
  window.AurumUIEnsureGps = ensureGps;
  window.AurumUIEnsureGpsExplained = async function () {
    if (gpsStarted) return;
    if (window.AurumPerm?.ensure) {
      const go = await window.AurumPerm.ensure('location', () => { ensureGps(); });
      if (!go) return;
    }
    ensureGps();
  };
  if (window.AurumExploreRequested) window.AurumUIEnsureGpsExplained();
  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: 'geolocation' }).then((st) => {
      if (st.state === 'granted') ensureGps();
    }).catch(() => {});
  }
  layout();
  window.AurumTelemetry?.init?.().catch(() => {});
  try { window.AurumTelemetry?.log('milestone', { name: 'app-opened' }); } catch (e) {}
  // No walk selected by default — pick one from the hamburger menu (top left).
  // Full-screen map, no sheet; the pill appears only once a walk is chosen.
  M.drawPins();
  renderTrail();
  updateWalkPill();
  // Restore a saved walk (<8 h old) after reload / app kill (item 2).
  (async () => {
    try {
      await window.AurumVenues?.load?.();
      await Sv.load();
      renderWelcome();
      syncPresetHearts();
      const shared = await openSharedWalk();
      if (shared) { M.drawPins(); return; }
      window.__restoringWalk = true;
      const restored = await M.restoreWalk();
      window.__restoringWalk = false;
      if (restored) {
        // Keep the welcome screen: its primary button becomes "Continue your walk".
        renderWelcome();
        M.drawPins();
      } else if (hasWalkInProgress()) {
        // The stored walk couldn't be restored: don't offer "Continue your
        // walk" onto an empty map (review B4).
        try { localStorage.removeItem('aurum-walk'); } catch (e) {}
        renderWelcome();
      }
    } catch (e) {}
  })();
  // Session 13: planning banner when not in Bath / location off / future day.
  setTimeout(() => { try { planningBanner(); } catch (e) {} }, 2500);
  // No token on app open (review D2): each one is a paid mint, and most
  // visits never call. A token is fetched when a call starts, or ahead of
  // the next stop on a walk (prefetchAhead).
  // Facts layer loads after the map is ready (never blocks start-up); SW caches it offline.
  window.AurumFacts?.load?.().catch(() => {});
  // Practical amenities (toilets, benches, pharmacies…) likewise.
  window.AurumAmenities?.load?.().catch(() => {});
  // Real venues likewise (demo samples only with ?demo=1); redraw pins when ready.
  window.AurumVenues?.load?.().then(() => M.drawPins()).catch(() => {});
  // The first-visit tip shows when the welcome screen closes onto the map
  // (hideWelcome), not behind it at load (live review 5).

  // Service worker (PWA install + offline shell)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
    // New SW took control: reload once quietly if idle, else offer a tap.
    let reloadedForSw = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadedForSw) return;
      reloadedForSw = true;
      const busy = window.AurumCall?.isActive?.() || (M.trail && M.walk?.leg > 0 && M.walk.leg < M.trail.stops.length);
      if (!busy) { location.reload(); return; }
      pendingReload = true;
      banner('Hannah has been updated', 'Tap to refresh');
    });
  }
  const verEl = $('appVer');
  if (verEl) verEl.textContent = 'Version ' + (window.AurumVersion || '?');
})();
