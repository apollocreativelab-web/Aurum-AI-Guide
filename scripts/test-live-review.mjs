// Live review with the user (2026-12-25): issues found while clicking through the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
function slice(start, end) { const a = app.indexOf(start), b = app.indexOf(end, a); assert.ok(a >= 0 && b > a, 'slice ' + start); return app.slice(a, b); }

test('1: a walk planned for a later day is a preview; today or no date is not', () => {
  const ctx = { M: { walk: { run: false, leg: 0, d: 0 } }, Sv: { todayStr: () => '2026-12-25' } };
  vm.createContext(ctx);
  vm.runInContext(slice('function walkStarted()', 'async function askEndWalk') + 'this.f = { walkStarted, isLaterPlan };', ctx);
  assert.equal(ctx.f.isLaterPlan({ plan: { date: '2026-12-26' } }), true);
  assert.equal(ctx.f.isLaterPlan({ plan: { date: '2026-12-25' } }), false);
  assert.equal(ctx.f.isLaterPlan({ plan: null }), false);
  assert.equal(ctx.f.walkStarted(), false);
  ctx.M.walk.leg = 1; assert.equal(ctx.f.walkStarted(), true);
});

test("1: one start button, Close before start, I'm at only once started", () => {
  const status = slice('function status()', 'function arrive(');
  assert.match(status, /!started && isLaterPlan\(t\)/);
  assert.match(status, /const locOff = started &&/);
  assert.match(status, /started \? 'End walk' : 'Close'/);
  const sum = slice('function walkSummaryHtml()', 'function openWalkSummary()');
  assert.match(sum, /laterStart \? '<button[^']*ws-start/);
});

test("2: offline 'navigate to Sally Lunn's' finds the stop through the AI matcher", async () => {
  const src = slice('async function guideRequest(q)', '// Practical help offline');
  const stop = { id: 'sallylunn', n: "Sally Lunn's Bun" };
  let guided = null;
  const ctx = {
    GUIDE_RE: /\b(take me|guide me|navigate|directions? to)\b/i,
    noWalkRunning: () => true,
    findPlace: () => null,
    byId: { sallylunn: stop },
    M: { guideTo: async (id) => { guided = id; ctx.M.trail = { stops: [id] }; return true; } },
    window: { AurumLive: { findPlaceMatch: (q) => ({ place: /sally lunn/i.test(q) ? stop : null }) } }
  };
  vm.createContext(ctx);
  vm.runInContext(src + 'this.g = guideRequest;', ctx);
  const r = await ctx.g("navigate to Sally Lunn's?");
  assert.equal(guided, 'sallylunn');
  assert.match(r, /Sally Lunn's Bun/);
  assert.equal(await ctx.g('tell me about cheese'), null);
});

test('2: chat placeholder is not a broken ellipsis', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /placeholder="Ask Hannah\u2026"/);
});
