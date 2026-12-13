/* Aurum app — UI, walks, chat, photo, settings. Ported from Sulis demo. */
(function () {
  'use strict';
  const D = window.AURUM_DATA;
  const S = D.S, V = D.V, START = D.START, PRE = D.PRE, EX = D.EX, GX = D.GX, LANGS = D.LANGS, STYLES = D.STYLES;
  const M = window.AurumMap;
  const byId = M.byId;
  const $ = (id) => document.getElementById(id);
  const esc = M.esc, fmt = M.fmt, km = M.km, walkMin = M.walkMin;

  // ---- Settings store ----
  let store = {};
  try { store = JSON.parse(localStorage.getItem('aurum') || '{}'); } catch (e) {}
  function save() { try { localStorage.setItem('aurum', JSON.stringify(store)); } catch (e) {} }
  window.AurumStore = {
    get lang() { return store.lang || 'en'; },
    get style() { return store.style || 'modern'; },
    get size() { return store.size || 'm'; },
    get ring() { return store.ring !== false; }
  };
  const langName = () => (LANGS.find((l) => l[0] === (store.lang || 'en')) || LANGS[0])[1];

  // ---- Keep screen awake while Aurum is open (Wake Lock API) ----
  let wakeLock = null;
  async function keepAwake() {
    if (!('wakeLock' in navigator)) return;
    try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* needs user gesture / low battery */ }
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });
  document.addEventListener('pointerdown', keepAwake, { passive: true });

  // ---- Artwork (same SVG illustrations as demo, themed by CSS vars) ----
  function art(kind) {
    const b = 'var(--brand)', a = 'var(--accent)', g = 'var(--gold)';
    const sky = `<rect width="600" height="180" fill="${b}"/><circle cx="500" cy="52" r="26" fill="${g}" opacity=".9"/><path d="M0 150 C150 120 300 140 600 118 V180 H0z" fill="#ffffff14"/>`;
    const stone = 'light-dark(#e9d9b2,#c9b78f)';
    const k2 = {
      temple: `<path d="M170 78 L300 30 L430 78z" fill="${stone}"/><rect x="170" y="78" width="260" height="10" fill="${stone}"/>${[0,1,2,3,4,5].map((i) => `<rect x="${184 + i * 44}" y="92" width="18" height="70" fill="${stone}"/>`).join('')}<rect x="160" y="162" width="280" height="18" fill="${stone}"/>`,
      abbey: `<rect x="250" y="40" width="100" height="140" fill="${stone}"/><path d="M265 180v-70a35 35 0 0 1 70 0v70z" fill="${b}" opacity=".55"/><rect x="230" y="20" width="16" height="160" fill="${stone}"/><rect x="354" y="20" width="16" height="160" fill="${stone}"/>${[0,1,2,3,4].map((i) => `<rect x="234" y="${36 + i * 26}" width="8" height="4" fill="${a}"/><rect x="358" y="${36 + i * 26}" width="8" height="4" fill="${a}"/>`).join('')}`,
      bridge: `<rect x="80" y="70" width="440" height="60" fill="${stone}"/>${[0,1,2,3,4,5,6,7,8].map((i) => `<rect x="${96 + i * 48}" y="84" width="16" height="22" rx="8" fill="${b}" opacity=".5"/>`).join('')}<path d="M80 130h440v50H80z" fill="${stone}"/><path d="M120 180a60 40 0 0 1 120 0zM240 180a60 40 0 0 1 120 0zM360 180a60 40 0 0 1 120 0z" fill="${a}"/><rect x="0" y="168" width="600" height="12" fill="${a}"/>`,
      terrace: `<path d="M20 180 V70 Q300 40 580 70 V180z" fill="${stone}"/>${[...Array(11)].map((_, i) => `<rect x="${44 + i * 50}" y="86" width="16" height="26" fill="${b}" opacity=".55"/><rect x="${44 + i * 50}" y="128" width="16" height="26" fill="${b}" opacity=".55"/><rect x="${66 + i * 50}" y="80" width="6" height="100" fill="#ffffff55"/>`).join('')}`,
      park: `<rect x="0" y="130" width="600" height="50" fill="${a}"/><circle cx="140" cy="110" r="44" fill="${a}"/><circle cx="200" cy="95" r="36" fill="${a}" opacity=".85"/><rect x="136" y="120" width="8" height="30" fill="${stone}"/><path d="M320 132 V96 Q440 76 560 96 V132z" fill="${stone}"/>`,
      venue: `<rect x="210" y="56" width="180" height="124" rx="6" fill="${stone}"/><path d="M200 56h200l-14-26H214z" fill="${g}"/>${[0,1,2,3,4].map((i) => `<path d="M${214 + i * 37} 56q18 20 37 0" fill="${i % 2 ? '#fff' : g}"/>`).join('')}<rect x="236" y="96" width="56" height="84" fill="${b}" opacity=".6"/><rect x="308" y="96" width="60" height="44" fill="${b}" opacity=".6"/>`
    };
    return `<svg viewBox="0 0 600 180" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${sky}${k2[kind] || k2.terrace}</svg>`;
  }

  // ---- Modals / sheet ----
  function openModal(id) { $(id).classList.add('on'); }
  function closeModal(id) {
    $(id).classList.remove('on');
    if (id === 'story') window.AurumVoice?.stopSpeaking();
  }
  $('story')?.addEventListener('click', (e) => { if (e.target.id === 'story') closeModal('story'); });
  $('settings')?.addEventListener('click', (e) => { if (e.target.id === 'settings') closeModal('settings'); });
  $('sX')?.addEventListener('click', () => closeModal('story'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeModal('story'); closeModal('settings'); if (window.AurumCall?.isActive?.()) window.AurumCall.minimise(); }
  });

  const sheet = $('sheet');
  function expand() { sheet.classList.add('full'); }
  function collapse() { sheet.classList.remove('full'); $('scroller').scrollTop = 0; }
  $('grab')?.addEventListener('click', () => (sheet.classList.contains('full') ? collapse() : expand()));
  let sy = null;
  $('grab')?.addEventListener('touchstart', (e) => { sy = e.touches[0].clientY; }, { passive: true });
  $('grab')?.addEventListener('touchend', (e) => {
    if (sy == null) return;
    const d = e.changedTouches[0].clientY - sy;
    if (d < -30) expand(); else if (d > 30) collapse();
    sy = null;
  });
  function tab(w) {
    for (const x of ['T', 'G']) { $('tab' + x).setAttribute('aria-selected', x === w); $('pane' + x).hidden = x !== w; }
    if (w === 'G') beginConversation(); // capture position once when chat opens
  }
  $('tabT')?.addEventListener('click', () => tab('T'));
  $('tabG')?.addEventListener('click', () => { tab('G'); expand(); });
  $('q')?.addEventListener('focus', expand);
  $('gin')?.addEventListener('focus', expand);

  // ---- Banner / status ----
  let bt;
  function banner(a, b) {
    $('banT').textContent = a; $('banS').textContent = b;
    $('banner').classList.add('on');
    clearTimeout(bt); bt = setTimeout(() => $('banner').classList.remove('on'), 3800);
  }
  $('banner')?.addEventListener('click', () => {
    $('banner').classList.remove('on');
    if (M.trail && M.walk.leg > 0) openStop(byId[M.trail.stops[M.walk.leg - 1]], !M.walk.run);
  });

  const IC = {
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9" r="2.5"/></svg>',
    walk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="13" cy="4" r="2"/><path d="M10 21l2-6-3-3 1-5 4 3 3 1M9 12l-3 2"/></svg>',
    acc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="4" r="2"/><path d="M12 7v6h5l2 6M12 10H8M9 14a5 5 0 1 0 6 6"/></svg>'
  };

  // Floating walk pill: shown only once a walk is selected.
  function updateWalkPill() {
    const pill = $('walkPill'); if (!pill) return;
    const t = M.trail;
    pill.hidden = !t;
    if (!t) return;
    const fin = M.walk.leg >= t.stops.length;
    const playBtn = $('pillPlay');
    if (playBtn) {
      playBtn.querySelector('span').textContent = fin ? 'Again' : M.walk.run ? 'Pause' : (M.walk.leg > 0 || M.walk.d > 0) ? 'Resume' : 'Start';
      playBtn.querySelector('svg').innerHTML = M.walk.run ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
    }
  }

  function renderTrail() {
    const t = M.trail;
    const noWalk = $('noWalk'), chrome = $('walkChrome');
    if (noWalk) noWalk.hidden = !!t;
    if (chrome) chrome.hidden = !t;
    const wb = $('walkbtn'); if (wb) wb.hidden = !!t; // pill is the single Start/Pause control
    if (sheet) sheet.classList.toggle('peek', !t);
    if (!t) { updateWalkPill(); return; }
    updateWalkPill();
    $('tTitle').textContent = t.title;
    $('tMeta').innerHTML = `<span>${IC.clock}${fmt(t.mins)}</span><span>${IC.pin}${t.stops.length} stops</span><span>${IC.walk}${km(t.len)}</span>${t.sf ? `<span>${IC.acc}Step-free at street level</span>` : ''}`;
    let h = '';
    t.stops.forEach((id, i) => {
      const s = byId[id];
      h += `<li data-s="${id}" class="${i < M.walk.leg ? 'done' : ''}"><span class="n">${i + 1}</span><span class="t">${esc(s.n)}<span class="s">${esc(s.t.filter((x) => x !== 'indoor').slice(0, 2).map((x) => x[0].toUpperCase() + x.slice(1)).join(' · '))}</span></span><span class="m">${Math.max(1, Math.round(walkMin(t.legs[i].len)))} min walk</span></li>`;
      if (t.venue && i === t.brAfter) h += `<li data-v="${t.venue.id}" class="brk"><span class="n">${t.venue.k === 'wine' ? 'W' : t.venue.k === 'coffee' ? 'C' : 'F'}</span><span class="t">${esc(t.venue.n)}<span class="s">Sponsored · sample venue</span></span><span class="m">Break</span></li>`;
    });
    $('stops').innerHTML = h;
    document.querySelectorAll('.walk').forEach((b) => b.classList.toggle('cur', b.dataset.t === t.title));
    status();
  }

  function status() {
    updateWalkPill();
    const t = M.trail; if (!t) return;
    const st = $('status'), fin = M.walk.leg >= t.stops.length;
    const started = M.walk.run || M.walk.leg > 0 || M.walk.d > 0;
    $('walkbtn').querySelector('span').textContent = fin ? 'Walk again' : M.walk.run ? 'Pause' : started ? 'Resume walk' : 'Start walk';
    $('walkbtn').querySelector('svg').innerHTML = M.walk.run ? '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>' : '<path d="M8 5v14l11-7z"/>';
    if (!started) { st.hidden = true; return; }
    st.hidden = false;
    const prog = `<div class="prog">${t.stops.map((_, i) => `<i class="${i < M.walk.leg ? 'on' : ''}"></i>`).join('')}</div>`;
    if (fin) { st.innerHTML = `<div class="k">Walk complete</div><div class="n">Well walked!</div>${prog}`; return; }
    const nx = byId[t.stops[M.walk.leg]], L = t.legs[M.walk.leg], left = Math.max(0, L.len - M.walk.d);
    st.innerHTML = `<div class="k">Next stop · ${M.walk.leg + 1} of ${t.stops.length}</div><div class="n">${esc(nx.n)}</div><div class="d">${km(left)} · ${Math.max(1, Math.round(walkMin(left)))} min walk${M.walk.run ? '' : ' · paused'}</div>${prog}`;
  }

  $('stops')?.addEventListener('click', (e) => {
    const li = e.target.closest('li'); if (!li) return;
    if (li.dataset.s) openStop(byId[li.dataset.s], false);
    else if (M.trail?.venue) openVenue(M.trail.venue, false);
  });
  $('walkbtn')?.addEventListener('click', () => M.toggleWalk());

  function arrive(i) {
    const s = byId[M.trail.stops[i]];
    M.pendingBreak = !!(M.trail.venue && i === M.trail.brAfter);
    renderTrail();
    if (window.AurumCall?.isActive?.()) { window.AurumCall.arrivalInCall(s); return; }
    if (store.ring !== false) { setTimeout(() => window.AurumCall.incomingCall(s), 500); return; }
    try { navigator.vibrate && navigator.vibrate([120, 60, 120]); } catch (e) {}
    banner(`You've arrived at ${s.n}`, 'Tap to hear its story');
    setTimeout(() => openStop(s, true), 900);
  }

  // ---- Story / venue cards ----
  let sheetItem = null, sheetMode = null;
  const trCache = {};
  function setHero(kind, stop) {
    const h = $('sArt');
    [...h.querySelectorAll('svg[aria-hidden], img')].forEach((s) => s.remove());
    const oldCredit = h.querySelector('.img-credit');
    if (oldCredit) oldCredit.remove();
    if (stop && stop.img) {
      const img = document.createElement('img');
      img.src = stop.img;
      img.alt = stop.n + ', Bath';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block';
      img.onerror = () => { img.remove(); h.insertAdjacentHTML('afterbegin', art(kind)); };
      h.insertAdjacentHTML('afterbegin', '');
      h.prepend(img);
      if (stop.imgCredit) {
        const c = document.createElement('div');
        c.className = 'img-credit';
        c.textContent = 'Photo: ' + stop.imgCredit + ' · Wikimedia Commons';
        c.style.cssText = 'position:absolute;left:8px;bottom:6px;font-size:10px;color:#fff;background:#0009;padding:2px 7px;border-radius:6px;max-width:90%';
        h.appendChild(c);
      }
    } else {
      h.insertAdjacentHTML('afterbegin', art(kind));
    }
  }
  async function showStoryText(s) {
    $('sB').textContent = s.s; $('sTr').hidden = true;
    const lg = store.lang || 'en'; if (lg === 'en') return;
    const key = lg + s.id;
    if (trCache[key]) { $('sB').textContent = trCache[key]; return; }
    $('sTr').hidden = false;
    try {
      const r = await fetch('/api/translate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: s.s, lang: lg, name: s.n })
      });
      if (r.ok) {
        const j = await r.json();
        if (j.text) { trCache[key] = j.text; if (sheetItem === s) $('sB').textContent = j.text; }
      }
    } catch (e) {}
    $('sTr').hidden = true;
  }
  function openStop(s, walking) {
    sheetMode = 'stop'; sheetItem = s; setHero(s.a, s);
    const i = M.trail ? M.trail.stops.indexOf(s.id) : -1;
    $('sK').className = 'kick';
    $('sK').textContent = i >= 0 ? `Stop ${i + 1} of ${M.trail.stops.length}${walking ? ' · You are here' : ''}` : 'Landmark nearby';
    $('sH').textContent = s.n; showStoryText(s);
    $('sTalk').hidden = false;
    const go = $('sGo');
    if (walking) { go.hidden = false; go.textContent = M.pendingBreak ? 'Time for a break?' : M.walk.leg >= M.trail.stops.length ? 'Finish walk' : 'Continue walk'; }
    else if (i < 0) { go.hidden = false; go.textContent = 'Add to my walk'; }
    else go.hidden = true;
    go.dataset.mode = walking ? 'walk' : i < 0 ? 'add' : '';
    openModal('story');
  }
  function openVenue(v, walking) {
    sheetMode = 'venue'; sheetItem = v; setHero('venue');
    const label = { wine: 'Wine bar', coffee: 'Café', food: 'Restaurant' }[v.k];
    $('sK').className = 'kick sp'; $('sK').textContent = `Sponsored · ${label}`;
    $('sH').textContent = v.n; $('sTr').hidden = true;
    $('sB').textContent = v.d + '\n\nThis is a made-up sample venue for the demo. In the live app, paid listings appear here and are always clearly labelled.';
    $('sTalk').hidden = true;
    const go = $('sGo'); go.hidden = !walking; go.dataset.mode = walking ? 'walk' : '';
    go.textContent = M.walk.leg >= M.trail.stops.length ? 'Finish walk' : 'Continue walk';
    openModal('story');
  }
  $('sGo')?.addEventListener('click', async () => {
    const mode = $('sGo').dataset.mode;
    if (mode === 'add') {
      const s = sheetItem;
      await M.applyTrail({ title: M.trail.title, stops: [...M.trail.stops, s.id], br: M.trail.venue ? M.trail.venue.k : null });
      banner(`${s.n} added`, 'Your walk has been re-planned');
      return;
    }
    if (sheetMode === 'stop' && M.pendingBreak) { M.pendingBreak = false; openVenue(M.trail.venue, true); return; }
    closeModal('story');
    if (M.walk.leg >= M.trail.stops.length) { banner('Walk complete', 'Thank you for walking with Aurum'); status(); M.fitTrail(); return; }
    M.continueWalk();
  });
  // Single action on attraction cards: talk to the guide about this place.
  // Opens the voice call, greets ("Hey there…") and tells the story — interruptible.
  $('sTalk')?.addEventListener('click', () => {
    const s = sheetItem;
    closeModal('story');
    if (sheetMode === 'stop' && s) window.AurumCall.talkAbout(s);
    else window.AurumCall.startCall();
  });

  // ---- Walk builder (AI via /api/chat, offline keyword fallback) ----
  const KW = [[/roman|ancient|medieval|abbey|church|history|historic/, 'history'], [/georgian|crescent|regency/, 'georgian'], [/architect|building/, 'architecture'], [/austen|jane|book|novel|literat/, 'austen'], [/park|garden|green|outdoor|picnic/, 'outdoor'], [/kid|child|family/, 'family'], [/science|star|space|astronom|planet/, 'science'], [/shop|indie|independent|market|vintage|maker/, 'shops'], [/spa|relax|chill|swim|slow/, 'relax'], [/theatre|museum|gallery|art|culture/, 'culture'], [/rain|indoor|wet/, 'indoor']];
  function local(q) {
    q = q.toLowerCase(); let mins = 90;
    const h = q.match(/(\d+(?:\.\d+)?)\s*(?:h\b|hr|hour)/), m = q.match(/(\d+)\s*min/);
    if (h) mins = parseFloat(h[1]) * 60; else if (m) mins = +m[1];
    else if (/half.?day/.test(q)) mins = 210; else if (/two hours/.test(q)) mins = 120;
    else if (/three hours/.test(q)) mins = 180; else if (/an hour|one hour/.test(q)) mins = 60;
    const sf = /pushchair|buggy|pram|wheelchair|step.?free|accessib|mobility|walking stick/.test(q);
    const tags = KW.filter(([r]) => r.test(q)).map(([, t]) => t);
    const br = /wine|drink|pub|beer|cocktail|cider/.test(q) ? 'wine' : /coffee|cake|tea\b|caf/.test(q) ? 'coffee' : /lunch|eat|food|dinner|brunch|hungry/.test(q) ? 'food' : null;
    const pool = S.filter((s) => !(sf && s.sf === false)).map((s) => ({ s, sc: s.t.filter((t) => tags.includes(t)).length }));
    pool.sort((a, b) => b.sc - a.sc || a.s.p - b.s.p);
    const n = Math.max(3, Math.min(8, Math.round((mins - (br ? 30 : 0)) / 17)));
    const T = { history: 'History', georgian: 'Georgian', architecture: 'Architecture', austen: 'Austen', outdoor: 'Green', family: 'Family', science: 'Science', shops: 'Shopping', relax: 'Relaxed', culture: 'Culture', indoor: 'Rainy day' };
    return { title: tags.length ? `${T[tags[0]]} walk` : 'Bath highlights', intro: '', stops: pool.slice(0, n).map((x) => x.s.id), br };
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
    try {
      const res = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'build', message: q, lang: store.lang || 'en' })
      });
      if (res.ok) {
        const j = await res.json();
        if (j.set_walk && Array.isArray(j.set_walk.stops) && j.set_walk.stops.some((i) => byId[i])) {
          r = { title: j.set_walk.title, intro: j.text || '', stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br };
        }
      }
    } catch (e) {}
    if (!r) r = local(q);
    r.fixed = 0;
    await M.applyTrail(r);
    if (msgEl) msgEl.textContent = r.intro || 'Your walk is ready. Press Start when you are.';
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = 'Create my walk'; }
    if (fromMenu) closeModal('menu');
    collapse();
  }
  $('build')?.addEventListener('click', () => build($('q').value, false));
  $('buildMenu')?.addEventListener('click', () => build($('qMenu').value, true));
  const exHtml = EX.map((x) => `<button type="button">${esc(x)}</button>`).join('');
  if ($('ex')) $('ex').innerHTML = exHtml;
  if ($('exMenu')) $('exMenu').innerHTML = exHtml;
  $('ex')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $('q').value = b.textContent; build(b.textContent, false); });
  $('exMenu')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; $('qMenu').value = b.textContent; build(b.textContent, true); });
  const preHtml = PRE.map((p) => {
    const first = byId[p.stops[0]];
    const artHtml = first && first.img
      ? `<img src="${esc(first.img)}" alt="${esc(first.n)}" loading="lazy" data-fallback="${esc(p.a)}">`
      : art(p.a);
    return `<button class="walk" data-t="${esc(p.title)}"><span class="art">${artHtml}</span><span class="tx"><b>${esc(p.title)}</b><span>${esc(p.d)} · ${p.stops.length} stops</span></span></button>`;
  }).join('');
  // Photo failed to load on a walk card -> swap in the themed illustration
  document.querySelectorAll('.walk .art img[data-fallback]').forEach((img) => {
    img.addEventListener('error', () => { img.outerHTML = art(img.dataset.fallback); });
  });
  if ($('pre')) $('pre').innerHTML = preHtml;
  if ($('preMenu')) $('preMenu').innerHTML = preHtml;
  async function pickPreset(title) {
    await M.applyTrail(PRE.find((p) => p.title === title));
    closeModal('menu');
    collapse();
  }
  $('pre')?.addEventListener('click', (e) => { const b = e.target.closest('.walk'); if (!b) return; pickPreset(b.dataset.t); });
  $('preMenu')?.addEventListener('click', (e) => { const b = e.target.closest('.walk'); if (!b) return; pickPreset(b.dataset.t); });

  // ---- Hamburger menu + walk pill + walk details ----
  $('menuBtn')?.addEventListener('click', () => openModal('menu'));
  $('menuX')?.addEventListener('click', () => closeModal('menu'));
  $('menu')?.addEventListener('click', (e) => { if (e.target.id === 'menu') closeModal('menu'); });
  $('micQMenu')?.addEventListener('click', () => window.AurumVoice.dictateTo($('qMenu'), $('micQMenu')));
  $('pillTalk')?.addEventListener('click', () => window.AurumCall?.startCall());
  $('pillPlay')?.addEventListener('click', () => M.toggleWalk());
  $('pillStop')?.addEventListener('click', () => M.stopWalk());
  $('pillInfo')?.addEventListener('click', () => {
    const t = M.trail; if (!t) return;
    $('wiTitle').textContent = t.title;
    $('wiMeta').innerHTML = `<span>${IC.clock}${fmt(t.mins)}</span><span>${IC.pin}${t.stops.length} stops</span><span>${IC.walk}${km(t.len)}</span>${t.sf ? `<span>${IC.acc}Step-free at street level</span>` : ''}`;
    let h = '';
    t.stops.forEach((id, i) => {
      const s = byId[id];
      h += `<li data-s="${id}" class="${i < M.walk.leg ? 'done' : ''}"><span class="n">${i + 1}</span><span class="t">${esc(s.n)}<span class="s">${esc(s.t.filter((x) => x !== 'indoor').slice(0, 2).map((x) => x[0].toUpperCase() + x.slice(1)).join(' · '))}</span></span><span class="m">${Math.max(1, Math.round(walkMin(t.legs[i].len)))} min walk</span></li>`;
      if (t.venue && i === t.brAfter) h += `<li data-v="${t.venue.id}" class="brk"><span class="n">${t.venue.k === 'wine' ? 'W' : t.venue.k === 'coffee' ? 'C' : 'F'}</span><span class="t">${esc(t.venue.n)}<span class="s">Sponsored · sample venue</span></span><span class="m">Break</span></li>`;
    });
    $('wiStops').innerHTML = h;
    openModal('walkInfo');
  });
  $('wiX')?.addEventListener('click', () => closeModal('walkInfo'));
  $('walkInfo')?.addEventListener('click', (e) => { if (e.target.id === 'walkInfo') closeModal('walkInfo'); });
  $('wiStops')?.addEventListener('click', (e) => {
    const li = e.target.closest('li'); if (!li) return;
    closeModal('walkInfo');
    if (li.dataset.s) openStop(byId[li.dataset.s], false);
    else if (M.trail?.venue) openVenue(M.trail.venue, false);
  });

  // ---- Single persistent guide memory (calls + chat + photos share one context) ----
  const GREETING = { r: 'g', t: "Good day, and welcome to Bath. I'm Aurum, your guide. Ask me about anything you see, or tell me what kind of walk you'd like and I'll plan it for you." };
  let msgs = [];
  try {
    const saved = JSON.parse(localStorage.getItem('aurum-memory') || 'null');
    msgs = Array.isArray(saved) && saved.length ? saved : [{ ...GREETING }];
  } catch (e) { msgs = [{ ...GREETING }]; }
  function saveMemory() {
    try {
      const trimmed = msgs.slice(-60).map((m) => ({ r: m.r, t: m.t })); // photos not stored (size)
      localStorage.setItem('aurum-memory', JSON.stringify(trimmed));
    } catch (e) {}
  }
  function renderMsgs() {
    $('msgs').innerHTML = msgs.map((m) => `<div class="m ${m.r}"><span class="av">A</span><div class="ph">${m.img ? `<img src="${esc(m.img)}" alt="Your photo">` : ''}<p>${esc(m.t)}</p></div></div>`).join('');
    if (!$('paneG').hidden) { const sc = $('scroller'); sc.scrollTop = sc.scrollHeight; }
  }
  function pushMsg(r, t, img) { msgs.push({ r, t, img }); saveMemory(); renderMsgs(); return msgs.length - 1; }
  function setMsg(i, t) { if (msgs[i]) { msgs[i].t = t; saveMemory(); renderMsgs(); } }
  function recentHistory(n) { return msgs.slice(-n).map((m) => ({ r: m.r, t: m.img ? '[sent a photo] ' + m.t : m.t })); }
  function clearMemory() {
    msgs = [{ ...GREETING }];
    convoContext = null;
    try { localStorage.removeItem('aurum-memory'); } catch (e) {}
    saveMemory(); renderMsgs();
    banner('Guide memory cleared', 'Aurum has forgotten this conversation');
  }
  $('clearMemory')?.addEventListener('click', clearMemory);
  function nearestPlaces() {
    const here = M.me;
    const ls = S.map((s) => ({ n: s.n, d: M.dist(here, s) })).sort((a, b) => a.d - b.d).slice(0, 4)
      .map((x) => `${x.n} (${Math.round(x.d)} m away)`).join(', ');
    const vs = V.map((v) => ({ n: v.n, d: M.dist(here, v) })).sort((a, b) => a.d - b.d).slice(0, 2)
      .map((x) => `${x.n} (${Math.round(x.d)} m)`).join(', ');
    return { ls, vs };
  }
  function updateLocLabel() {
    const el = $('locLabel'); if (!el) return;
    if (!M.gpsFixed) { el.textContent = '📍 Locating you… (allow Location for accurate answers)'; return; }
    const near = S.map((s) => ({ n: s.n, d: M.dist(M.me, s) })).sort((a, b) => a.d - b.d);
    const acc = M.gpsAccuracy != null ? ` · GPS ±${Math.round(M.gpsAccuracy)} m` : '';
    if (near[0] && near[0].d <= 500) {
      el.textContent = `📍 You are near: ${near.slice(0, 3).map((x) => `${x.n} (${Math.round(x.d)} m away)`).join(', ')}${acc}`;
    } else {
      el.textContent = `📍 You're outside central Bath — nearest landmark ${near[0].n} is ${Math.round(near[0].d)} m away${acc}`;
    }
  }
  function context() {
    const { ls, vs } = nearestPlaces();
    const pos = M.gpsFixed
      ? `Visitor's LIVE GPS position: ${M.me.lat.toFixed(5)}, ${M.me.lng.toFixed(5)} (accuracy ±${M.gpsAccuracy != null ? Math.round(M.gpsAccuracy) : '?'} m). Nearest landmarks: ${ls}. Nearest sample venues: ${vs}. Use this position to answer where the visitor is and what is nearby — do not assume they are at the walk start.`
      : `Visitor position unknown (GPS not yet fixed; last known ${M.me.lat.toFixed(5)}, ${M.me.lng.toFixed(5)}). Nearest landmarks to last known position: ${ls}.`;
    if (!M.trail) return `No walk selected. ${pos}`;
    const nx = M.walk.leg < M.trail.stops.length ? byId[M.trail.stops[M.walk.leg]].n : 'none (walk finished)';
    const last = M.walk.leg ? byId[M.trail.stops[M.walk.leg - 1]].n : 'Bath Spa station';
    return `Current walk "${M.trail.title}": ${M.trail.stops.map((i) => byId[i].n).join(' → ')}. The visitor is at or just left: ${last}. Next stop: ${nx}. ${pos}`;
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
  function offline(q) {
    const s = S.find((s) => q.toLowerCase().includes(s.n.toLowerCase().replace(/^the /, '')));
    if (s) return s.s;
    if (/walk|trail|route|plan/i.test(q)) {
      M.applyTrail(local(q));
      return `I've put "${M.trail.title}" on the map: ${M.trail.stops.map((i) => byId[i].n).join(', ')}.`;
    }
    if (/look for|here|next/i.test(q) && M.trail && M.walk.leg > 0) return byId[M.trail.stops[M.walk.leg - 1]].s;
    return "My live answers aren't available right now, but I can tell you the story of any landmark. Try asking about one by name, or ask me to plan a walk.";
  }

  let busy = false;
  async function ask(q) {
    q = q.trim(); if (!q || busy) return; busy = true;
    pushMsg('u', q);
    const idx = pushMsg('g', '…');
    let text = '';
    try {
      const ctx = await freshContext();
      const r = await fetch('/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'chat', message: q, lang: store.lang || 'en', context: ctx, history: recentHistory(20) })
      });
      if (r.ok) {
        const j = await r.json();
        text = j.text || '';
        if (j.set_walk) await M.applyTrail({ title: j.set_walk.title, stops: j.set_walk.stops, br: j.set_walk.br === 'none' ? null : j.set_walk.br }, true);
      }
    } catch (e) {}
    if (!text) text = offline(q);
    setMsg(idx, text);
    busy = false;
  }
  $('gform')?.addEventListener('submit', (e) => { e.preventDefault(); const v = $('gin').value; $('gin').value = ''; ask(v); });
  $('gx').innerHTML = GX.map((x) => `<button type="button">${esc(x)}</button>`).join('');
  $('gx')?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.textContent === 'Take a photo and ask') { $('photo').click(); return; }
    ask(b.textContent);
  });

  // ---- Photo ----
  function shrink(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file); const im = new Image();
      im.onload = () => {
        const m = 1024, sc = Math.min(1, m / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * sc); c.height = Math.round(im.height * sc);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        URL.revokeObjectURL(u);
        c.toBlob((b) => (b ? res(b) : rej(new Error('no image'))), 'image/jpeg', 0.82);
      };
      im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('bad image')); };
      im.src = u;
    });
  }
  function nearHere() {
    const here = M.me;
    const ls = S.map((s) => ({ n: s.n, d: M.dist(here, s) })).sort((a, b) => a.d - b.d).slice(0, 4).map((x) => `${x.n} (${Math.round(x.d)} m)`).join(', ');
    const vs = V.map((v) => ({ v, d: M.dist(here, v) })).sort((a, b) => a.d - b.d).slice(0, 3).map((x) => `${x.v.n}, ${x.v.k} (${Math.round(x.d)} m)`).join(', ');
    return `The visitor's position is near: ${ls}. Nearby sample partner venues: ${vs}.`;
  }
  async function askPhoto(file) {
    if (!file || busy) return;
    const inCall = window.AurumCall?.isActive?.();
    if (!inCall) { tab('G'); expand(); }
    let blob;
    try { blob = await shrink(file); } catch (e) { pushMsg('g', "Sorry, I couldn't open that picture. Could you try another one?"); return; }
    const q = $('gin').value.trim(); $('gin').value = '';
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
  $('locToggle')?.addEventListener('click', () => {
    const locked = M.toggleLock();
    $('locToggle').setAttribute('aria-pressed', String(locked));
    $('locToggle').setAttribute('aria-label', locked ? 'Unlock map (free pan)' : 'Lock map to my location');
  });
  $('camG')?.addEventListener('click', () => $('photo').click());
  $('tPhoto')?.addEventListener('click', () => $('photo').click());

  // ---- Mic buttons (chat / walk builder) ----
  $('micQ')?.addEventListener('click', () => window.AurumVoice.dictateTo($('q'), $('micQ')));
  $('micG')?.addEventListener('click', () => window.AurumVoice.dictateTo($('gin'), $('micG')));

  // ---- Settings ----
  function applyPrefs() {
    document.documentElement.dataset.style = store.style || 'modern';
    document.documentElement.style.setProperty('--fs', ({ s: '17px', m: '19px', l: '21.5px' })[store.size || 'm']);
    $('styles').querySelectorAll('.sty').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === (store.style || 'modern')));
    $('sizes').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === (store.size || 'm')));
    $('lang').value = store.lang || 'en';
    $('ringOpt').querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', (b.dataset.id === 'on') === (store.ring !== false)));
    window.AurumVoice?.setLang(store.lang || 'en');
  }
  $('styles').innerHTML = STYLES.map((s) => `<button class="sty" data-id="${s.id}"><span class="sw" style="background:${s.c[0]}">${s.c.slice(1).map((c) => `<i style="background:${c}"></i>`).join('')}<span class="aa" style="font-family:${s.f}">Aa</span></span><span class="tx"><b>${s.n}</b><span>${s.d}</span></span></button>`).join('');
  $('styles')?.addEventListener('click', (e) => { const b = e.target.closest('.sty'); if (!b) return; store.style = b.dataset.id; save(); applyPrefs(); M.drawRoute(); });
  $('sizes').innerHTML = [['s', 'Standard'], ['m', 'Large'], ['l', 'Extra large']].map(([id, n]) => `<button data-id="${id}">${n}</button>`).join('');
  $('sizes')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.size = b.dataset.id; save(); applyPrefs(); });
  $('ringOpt').innerHTML = '<button data-id="on">Yes, call me</button><button data-id="off">No, just show it</button>';
  $('ringOpt')?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; store.ring = b.dataset.id === 'on'; save(); applyPrefs(); });
  $('lang').innerHTML = LANGS.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
  $('lang')?.addEventListener('change', () => { store.lang = $('lang').value; save(); applyPrefs(); });
  $('openSet')?.addEventListener('click', () => openModal('settings'));
  $('setX')?.addEventListener('click', () => closeModal('settings'));

  // ---- Layout: position FABs above sheet peek ----
  function layout() {
    const pk = innerWidth < 900 ? (parseFloat(getComputedStyle(sheet).getPropertyValue('--peek')) || 300) : 0;
    $('attrib').style.bottom = (pk ? pk + 6 : 8) + 'px';
    $('fabs').style.bottom = (pk ? pk + 30 : 24) + 'px';
    M.map.invalidateSize();
  }
  new ResizeObserver(layout).observe($('mapwrap'));

  // ---- Expose for map.js / call.js ----
  window.AurumUI = {
    openModal, closeModal, openStop, openVenue, renderTrail, status, arrive, banner,
    expand, collapse, tab, pushMsg, setMsg, recentHistory, context, freshContext, beginConversation, offline, trCache,
    ask, build, local, updateLocLabel
  };

  // ---- PWA install prompt (ask on open) ----
  let deferredInstall = null;
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    if (!isStandalone && !store.installDismissed) $('installBar').hidden = false;
  });
  $('installYes')?.addEventListener('click', async () => {
    $('installBar').hidden = true;
    if (deferredInstall) {
      deferredInstall.prompt();
      try { await deferredInstall.userChoice; } catch (e) {}
      deferredInstall = null;
    } else {
      banner('To install', 'Browser menu ⋮ → “Install app” / “Add to Home screen”');
    }
  });
  $('installNo')?.addEventListener('click', () => {
    $('installBar').hidden = true;
    store.installDismissed = true; save();
  });
  window.addEventListener('appinstalled', () => { $('installBar').hidden = true; });

  // ---- Start ----
  applyPrefs();
  renderMsgs();
  updateLocLabel();
  M.startGps(); // continuous GPS so chat/voice always know the latest position
  layout();
  // No walk selected by default — pick one from the hamburger menu.
  M.drawPins();
  renderTrail(); // shows the true empty state (no stale walk chrome)
  updateWalkPill();
  if (!store.onboarded) {
    const ob = $('onboard'); if (ob) ob.hidden = false;
    store.onboarded = true; save();
  }
  $('openMenu2')?.addEventListener('click', () => openModal('menu'));

  // Service worker (PWA install + offline shell)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    });
  }
})();
