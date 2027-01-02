// Dizzy: it stops following, sits down, sways for 1.5 to 2.5 seconds and comes back slowly. Every animal, every thing, both styles.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
if (!globalThis.Things) await import('../site/js/things.js').catch(() => import('./things.js'));
const { Pets, Kinds, Things, Drawn, Antics, gsap } = globalThis, dt = 1 / 60; let T = 0; gsap.ticker.sleep(); gsap.ticker.lagSmoothing(0); gsap.to({ n: 0 }, { n: 1, duration: 9e5 }); gsap.updateRoot(T += dt); // an empty timeline does not keep time
after(() => { gsap.globalTimeline.clear(); gsap.ticker.sleep(); }); // otherwise the clock keeps the process alive
const ALL = [...Pets.order, ...Object.keys(Kinds.KINDS), ...Things.NAMES];
function make(k, view, o = {}) {
  const w = { W: 1600, H: 1000, px: 700, py: 500, vx: 0, vy: 0, has: true, sv: 0, spot: '#fff', reduce: false, muse: 'x', ...o }, ready = Pets.order.includes(k), thing = Things.NAMES.includes(k) && !ready && !Kinds.KINDS[k], p = new Pets.Pet(thing ? 'yours' : ready ? k : 'made', w, 1), v = view ? { view } : {};
  if (thing) { const d = Things.make(k); p.rig = Drawn.analyse(d.strokes, { eyes: d.eyes.map((a) => a.map((q) => q / 10)) }); p.gait = d.gait; p.dress({ ...v, coat: 'red' }); } else p.dress(ready ? { animal: k, ...v } : { animal: 'made', made: Kinds.made(k), ...v });
  p.place(620, 540); let lx = w.px, ly = w.py;
  const step = (x, y) => { T += dt; gsap.updateRoot(T); w.px = x; w.py = y; Pets.pace(w, (x - lx) / dt, (y - ly) / dt, dt); lx = x; ly = y; const [a, b] = Pets.heel(p, w); p.tx = a; p.ty = b; p.lead = p.keen; p.update(dt); return Math.hypot(a - p.x, b - p.y); };
  const circles = (max = 6) => { for (let t = 0; t < max; t += dt) { step(700 + Math.cos(t * 10) * 90, 500 + Math.sin(t * 10) * 90); if (p.dizzy) return t; } return null; };
  return { p, w, step, circles };
}
const seat = (p) => Math.max(p.q.sit, p.q.loaf);
// Never squashed or stretched out of shape while it sits.
const shape = (p, n) => assert.ok(Math.abs(p.sq) < .3 && p.a.flat < .2, `${n} keeps its shape: ${p.sq.toFixed(2)} ${p.a.flat.toFixed(2)}`);
const ink = new Proxy({}, { get: () => (...a) => { for (const v of a) if (typeof v === 'number') assert.ok(Number.isFinite(v)); }, set: () => true });

