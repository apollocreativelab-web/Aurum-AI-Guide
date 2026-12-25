/* Aurum nav — turn-by-turn walking directions (plain code, no AI).
   Builds landmark-style cues from OSRM steps when a walk is built, then runs
   on every GPS fix / demo step: snaps to the route, announces a cue ~70 m
   before each turn and a reminder ~15 m before, confirms after the turn,
   and re-routes once when the visitor is >40 m off route for 15 s. */
(function () {
  'use strict';
  const CUE_DIST = 70;
  const REM_DIST = 15;
  const OFF_M = 40;
  const OFF_MS = 15000;
  const ACC_MAX = 50;
  const REROUTE_COOLDOWN_MS = 60000;
  const LANG_CODES = { en: 'en-GB', de: 'de-DE', fr: 'fr-FR', es: 'es-ES', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR' };

  const DIR = {
    left: { verb: 'turn left', short: 'Left', dir: 'left' },
    right: { verb: 'turn right', short: 'Right', dir: 'right' },
    'slight left': { verb: 'bear left', short: 'Bear left', dir: 'slightly left' },
    'slight right': { verb: 'bear right', short: 'Bear right', dir: 'slightly right' },
    'sharp left': { verb: 'turn sharp left', short: 'Sharp left', dir: 'sharp left' },
    'sharp right': { verb: 'turn sharp right', short: 'Sharp right', dir: 'sharp right' },
    straight: { verb: 'keep straight on', short: 'Straight on', dir: 'straight on' },
    uturn: { verb: 'turn back', short: 'Turn back', dir: 'back' }
  };
  const FEATURE_TYPES = ['end of road', 'fork', 'roundabout', 'exit roundabout', 'roundabout turn', 'continue', 'new name', 'merge'];
  const TURN_TYPES = ['turn', 'end of road', 'fork', 'roundabout', 'exit roundabout', 'roundabout turn', 'merge', 'continue', 'new name'];

  function dist(a, b) {
    const r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r;
    const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  function round10(n) { return Math.max(10, Math.round(n / 10) * 10); }
  function ordinal(n) {
    const k = n % 100;
    if (k >= 11 && k <= 13) return n + 'th';
    return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  }
  function cleanName(n) {
    const s = String(n || '').trim();
    return s || null;
  }
  function bearing(a, b) {
    const r = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * r) * Math.cos(b.lat * r);
    const x = Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lng - a.lng) * r);
    return (Math.atan2(y, x) / r + 360) % 360;
  }

  // Project a point onto a leg polyline: distance along the leg (m) and
  // sideways distance from the line (m). Used for snapping every GPS fix.
  function projectOnLeg(p, leg) {
    if (!leg || !leg.pts || leg.pts.length < 2) return { at: 0, offM: Infinity, lat: p.lat, lng: p.lng };
    let best = Infinity, bestAt = 0, bestQ = null;
    for (let i = 1; i < leg.pts.length; i++) {
      const a = leg.pts[i - 1], b = leg.pts[i];
      const kx = Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
      const ax = a.lng * kx, ay = a.lat, bx = b.lng * kx, by = b.lat, px = p.lng * kx, py = p.lat;
      const dx = bx - ax, dy = by - ay;
      const l2 = dx * dx + dy * dy;
      let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
      t = Math.min(1, Math.max(0, t));
      const q = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
      const d = dist(p, q);
      if (d < best) { best = d; bestAt = leg.cum[i - 1] + (leg.cum[i] - leg.cum[i - 1]) * t; bestQ = q; }
    }
    return { at: bestAt, offM: best, lat: bestQ.lat, lng: bestQ.lng };
  }

  function nearestPoi(loc, S, maxM) {
    let best = null, bestScore = Infinity;
    for (const s of S || []) {
      if (s.zone === 'edge') continue;
      const d = dist(loc, s);
      if (d > maxM) continue;
      const score = d + (s.layer || 2) * 4;
      if (score < bestScore) { bestScore = score; best = s; }
    }
    return best;
  }

  function buildCue(step, at, ctx) {
    const m = step.maneuver || {};
    const type = m.type || 'turn';
    const mod = m.modifier || 'straight';
    const d = DIR[mod] || DIR.straight;
    const street = cleanName(step.name);
    const loc = m.location ? { lat: m.location[1], lng: m.location[0] } : null;
    const lm = loc ? nearestPoi(loc, ctx.S, 30) : null;
    const exit = ordinal(m.exit || 1);
    const isRound = type === 'roundabout' || type === 'exit roundabout' || type === 'roundabout turn';
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    let cue, reminder, source, cueDist = false, short, icon;
    if (isRound) icon = 'roundabout';
    else if (type === 'fork' && mod === 'slight left') icon = 'keep-left';
    else if (type === 'fork' && mod === 'slight right') icon = 'keep-right';
    else icon = ({ left: 'left', right: 'right', 'slight left': 'slight-left', 'slight right': 'slight-right', 'sharp left': 'sharp-left', 'sharp right': 'sharp-right', straight: 'straight', uturn: 'uturn' })[mod] || 'straight';
    if (lm) {
      source = 'poi';
      const st = street && street.toLowerCase() !== lm.n.toLowerCase() ? street : null;
      if (isRound) {
        cue = `When you reach ${lm.n}, take the ${exit} exit${st ? ' onto ' + st : ''} of the roundabout.`;
        short = `Take the ${exit} exit at ${lm.n}${st ? ' onto ' + st : ''}`;
      } else if (mod === 'straight') {
        cue = `When you reach ${lm.n}, keep straight on${st ? ' along ' + st : ''}.`;
        short = `Keep straight past ${lm.n}${st ? ' along ' + st : ''}`;
      } else {
        cue = `When you reach ${lm.n}, ${d.verb}${st ? ' onto ' + st : ''}.`;
        short = `${cap(d.verb)} by ${lm.n}`;
      }
      reminder = `${d.short} here, by ${lm.n}.`;
    } else if (street) {
      source = 'street';
      if (isRound) { cue = `At the roundabout, take the ${exit} exit onto ${street}.`; short = `Take the ${exit} exit onto ${street}`; }
      else if (type === 'fork') { cue = `At the fork, ${d.verb} onto ${street}.`; short = `Keep ${mod.includes('left') ? 'left' : 'right'} onto ${street}`; }
      else if (mod === 'straight') { cue = `Continue straight onto ${street}.`; short = `Continue straight onto ${street}`; }
      else if (type === 'end of road') { cue = `At the end of the road, ${d.verb} onto ${street}.`; short = `${cap(d.verb)} onto ${street}`; }
      else { cue = `At the end of this street, ${d.verb} onto ${street}.`; short = `${cap(d.verb)} onto ${street}`; }
      reminder = `${d.short} here, onto ${street}.`;
    } else if (FEATURE_TYPES.includes(type)) {
      source = 'feature';
      if (isRound) { cue = `At the roundabout, take the ${exit} exit.`; short = `Take the ${exit} exit`; }
      else if (type === 'fork') { cue = `At the fork, ${d.verb}.`; short = `Keep ${mod.includes('left') ? 'left' : 'right'}`; }
      else if (type === 'end of road') { cue = `At the end of the road, ${d.verb}.`; short = `${cap(d.verb)} at the end of the road`; }
      else if (type === 'merge') { cue = `Merge ${d.dir}.`; short = `Merge ${d.dir}`; }
      else { cue = `Keep going ${d.dir}.`; short = `Keep going ${d.dir}`; }
      reminder = `${d.short} here.`;
    } else {
      source = 'distance';
      cueDist = true;
      cue = `In about ${round10(CUE_DIST)} metres, ${d.verb}.`;
      short = cap(d.verb);
      reminder = `${d.short} here.`;
    }
    return { cue, reminder, source, cueDist, verb: d.verb, landmark: lm ? lm.n : null, street: street || null, short, icon };
  }

  // Attach turn steps + cue sentences to a leg when the walk is built.
  // rawSteps: OSRM route.legs[i].steps (with steps=true). ctx: { stop, origin, S }.
  function buildLeg(leg, rawSteps, ctx) {
    const stop = ctx?.stop || {};
    const stopName = stop.n || 'the next stop';
    const mins = Math.max(1, Math.round((leg.len / 60) * (stop.steep ? 1.25 : 1)));
    const minWord = mins === 1 ? 'minute' : 'minutes';
    leg.steps = [];
    leg.startCue = null;
    if (!rawSteps || !rawSteps.length) {
      leg.startCue = { text: `I can't give turn-by-turn right now, so head towards ${stopName}, about ${mins} ${minWord}.`, source: 'distance', fallback: true, minutes: mins };
      return leg;
    }
    let cum = 0;
    const raw = rawSteps.map((s) => {
      const at0 = cum;
      cum += s.distance || 0;
      const loc = s.maneuver?.location ? { lat: s.maneuver.location[1], lng: s.maneuver.location[0] } : null;
      const proj = loc ? projectOnLeg(loc, leg) : null;
      const at = proj && Math.abs(proj.at - at0) < 40 ? proj.at : Math.min(leg.len, at0);
      return { s, at, loc };
    });
    const kept = [];
    for (const r of raw) {
      const s = r.s, m = s.maneuver || {};
      const type = m.type || '';
      const mod = m.modifier || '';
      if (type === 'depart' || type === 'arrive' || type === 'notification') continue;
      if ((s.distance || 0) < 1) continue;
      if (leg.len - r.at < 8) continue;
      if (!TURN_TYPES.includes(type)) continue;
      if ((type === 'continue' || type === 'new name' || type === 'merge') && (!mod || mod === 'straight')) continue;
      if (type === 'turn' && mod === 'straight' && !cleanName(s.name)) continue;
      kept.push(r);
    }
    // Collapse junction clusters: OSRM foot routes emit several micro-turns
    // within a few metres at one corner (e.g. around the Abbey churchyard).
    // Keep the last manoeuvre of each cluster (the exit direction) and any
    // street name seen in the cluster.
    const merged = [];
    let cluster = null;
    for (const r of kept) {
      if (cluster && r.at - cluster.start < 40) {
        const name = cleanName(r.s.name) || cleanName(cluster.last.s.name);
        cluster.last = { ...r, s: { ...r.s, name: name || r.s.name || '' } };
      } else {
        if (cluster) merged.push(cluster.last);
        cluster = { start: r.at, last: r };
      }
    }
    if (cluster) merged.push(cluster.last);
    // A turn right at the start of the leg (within CUE_DIST of the origin)
    // is announced in the leg-start line instead of a separate cue.
    if (merged.length && merged[0].at < CUE_DIST) merged[0].cueAt = 0;
    // A turn that is still far ahead when the previous one is announced
    // (gap < CUE_DIST) would otherwise get its cue late: pull its cue point
    // back so it is announced at the previous turn, never closer than 60 m.
    for (let i = 1; i < merged.length; i++) {
      const gap = merged[i].at - merged[i - 1].at;
      if (gap < CUE_DIST) merged[i].cueAt = Math.max(merged[i - 1].at, merged[i].at - CUE_DIST);
    }
    leg.steps = merged.map((r) => {
      const c = buildCue(r.s, r.at, { S: ctx?.S });
      return {
        at: Math.round(r.at * 10) / 10,
        cueAt: r.cueAt != null ? Math.round(r.cueAt * 10) / 10 : null,
        type: r.s.maneuver?.type || 'turn',
        modifier: r.s.maneuver?.modifier || '',
        name: cleanName(r.s.name),
        lat: r.loc?.lat ?? null, lng: r.loc?.lng ?? null,
        cue: c.cue, reminder: c.reminder, cueSource: c.source, cueDist: c.cueDist,
        verb: c.verb, landmark: c.landmark, street: c.street,
        short: c.short, icon: c.icon
      };
    });
    let street = null;
    for (const r of raw) {
      const nm = cleanName(r.s.name);
      if (nm && r.at <= 80) { street = nm; break; }
    }
    let text, source;
    if (street) { text = `Head along ${street} towards ${stopName}, about ${mins} ${minWord}.`; source = 'street'; }
    else if (stop.n) { text = `Head towards ${stopName}, about ${mins} ${minWord}.`; source = 'poi'; }
    else {
      const brg = ctx?.origin ? bearing(ctx.origin, stop) : 0;
      const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(brg / 45) % 8];
      text = `Head ${dir} towards the next stop, about ${mins} ${minWord}.`; source = 'distance';
    }
    leg.startCue = { text, source, minutes: mins };
    return leg;
  }

  // ---- Runtime state ----
  function newState() {
    return {
      key: null, legIdx: -1, run: false, started: false, turnIdx: 0,
      cueDone: [], remDone: [], confirmDone: [], pendingConfirm: null,
      offSince: 0, rerouting: false, lastRerouteAt: 0,
      lastAt: 0, lastOffM: 0, lastAcc: null
    };
  }
  let st = newState();
  function reset() {
    const keep = st.lastRerouteAt;
    st = newState();
    st.lastRerouteAt = keep;
  }

  let actx = null;
  function chime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        if (!actx) actx = new AC();
        if (actx.state === 'suspended') actx.resume();
        const t = actx.currentTime, g = actx.createGain();
        g.gain.value = 0; g.connect(actx.destination);
        g.gain.setValueAtTime(0.05, t); g.gain.setValueAtTime(0, t + 0.16);
        g.gain.setValueAtTime(0.05, t + 0.2); g.gain.setValueAtTime(0, t + 0.36);
        for (const [f, o] of [[660, 0], [880, 0.2]]) {
          const os = actx.createOscillator(); os.frequency.value = f; os.connect(g); os.start(t + o); os.stop(t + o + 0.18);
        }
      }
    } catch (e) {}
    try { navigator.vibrate && navigator.vibrate(80); } catch (e) {}
  }

  function speakFallback(text) {
    try {
      const SS = window.speechSynthesis, U = window.SpeechSynthesisUtterance;
      if (!SS || !U) return;
      const lg = window.AurumStore?.lang || 'en';
      const u = new U(text);
      u.lang = LANG_CODES[lg] || 'en-GB';
      u.rate = 0.95;
      SS.speak(u);
    } catch (e) {}
  }

  function say(text, kind) {
    chime();
    const L = window.AurumLive;
    if (window.AurumCall?.isActive?.() && L?.connected) {
      const speaking = L.state === 'speak';
      if (speaking) { try { L.interrupt(); } catch (e) {} }
      try { L.sendClientContent(`[NAV] Say now, briefly: ${text}${speaking ? ' Then carry on with what you were saying.' : ''}`); } catch (e) {}
      return;
    }
    speakFallback(text);
    // The turn card at the top already shows the next turn: a banner with the
    // same words only covered the map (live review 5: 36 in three legs).
    // Keep it only for the leg-start cue and when the card is hidden.
    const card = typeof document !== 'undefined' ? document.getElementById('status') : null;
    const cardShown = !!card && !card.hidden;
    if (cardShown && kind !== 'leg-start') return;
    try { window.AurumUI?.banner?.(text, '', { ms: 5000, id: 'nav-' + kind, trigger: 'nav' }); } catch (e) {}
  }

  function logNav(kind, fields) {
    try {
      window.AurumTelemetry?.log('nav', {
        kind,
        distM: fields.distM ?? null,
        accuracyM: fields.accuracyM ?? null,
        cueSource: fields.cueSource ?? null
      });
    } catch (e) {}
  }

  function announceReminder(t, i, rem, acc) {
    st.cueDone[i] = true; st.remDone[i] = true;
    say(t.reminder, 'turn-reminder');
    logNav('turn-reminder', { distM: Math.round(rem), accuracyM: acc, cueSource: t.cueSource });
  }

  // Called on every GPS fix and every demo step.
  function onFix(opts = {}) {
    const m = window.AurumMap;
    if (!m) return;
    const trail = m.trail, walk = m.walk;
    if (!trail || !walk) { if (st.legIdx !== -1) reset(); return; }
    // Session 13: a circular walk's return leg is walked after the last stop.
    const onReturn = walk.leg >= trail.stops.length && trail.loop && trail.returnLeg;
    if (walk.leg >= trail.stops.length && !onReturn) { if (st.legIdx !== -1) reset(); return; }
    const legIdx = onReturn ? trail.stops.length : walk.leg;
    const key = trail.title + '|' + trail.stops.join(',') + '|' + (trail.origin ? trail.origin.lat + ',' + trail.origin.lng : '') + (trail.loop ? '|loop' : '');
    if (st.key !== key || st.legIdx !== legIdx) {
      const keep = st.lastRerouteAt;
      st = newState();
      st.lastRerouteAt = keep;
      st.key = key; st.legIdx = legIdx;
    }
    if (!walk.run) { st.run = false; st.started = false; return; }
    const leg = onReturn ? trail.returnLeg : trail.legs[legIdx];
    if (!leg) return;
    const acc = opts.accuracy != null ? opts.accuracy : (m.gpsAccuracy != null ? m.gpsAccuracy : null);
    st.lastAcc = acc;
    if (acc != null && acc > ACC_MAX) return; // poor fix: no prompts, no off-route
    const proj = projectOnLeg(m.me, leg);
    st.lastAt = proj.at; st.lastOffM = proj.offM;
    if (proj.offM <= OFF_M) walk.d = proj.at;

    // Hold the 'head towards the next stop' cue while Hannah rings about the
    // stop just reached or its story card is open (live review 5: the cue
    // talked over the arrival call).
    const arrivalBusy = window.AurumCall?.isRinging?.() || (window.AurumSheet?.isOpen && Date.now() - (window.AurumUI?.lastArrivalAt?.() || 0) < 60000);
    if (!st.started && !arrivalBusy) {
      st.started = true; st.run = true;
      const sc = leg.startCue;
      if (sc) {
        say(sc.text, 'leg-start');
        logNav('leg-start', { distM: Math.round(leg.len), accuracyM: acc, cueSource: sc.source });
      }
    }

    const now = Date.now();
    if (proj.offM > OFF_M) {
      if (!st.offSince) st.offSince = now;
      if (!st.rerouting && now - st.offSince >= OFF_MS && now - st.lastRerouteAt >= REROUTE_COOLDOWN_MS) {
        st.rerouting = true; st.lastRerouteAt = now;
        logNav('off-route', { distM: Math.round(proj.offM), accuracyM: acc, cueSource: null });
        say("Looks like we've taken a different way, let me re-route.", 'off-route');
        Promise.resolve(m.rerouteFromHere?.()).then((ok) => {
          st.rerouting = false;
          if (ok) { logNav('reroute', { distM: Math.round(proj.offM), accuracyM: acc, cueSource: null }); reset(); }
        }).catch(() => { st.rerouting = false; });
      }
      return;
    }
    st.offSince = 0;

    const turns = leg.steps || [];
    // Confirmation after the turn just passed.
    if (st.pendingConfirm != null) {
      const i = st.pendingConfirm, t = turns[i];
      if (!t || proj.at - t.at > 60) st.pendingConfirm = null;
      else if (proj.at - t.at >= 15 && proj.offM < 25) {
        const next = turns[i + 1];
        if (!next || next.at - proj.at > 40) {
          st.confirmDone[i] = true;
          st.pendingConfirm = null;
          say("That's it, keep going.", 'turn-confirm');
          logNav('turn-confirm', { distM: Math.round(proj.at - t.at), accuracyM: acc, cueSource: t.cueSource });
        }
      }
    }
    for (let i = st.turnIdx; i < turns.length; i++) {
      const t = turns[i];
      const rem = t.at - proj.at;
      if (rem < -5) {
        if (!st.cueDone[i] && !st.remDone[i] && rem > -10) announceReminder(t, i, rem, acc);
        else { st.cueDone[i] = true; st.remDone[i] = true; }
        if (st.cueDone[i] && !st.confirmDone[i]) st.pendingConfirm = i;
        st.turnIdx = i + 1;
        continue;
      }
      const cueDist = CUE_DIST + Math.min(50, Math.max(0, ((acc || 0) - 25) * 2));
      const cueAt = t.cueAt != null ? t.cueAt : t.at - cueDist;
      if (!st.cueDone[i] && rem <= REM_DIST) {
        announceReminder(t, i, rem, acc);
      } else if (!st.cueDone[i] && proj.at >= cueAt) {
        st.cueDone[i] = true;
        const text = t.cueDist ? `In about ${round10(rem)} metres, ${t.verb}.` : t.cue;
        say(text, 'turn-cue');
        logNav('turn-cue', { distM: Math.round(rem), accuracyM: acc, cueSource: t.cueSource });
      }
      if (st.cueDone[i] && !st.remDone[i] && rem <= REM_DIST) announceReminder(t, i, rem, acc);
      // A pulled-back cue (cueAt) is announced at the previous turn; the
      // next turn's own cue waits until this one is behind us.
      if (rem > REM_DIST) break;
    }
  }

  // The very next manoeuvre for the top card (session 10 follow-up, Part 1A):
  // icon, short instruction, distance on the snapped route, and the stop it
  // belongs to. Returns null when there is no active walk.
  function nextTurn() {
    const m = window.AurumMap;
    if (!m?.trail || !m.walk) return null;
    const trail = m.trail, walk = m.walk;
    const onReturn = walk.leg >= trail.stops.length && trail.loop && trail.returnLeg;
    if (walk.leg >= trail.stops.length && !onReturn) return null;
    const leg = onReturn ? trail.returnLeg : trail.legs[walk.leg];
    const stop = onReturn ? { n: trail.startLabel || 'the start', id: '__start__', steep: false } : m.byId[trail.stops[walk.leg]];
    const proj = projectOnLeg(m.me, leg);
    const at = proj.offM <= OFF_M ? proj.at : (walk.d || 0);
    const turns = leg.steps || [];
    const next = turns.find((t) => t.at > at + 5);
    const mins = Math.max(1, Math.round(((leg.len - at) / 60) * (stop.steep ? 1.25 : 1)));
    const base = { stop: stop.n, stopId: stop.id, stopOf: onReturn ? 'back to start' : `${walk.leg + 1} of ${trail.stops.length}`, minutesToStop: mins, legLeft: Math.max(0, leg.len - at) };
    if (next) {
      const rem = Math.max(0, next.at - at);
      return {
        ...base, icon: next.icon || 'straight', text: next.short || next.cue,
        distM: Math.round(rem), now: rem <= REM_DIST, hasTurn: true,
        cue: next.cue, cueSource: next.cueSource
      };
    }
    if (leg.startCue?.fallback || !turns.length) {
      return { ...base, icon: 'straight', text: `Head towards ${stop.n}`, distM: null, now: false, hasTurn: false, fallback: true, minutes: mins };
    }
    return { ...base, icon: 'straight', text: `Head towards ${stop.n}`, distM: Math.round(Math.max(0, leg.len - at)), now: false, hasTurn: false, minutes: mins };
  }

  // Current instruction for the next_direction Live tool.
  function currentInstruction() {
    const m = window.AurumMap;
    if (!m?.trail || !m.walk) {
      return { ok: false, error: 'No walk is active. Offer to start one or open Maps.' };
    }
    const trail = m.trail, walk = m.walk;
    const onReturn = walk.leg >= trail.stops.length && trail.loop && trail.returnLeg;
    if (walk.leg >= trail.stops.length && !onReturn) {
      return { ok: false, error: 'No walk is active. Offer to start one or open Maps.' };
    }
    const leg = onReturn ? trail.returnLeg : trail.legs[walk.leg];
    const stop = onReturn ? { n: trail.startLabel || 'the start', steep: false } : m.byId[trail.stops[walk.leg]];
    const proj = projectOnLeg(m.me, leg);
    const at = proj.offM <= OFF_M ? proj.at : (walk.d || 0);
    const turns = leg.steps || [];
    const next = turns.find((t) => t.at > at + 5);
    const mins = Math.max(1, Math.round(((leg.len - at) / 60) * (stop.steep ? 1.25 : 1)));
    const base = { ok: true, nextStop: stop.n, minutesToStop: mins, stopOf: onReturn ? 'back to start' : `${walk.leg + 1} of ${trail.stops.length}` };
    if (next) {
      const rem = Math.max(0, next.at - at);
      const text = rem <= REM_DIST ? next.reminder : (next.cueDist ? `In about ${round10(rem)} metres, ${next.verb}.` : next.cue);
      return { ...base, instruction: text, metresToTurn: Math.round(rem) };
    }
    return { ...base, instruction: `Head towards ${stop.n}, about ${mins} minute${mins === 1 ? '' : 's'}.`, metresToTurn: null };
  }

  function onArrive(i, via) {
    const m = window.AurumMap;
    logNav('arrive', { distM: 0, accuracyM: m?.gpsAccuracy ?? null, cueSource: null });
    reset();
  }

  function onWalkStart() { reset(); }

  window.AurumNav = {
    buildLeg, projectOnLeg, currentInstruction, nextTurn, onFix, onArrive, onWalkStart, reset,
    say, chime,
    get state() { return st; }
  };
})();
