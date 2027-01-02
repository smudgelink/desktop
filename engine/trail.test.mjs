// The faster the pointer, the further behind it runs; then it eases in, without running past. Circles of any speed a hand makes set off the dizzy spell. A black cat has yellow eyes.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
const { Pets, Kinds, Looks, gsap } = globalThis, dt = 1 / 60; gsap.ticker.sleep(); after(() => gsap.globalTimeline.clear());
const world = (o) => ({ W: 6000, H: 1000, px: 300, py: 330, vx: 0, vy: 0, has: true, sv: 0, spot: '#fff', reduce: false, ...o });
function run(k, v) { // .6 s at v px/s, then a stop: how far from its place, picture by picture
  const W = world(), own = Pets.order.includes(k), p = new Pets.Pet(own ? k : 'made', W, 1); if (!own) p.dress({ animal: 'made', made: Kinds.made(k) }); p.place(240, 364); let lx = 300; const go = [], rest = [];
  for (let i = -60; i < 130; i++) { const x = 300 + v * Math.min(.6, Math.max(0, i * dt)); W.px = x; Pets.pace(W, (x - lx) / dt, 0, dt); lx = x; const [a, b] = Pets.heel(p, W); p.tx = a; p.ty = b; p.lead = p.keen; p.update(dt); if (i >= 24 && i <= 36) go.push(a - p.x); if (i > 36) rest.push(a - p.x); }
  return { gap: go.reduce((n, x) => n + x, 0) / go.length, rest };
}
test('the distance grows with the speed, and closes in an ease without overshoot', () => {
  for (const k of ['cat', 'dog', 'duck', 'spider', 'rabbit', 'horse', 'shark']) { const [a, b, c] = [300, 900, 2500].map((v) => run(k, v)); assert.ok(b.gap > a.gap + 15 && c.gap > b.gap * 2.5, `${k}: ${[a, b, c].map((r) => Math.round(r.gap))}`); assert.ok(c.gap < 420, k);
    assert.ok(Math.min(...c.rest) > -12, `${k} runs past: ${Math.min(...c.rest).toFixed(0)}`); assert.ok(c.rest[9] > 25, `${k} does not jump: ${c.rest[9].toFixed(0)}`); assert.ok(Math.abs(c.rest[60]) < 30, `${k} is there after a second: ${c.rest[60].toFixed(0)}`); }
});
const circles = (way, fps = 60, secs = 6) => { const W = world({ W: 1600, px: 700, py: 500, muse: 'x' }), p = new Pets.Pet('cat', W, 1), h = 1 / fps; p.place(620, 540); let [lx, ly] = way(0); for (let t = 0; t < secs; t += h) { const [x, y] = way(t); W.px = x; W.py = y; Pets.pace(W, (x - lx) / h, (y - ly) / h, h); lx = x; ly = y; [p.tx, p.ty] = Pets.heel(p, W); p.lead = p.keen; p.update(h); if (p.dizzy) return t; } return null; };
let seed = 7; const shiver = (n) => ((seed = (seed * 16807) % 2147483647) / 2147483647 - .5) * n, ring = (r, per, flat = 1, tremble = 0, until = 99) => (t) => { const a = Math.min(t, until) * per * Math.PI * 2; return [700 + Math.cos(a) * r + (t < until ? shiver(tremble) : 0), 500 + Math.sin(a) * r * flat + (t < until ? shiver(tremble) : 0)]; };
test('small, large, slow, quick, flat and trembling circles all make it dizzy', () => {
  for (const fps of [30, 60, 144]) for (const [r, per] of [[15, 2], [30, 1], [60, .7], [60, 4], [150, 1], [250, 1.2]]) for (const [flat, tremble] of [[1, 0], [.4, 0], [1, 6]]) { const t = circles(ring(r, per, flat, tremble), fps); assert.ok(t !== null && t * per < 3.2, `${r} px, ${per} a second, ${flat}, ${tremble}, ${fps}: ${t}`); }
});
test('two rounds and a stop are enough, one round is not, and ordinary movement never is', () => {
  const t = circles(ring(80, 1.5, 1, 0, 1.3)); assert.ok(t > 1.3 && t < 1.6, String(t)); assert.equal(circles(ring(80, 1.5, 1, 0, .8)), null);
  for (const way of [(t) => [700 + Math.sin(t * 22) * 90, 500 + Math.sin(t * 3) * 6], (t) => [700 + Math.sin(t * 6) * 150, 500 + Math.sin(t * 12) * 60], (t) => [720 + Math.sin(t * 3.1) * 400, 480 + Math.sin(t * 5.3) * 130], ring(90, .3)]) assert.equal(circles(way, 60, 15), null);
});
test('a black cat has yellow eyes unless somebody chose another colour', () => {
  assert.equal(Looks.gaze({ animal: 'cat' }), 'yellow'); assert.equal(Looks.gaze({ animal: 'cat', coat: 'black' }), 'yellow'); for (const l of [{ animal: 'cat', coat: 'white' }, { animal: 'dog', coat: 'black' }, { animal: 'cat', parts: { head: 'white' } }]) assert.equal(Looks.gaze(l), undefined);
  const seen = (look) => { const s = new Set(), c = new Proxy({}, { get: () => () => {}, set: (_, k, v) => { if (k === 'fillStyle') s.add(v); return true; } }), p = new Pets.Pet('cat', world(), 1); p.dress(look); p.place(300, 300); p.update(dt); p.blink = 0; p.draw(c); return s; }, Y = Looks.COLORS.yellow;
  assert.ok(seen({ animal: 'cat' }).has(Y)); assert.ok(seen(null).has(Y)); assert.ok(!seen({ animal: 'cat', coat: 'grey' }).has(Y)); const g = seen({ animal: 'cat', eye_color: 'green' }); assert.ok(g.has(Looks.COLORS.green) && !g.has(Y));
});
