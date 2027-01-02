// The weight of the body, the objects built as solids, and the outline of the soft style.
import test from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs'; await import('../site/js/things.js');
const { Pets, Kinds, Drawn, PetFile, Things, Above } = globalThis;
const world = (o) => ({ W: 3000, H: 900, px: 330, py: 400, vx: 0, vy: 0, has: true, sv: 0, spot: '#fff', reduce: false, ...o });
function run(kind, look, o) { // rest, a run of two seconds, a stop
  const w = world(o), p = new Pets.Pet(kind, w, 1), R = []; p.dress(look); p.place(300, 400); p.lead = 1;
  for (let i = 0; i < 300; i++) { const v = i > 72 && i < 192 ? 420 : 0; w.px += v / 60; w.vx = v; p.tx = w.px - 30; p.ty = 400; p.update(1 / 60); const g = p.press(); R.push({ i, tall: (1 - p.sq) * g[1], lean: p.lean, v: Math.abs(p.vx) }); } return { p, R };
}
const list = (p) => { let l; p.draw(new Proxy({}, { get: (_, k) => (k === 'model' ? (v) => { l = Array.from(v); } : () => {}), set: () => true })); return l; };
const thing = (n, wide) => { const d = Things.make(n, wide), f = PetFile.read({ kind: 'pet', v: 1, body: { animal: 'yours', gait: d.gait, strokes: PetFile.pack(d.strokes) } }).file; return Drawn.analyse(PetFile.unpack(f.body.strokes)); };

test('it gathers itself, leans into a run, leans back at the stop, runs a little past and settles, in both styles', () => {
  for (const k of Pets.order) for (const view of [{}, { view: 'above' }]) { if (['rabbit', 'frog', 'mouse'].includes(k)) continue; const { R } = run(k, { animal: k, ...view }), part = (a, b) => R.slice(a, b), name = k + (view.view || '');
    assert.ok(Math.min(...part(72, 90).map((r) => r.tall)) < .96, name + ' presses down first'); assert.ok(Math.max(...part(72, 100).map((r) => r.lean)) > .03, name + ' leans in');
    const back = part(192, 240).map((r) => r.lean), low = back.indexOf(Math.min(...back)); assert.ok(back[low] < -.03, name + ' leans back'); assert.ok(Math.max(...back.slice(low)) > .004, name + ' runs past'); assert.ok(Math.abs(R.at(-1).lean) < .01, name + ' settles'); assert.ok(R.every((r) => r.tall > .8 && r.tall < 1.2), name + ' stays itself'); }
});
test('with less motion asked for, the body neither leans nor gives', () => { const { R } = run('cat', { animal: 'cat' }, { reduce: true }); assert.ok(R.every((r) => Math.abs(r.lean) < 1e-9)); });
test('objects are known again after a trip through a file, at every width, and a drawing of an animal is not', () => {
  const one = ['star', 'heart', 'cloud']; for (const n of Things.NAMES) for (const wide of [0, .2, 9]) assert.equal(thing(n, wide).thing, one.includes(n) ? null : n, n + ' ' + wide);
  for (const s of Drawn.samples) assert.equal(Drawn.analyse(s).thing, null);
});
test('a car is as wide as a car, and rolls: it never leaves the ground', () => {
  const w = world(), p = new Pets.Pet('yours', w, 1); p.rig = thing('car'); p.gait = 'hop'; p.dress({ view: 'above', coat: 'red' }); p.place(300, 400); p.yaw = Math.PI / 2; p.turned = true; const l = list(p); assert.ok(l[3] - l[1] > 40, 'seen from the front it is ' + (l[3] - l[1]).toFixed(0) + ' wide');
  w.px = 900; for (let i = 0; i < 120; i++) { p.tx = 870; p.ty = 400; p.update(1 / 60); assert.equal(p.z, 0); } assert.ok(p.x > 600);
});
test('everything in the soft style has an outline, and none when it is set to none', () => {
  for (const k of [...Pets.order, ...Object.keys(Kinds.KINDS)]) { const own = Pets.order.includes(k), p = new Pets.Pet(own ? k : 'made', world(), 1), look = own ? { animal: k } : { animal: 'made', made: Kinds.made(k) }; p.dress({ ...look, view: 'above' }); p.place(0, 0); assert.ok(list(p)[5] > 1.5, k); p.dress({ ...look, view: 'above', line: 'none' }); assert.equal(list(p)[5], 0); }
  for (const n of Things.NAMES) { const p = new Pets.Pet('yours', world(), 1); p.rig = thing(n); p.dress({ view: 'above' }); p.place(0, 0); const l = list(p); assert.ok(l[5] > 1.5 && l.every(Number.isFinite) && l[0] < 4000, n); }
});
test('sitting, its hips are on the ground and its head is high', () => { for (const k of ['cat', 'dog', 'rabbit', 'capybara']) { const p = new Pets.Pet(k, world(), 1); p.dress({ animal: k, view: 'above' }); p.place(0, 0); const a = list(p), h = p.face3.head[1]; p.q.sit = 1; list(p); assert.ok(p.face3.head[1] < h - 6, k); assert.ok(a.length > 50); } });
test('a solid thing throws a shadow as large as the ground it covers, whichever way it points', () => {
  const cast = (n, yaw) => { const p = new Pets.Pet('yours', world(), 1), E = []; p.rig = thing(n); p.dress({ view: 'above' }); p.place(0, 0); p.yaw = yaw; p.turned = true; p.shadow({ beginPath() {}, fill() {}, ellipse(x, y, a, b, r) { E.push([Math.hypot(a * Math.cos(r), b * Math.sin(r)), Math.hypot(a * Math.sin(r), b * Math.cos(r))]); } }, p.S * p.u, 0); return E[4]; };
  for (const n of Things.NAMES) { const e = cast(n, .6); assert.ok(e.every((v) => Number.isFinite(v) && v > 2 && v < 90), n + ' ' + e); }
  const side = cast('car', 0), front = cast('car', Math.PI / 2); assert.ok(side[0] > front[0] * 1.5 && front[1] > side[1] * 1.5); const u = cast('umbrella', .6), turned = cast('umbrella', 2.4); assert.ok(u[0] > 30 && Math.abs(u[0] - turned[0]) < 8, 'an umbrella is round: ' + u + ' ' + turned);
});
