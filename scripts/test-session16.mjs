// Session 16 tests: welcome chips, walk card, language sheet, Nearby, B1/B2/B3/B5.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const html = read('index.html');
const app = read('js/app.js');
const map = read('js/map.js');
const css = read('styles.css');

test('1: welcome chips are buttons wired to Walks, chat and Nearby food', () => {
  for (const id of ['chipWalk', 'chipAsk', 'chipFood']) {
    assert.ok(html.includes(`<button type="button" class="start-chip" id="${id}">`), `${id} is a button`);
  }
  assert.ok(app.includes("$('chipWalk')?.addEventListener('click'"), 'chipWalk handler');
  assert.ok(app.includes("$('chipAsk')?.addEventListener('click'"), 'chipAsk handler');
  assert.ok(app.includes("$('chipFood')?.addEventListener('click'"), 'chipFood handler');
  assert.ok(app.includes("openNearby('food')"), 'food chip opens Nearby on food');
  assert.ok(css.includes('.start-chip:active'), 'pressed state');
});

test('2: Start is filled green, End walk is a quiet red outline', () => {
  assert.ok(app.includes("const playCls = (!started || paused || detPaused) ? 'turn-btn go' : 'turn-btn';"), 'Start/Resume green, Pause outline');
  assert.ok(app.includes('<button class="${playCls}" id="turnPause">'), 'play button uses playCls');
  assert.ok(app.includes('<button class="turn-btn end" id="turnEnd">'), 'End walk quiet class');
  assert.ok(css.includes('#status .turn-btn.go{background:#22a55a;border-color:#22a55a;color:#fff}'), 'green fill');
  assert.ok(css.includes('#status .turn-btn.end{border-color:#e5484d66;color:#e5484d}'), 'red outline');
});

test('3: walk card drops "Not started" and uses 12-hour time', () => {
  assert.ok(!app.includes('Not started'), 'no "Not started" text');
  assert.ok(app.includes('About ${eta} min walk'), 'second short line before starting');
  assert.ok(app.includes('stop ${M.walk.leg + 1} of ${t.stops.length}'), 'stop line');
  const m = app.match(/function hm12\(d\) \{[\s\S]*?\n  \}/);
  assert.ok(m, 'hm12 defined');
  const sandbox = { M: { londonDate: (d) => d } };
  vm.runInNewContext(m[0] + '; result = hm12;', sandbox);
  const hm12 = sandbox.result;
  assert.equal(hm12(new Date(2026, 11, 20, 21, 8)), '9:08 pm');
  assert.equal(hm12(new Date(2026, 11, 20, 9, 5)), '9:05 am');
  assert.equal(hm12(new Date(2026, 11, 20, 0, 30)), '12:30 am');
  assert.equal(hm12(new Date(2026, 11, 20, 12, 0)), '12:00 pm');
});

test('4: EN opens a simple language sheet with the current one ticked gold', () => {
  assert.ok(html.includes('id="langSheet"'), 'langSheet markup');
  assert.ok(html.includes('id="langList"'), 'langList markup');
  assert.ok(app.includes("$('startLang')?.addEventListener('click', () => {\n    welcomeLog('language');\n    renderLangSheet();\n    openModal('langSheet');"), 'EN opens langSheet');
  assert.ok(app.includes('function renderLangSheet()'), 'renderLangSheet');
  assert.ok(app.includes('aria-selected="${id === cur}"'), 'current language selected');
  assert.ok(app.includes('class="lang-tick"'), 'gold tick');
  assert.ok(css.includes('.lang-tick{color:#c9a032'), 'tick is gold');
  assert.ok(css.includes('.lang-row{') && css.includes('min-height:48px'), '48 px rows');
  assert.ok(css.includes('#langSheet{z-index:1300}'), 'above welcome screen');
  assert.ok(css.includes('#langSheet .box{background:#fff;backdrop-filter:none'), 'solid sheet (B3)');
});

// Live review 3 replaced the Walks sheet with a menu list: Nearby is a row on
// the menu's first screen (see test-live-review.mjs for the rest).
test('5: Nearby is on the menu home screen and the "?" text is gone', () => {
  const home = html.match(/<section class="mv" data-v="home">[\s\S]*?<\/section>/);
  assert.ok(home && home[0].includes('id="menuNearby"'), 'Nearby row on the menu home screen');
  assert.ok(!html.includes('Nearby ? toilets'), 'no broken text');
  assert.ok(app.includes("$('menuNearby')?.addEventListener('click'"), 'menuNearby handler');
  assert.ok(/\.mrow\{[^}]*min-height:62px/.test(css), 'rows are at least 44 px tall');
});

test('B1: a walk planned from Bath Spa is re-planned once GPS fixes near Bath', () => {
  assert.ok(map.includes('function replanFromHere()'), 'replanFromHere exists');
  assert.ok(map.includes('dist(trail.origin, START) < 5 && dist(me, START) > 50 && dist(me, BATH_ABBEY) <= 5000'), 're-plan guard');
  assert.ok(map.includes('replanFromHere();'), 'called from onGpsFix');
  assert.ok(map.includes('walk.run = wasRun; walk.startedAt = wasStarted;'), 'keeps running state');
});

test('B2: the banner sits below the walk card when the card is visible', () => {
  assert.ok(css.includes('#status:not([hidden]) ~ #banner{top:calc(100% + 8px)}'), 'banner below card');
  assert.ok(css.includes('#banner{') && css.includes('pointer-events:none'), 'hidden banner does not block taps');
});

test('B5: starting a walk checks arrival at the current position at once', () => {
  const tw = map.match(/function toggleWalk\(\) \{[\s\S]*?\n  \}/);
  assert.ok(tw && tw[0].includes('if (gpsFixed) checkArrival();'), 'toggleWalk checks arrival');
  const cw = map.match(/function continueWalk\(\) \{[\s\S]*?\n  \}/);
  assert.ok(cw && cw[0].includes('if (gpsFixed) checkArrival();'), 'continueWalk checks arrival');
});