test('every animal and thing, in both styles, stops, sits, sways 1.5 to 2.5 s and comes back slowly', () => {
  assert.ok(ALL.length > 130, String(ALL.length));
  for (const k of ALL) for (const view of ['', 'above']) {
    const n = `${k} ${view || 'ink'}`, { p, step, circles } = make(k, view); assert.ok(circles() !== null, n + ' gets dizzy');
    for (let i = 0; i < 48; i++) step(1300, 250); const x = p.x, y = p.y; let sway = 0, off = 0, rot = 0, sat = 1; // the pointer has gone far away
    for (let t = 0; t < 4 && p.dizzy; t += dt) { step(1300, 250); sway += dt; off = Math.max(off, Math.hypot(p.x - x, p.y - y)); rot = Math.max(rot, Math.abs(p.a.rot)); sat = Math.min(sat, seat(p)); shape(p, n); if (Math.round(t * 60) % 30 === 0) p.draw(ink); }
    sway += 48 * dt - .55; assert.ok(sway > 1.45 && sway < 2.55, `${n} sways ${sway.toFixed(2)} s`); assert.ok(off < 12, `${n} stays: ${off.toFixed(1)} px`); assert.ok(rot > .08, `${n} sways: ${rot.toFixed(2)}`); assert.ok(sat > .75, `${n} sits: ${sat.toFixed(2)}`);
    for (let i = 0; i < 18; i++) step(1300, 250); const early = Math.hypot(p.x - x, p.y - y); assert.ok(early < 60, `${n} starts slowly: ${early.toFixed(0)} px in .3 s`); let far = 1e9; for (let i = 0; i < 60 * 7; i++) far = step(1300, 250);
    assert.equal(p.reel, 0, n); assert.ok(far < 40, `${n} is back: ${far.toFixed(0)} px`); assert.ok(Math.abs(p.a.rot) < .2, n);
  }
});
test('a click wakes it at once: it gets up, runs after the pointer and has forgiven nothing', () => {
  for (const k of ['cat', 'duck', 'frog', 'spider', 'butterfly', 'whale', 'car', 'robot'].filter((k) => ALL.includes(k))) for (const view of ['', 'above']) {
    const { p, step, circles } = make(k, view); circles(); for (let i = 0; i < 60; i++) step(1300, 250); assert.ok(p.dizzy && seat(p) > .8, k); const x = p.x, sore = p.sore; p.click(p.x, p.y - 20); assert.equal(p.dizzy, 0); assert.equal(p.woozy, 0); assert.equal(p.sore, sore);
    for (let i = 0; i < 36; i++) step(1300, 250); assert.ok(seat(p) < .1, k + ' is up'); assert.ok(p.x - x > 30, `${k} ${view} follows again: ${(p.x - x).toFixed(0)}`);
  }
});
test('the third time in a row it limps, every time it sits a little longer, and it gets better by itself', () => {
  for (const k of ['cat', 'dog', 'duck', 'snake', 'jellyfish', 'car', 'robot'].filter((k) => ALL.includes(k))) for (const view of ['', 'above']) {
    const { p, step, circles } = make(k, view), long = []; for (let n = 0; n < 3; n++) { assert.ok(circles() !== null, `${k} round ${n}`); long.push(p.dizzy); let t = 0; while (p.dizzy) { step(900, 500); t += dt; if (t > 1) { shape(p, `${k} ${view} round ${n}`); assert.ok(seat(p) > .75, `${k} ${view} round ${n} sits: ${seat(p)}`); } if (n === 1 && t > 1.6) p.click(p.x, p.y); } if (n < 2) assert.ok(!(p.limp > .1), `${k} limps too soon`); for (let i = 0; i < 60; i++) step(900, 500); }
    assert.ok(long[0] < long[1] && long[1] < long[2], String(long)); for (let i = 0; i < 90; i++) step(900, 500); assert.ok(p.limp > .8, `${k} ${view} limps: ${p.limp}`); for (let i = 0; i < 60 * 40; i++) step(900, 500); assert.equal(p.limp, 0, k + ' is well again');
  }
});
test('picked up, put to sleep or given something, it is not dizzy any more; nothing else gets it up', () => {
  const { p, step, circles } = make('cat'); circles(); for (let i = 0; i < 50; i++) step(1300, 250); p.alert(); p.fidget(0); p.shake(); assert.equal(p.perform('yawn'), null); assert.ok(p.dizzy && seat(p) > .5); p.grab(); assert.equal(p.dizzy, 0); assert.ok(p.held); p.release();
  const b = make('dog'); b.circles(); b.p.sleep(); assert.equal(b.p.dizzy, 0); assert.ok(b.p.asleep); const c = make('cat', '', { reduce: true }); assert.equal(c.circles(), null, 'not with less motion');
});
test('in a zigzag it keeps closer than on a straight flick, and a straight run is no zigzag', () => {
  const { p, w, step } = make('cat'), D = []; for (let t = 0; t < 6; t += dt) { const x = 720 + Math.sin(t * 3.1) * 400, y = 480 + Math.sin(t * 5.3) * 130; step(x, y); w.muse && (p.swirl = 0); D.push(Math.hypot(x - p.x, y - p.y)); } D.sort((a, b) => a - b); assert.ok(D[Math.floor(D.length * .95)] < 130, 'worst 5%: ' + D[Math.floor(D.length * .95)].toFixed(0)); // 266 behind a flick of 2500 px/s
  const s = make('cat'); for (let i = 0; i < 90; i++) s.step(700, 500); for (let i = 0; i < 60; i++) { s.step(700 + i * 12, 500); assert.ok(s.w.zig < .01, String(s.w.zig)); } for (let i = 0; i < 30; i++) { s.step(1408, 500); assert.ok(s.w.zig < .01); }
});
