/* Hannah — local field diagnostics (Mac-only testing build).
   Events queue in IndexedDB on the phone and are exported manually from
   Settings (copy/download) for analysis. Nothing is uploaded anywhere.
   Full-logging mode while only Mac tests: sensitive detail (precise GPS,
   transcripts, chat text, tool calls) is kept in the separate `sensitive`
   field of each event and marked GDPR-SENSITIVE so it can be removed
   before public launch (see AGENTS.md). */
(() => {
  'use strict';
  const DB_NAME = 'aurum-telemetry';
  const STORE = 'events';
  const MAX_EVENTS = 5000;
  const FLUSH_MS = 2000;

  let db = null;
  let queue = [];
  let flushTimer = null;
  let installId = null;
  let sessionId = null;
  let appVersion = 'unknown';
  let started = false;
  let hiddenAt = 0;
  let lastGps = null; // { lat, lng, at } for movement-gated GPS logging

  function uuid() {
    try { return crypto.randomUUID(); } catch (e) {
      return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
      });
    }
  }

  function openDb() {
    return new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(STORE)) {
          const s = d.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
          s.createIndex('t', 't', { unique: false });
          s.createIndex('type', 'type', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }

  function idbAdd(ev) {
    return new Promise((resolve) => {
      if (!db) return resolve();
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).add(ev);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  function idbAll() {
    return new Promise((resolve) => {
      if (!db) return resolve([]);
      try {
        const out = [];
        const tx = db.transaction(STORE, 'readonly');
        const cur = tx.objectStore(STORE).openCursor();
        cur.onsuccess = () => {
          const c = cur.result;
          if (c) { out.push(c.value); c.continue(); } else resolve(out);
        };
        cur.onerror = () => resolve(out);
      } catch (e) { resolve([]); }
    });
  }

  function idbClear() {
    return new Promise((resolve) => {
      if (!db) return resolve();
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  function idbCount() {
    return new Promise((resolve) => {
      if (!db) return resolve(0);
      try {
        const req = db.transaction(STORE, 'readonly').objectStore(STORE).count();
        req.onsuccess = () => resolve(req.result || 0);
        req.onerror = () => resolve(0);
      } catch (e) { resolve(0); }
    });
  }

  async function trimQueue() {
    // Cap ~5000 events: drop low-value probes first, never errors/calls.
    try {
      const n = await idbCount();
      if (n <= MAX_EVENTS) return;
      const all = await idbAll();
      const drop = new Set();
      const lowValue = all.filter((e) => e.type === 'probe' || e.type === 'request-ok');
      for (const e of lowValue) {
        if (all.length - drop.size <= MAX_EVENTS) break;
        drop.add(e.id);
      }
      if (!drop.size) return;
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const id of drop) store.delete(id);
    } catch (e) {}
  }

  function flush() {
    if (!queue.length) return;
    const batch = queue;
    queue = [];
    for (const ev of batch) idbAdd(ev);
    trimQueue().catch(() => {});
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => { flushTimer = null; flush(); }, FLUSH_MS);
  }

  function coarsePos() {
    try {
      const M = window.AurumMap;
      if (!M?.gpsFixed || !M.me) return null;
      // GDPR-SENSITIVE: coarse location (~100m) attached to failures/probes/calls
      return { lat: Math.round(M.me.lat * 1000) / 1000, lng: Math.round(M.me.lng * 1000) / 1000 };
    } catch (e) { return null; }
  }

  function precisePos() {
    try {
      const M = window.AurumMap;
      if (!M?.gpsFixed || !M.me) return null;
      // GDPR-SENSITIVE: precise GPS fix (full mode only)
      return {
        lat: M.me.lat, lng: M.me.lng,
        accuracyM: M.gpsAccuracy != null ? Math.round(M.gpsAccuracy) : null,
        headingDeg: M.gpsHeading != null ? Math.round(M.gpsHeading) : null
      };
    } catch (e) { return null; }
  }

  function netInfo() {
    const c = navigator.connection;
    return {
      online: navigator.onLine,
      type: c?.type || null,
      effectiveType: c?.effectiveType || null,
      downlink: c?.downlink ?? null,
      rtt: c?.rtt ?? null
    };
  }

  function log(type, fields = {}, sensitive = null) {
    if (!started) return;
    const ev = {
      t: new Date().toISOString(),
      type,
      installId,
      sessionId,
      appVersion,
      ...fields
    };
    if (type !== 'trace' && type !== 'srv') ev.net = netInfo();
    const pos = coarsePos();
    if (pos && (type === 'probe' || type === 'call' || fields.outcome === 'fail' || fields.outcome === 'timeout' || fields.outcome === 'network-error')) {
      ev.lat = pos.lat; ev.lng = pos.lng;
    }
    if (sensitive && Object.keys(sensitive).length) {
      // GDPR-SENSITIVE: full-mode detail kept separate so it can be wiped alone
      ev.sensitive = sensitive;
    }
    queue.push(ev);
    scheduleFlush();
  }

  function browserOs() {
    const ua = navigator.userAgent || '';
    let browser = 'other';
    if (/Edg\//.test(ua)) browser = 'Edge';
    else if (/OPR\/|Opera/.test(ua)) browser = 'Opera';
    else if (/Chrome\//.test(ua) && !/Chromium/.test(ua)) browser = 'Chrome';
    else if (/Firefox\//.test(ua)) browser = 'Firefox';
    else if (/Safari\//.test(ua)) browser = 'Safari';
    let os = 'other';
    if (/iPhone|iPad|iPod/.test(ua)) os = 'iOS';
    else if (/Android/.test(ua)) os = 'Android';
    else if (/Windows/.test(ua)) os = 'Windows';
    else if (/Macintosh|Mac OS/.test(ua)) os = 'macOS';
    else if (/Linux/.test(ua)) os = 'Linux';
    return { browser, os };
  }

  function deviceDetail() {
    // GDPR-SENSITIVE: full device detail (full mode only)
    return {
      ua: navigator.userAgent || '',
      screen: `${screen.width}x${screen.height}`,
      dpr: window.devicePixelRatio || null,
      lang: navigator.language || null,
      standalone: window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
    };
  }

  async function init() {
    if (started) return;
    started = true;
    try {
      installId = localStorage.getItem('aurum-install-id');
      if (!installId) {
        installId = uuid();
        localStorage.setItem('aurum-install-id', installId);
      }
    } catch (e) { installId = 'unknown'; }
    sessionId = uuid();
    appVersion = window.AurumVersion || 'unknown';
    db = await openDb();
    const { browser, os } = browserOs();
    log('session', { browser, os, standalone: deviceDetail().standalone }, deviceDetail());
    // Precise GPS track (full mode): log on movement >= 15 m, or every 60 s
    // when still (was every 5 s regardless — 294 of 426 lines were GPS).
    setInterval(() => {
      const p = precisePos();
      if (!p) return;
      const now = Date.now();
      let moved = Infinity;
      if (lastGps) {
        const r = Math.PI / 180;
        const dLat = (p.lat - lastGps.lat) * r, dLng = (p.lng - lastGps.lng) * r;
        const h = Math.sin(dLat / 2) ** 2 + Math.cos(lastGps.lat * r) * Math.cos(p.lat * r) * Math.sin(dLng / 2) ** 2;
        moved = 2 * 6371000 * Math.asin(Math.sqrt(h));
      }
      if (moved >= 15 || now - (lastGps?.at || 0) >= 60000) {
        lastGps = { lat: p.lat, lng: p.lng, at: now };
        log('gps', {}, { position: p });
      }
    }, 5000);
    // Errors: include stack, file, line and column so they can be traced.
    window.addEventListener('error', (e) => {
      log('error', {
        message: String(e.message || 'error').slice(0, 300),
        file: e.filename || null,
        line: e.lineno || null,
        column: e.colno || null,
        stack: String(e.error?.stack || '').slice(0, 1200) || null
      });
    });
    window.addEventListener('unhandledrejection', (e) => {
      log('error', {
        message: String(e.reason?.message || e.reason || 'rejection').slice(0, 300),
        stack: String(e.reason?.stack || '').slice(0, 1200) || null
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        log('milestone', { name: 'app-hidden' });
        flush();
      } else if (document.visibilityState === 'visible') {
        log('milestone', { name: 'app-visible', hiddenSec: hiddenAt ? Math.round((Date.now() - hiddenAt) / 1000) : null });
        hiddenAt = 0;
      }
    });
    window.addEventListener('pagehide', flush);
  }

  function setVersion(v) { if (v) appVersion = v; }

  // Default export: the last 2 hours (whole lines only). Pass hours: 0 for all.
  async function exportText(hours = 2) {
    flush();
    // brief pause so the last batch lands in IndexedDB
    await new Promise((r) => setTimeout(r, 300));
    let all = await idbAll();
    if (hours > 0) {
      const cut = new Date(Date.now() - hours * 3600 * 1000).toISOString();
      all = all.filter((e) => String(e.t) >= cut);
    }
    all.sort((a, b) => String(a.t).localeCompare(String(b.t)));
    return all.map((e) => JSON.stringify(e)).join('\n');
  }
  // Time range of the stored log (for the "Download all" banner).
  async function exportRange() {
    flush();
    await new Promise((r) => setTimeout(r, 300));
    const all = await idbAll();
    if (!all.length) return null;
    let lo = null, hi = null;
    for (const e of all) {
      const t = String(e.t || '');
      if (!t) continue;
      if (!lo || t < lo) lo = t;
      if (!hi || t > hi) hi = t;
    }
    return lo && hi ? { from: lo, to: hi, count: all.length } : null;
  }

  // Last call only: trace/srv/mark/turn (+ call/send/mic) as JSONL.
  async function exportLastCall() {
    flush();
    await new Promise((r) => setTimeout(r, 300));
    const all = await idbAll();
    all.sort((a, b) => String(a.t).localeCompare(String(b.t)));
    let lastCallId = null;
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i].type === 'call' && all[i].callId) { lastCallId = all[i].callId; break; }
    }
    if (!lastCallId) return '';
    const keep = new Set(['trace', 'srv', 'mark', 'turn', 'call', 'send', 'mic', 'reply_len']);
    return all.filter((e) => e.callId === lastCallId && keep.has(e.type)).map((e) => JSON.stringify(e)).join('\n');
  }

  async function clearAll() {
    queue = [];
    await idbClear();
  }

  async function count() {
    flush();
    await new Promise((r) => setTimeout(r, 300));
    return idbCount();
  }

  window.AurumTelemetry = {
    init, log, setVersion, exportText, exportRange, exportLastCall, clearAll, count,
    get installId() { return installId; },
    get sessionId() { return sessionId; }
  };
})();
