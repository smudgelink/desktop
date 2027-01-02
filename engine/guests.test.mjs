// A friend comes by: tag, the catch, the card, what you can do for it, and going home.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
const KINDS = [...Pets.order.filter(k => k !== 'yours'), ...Object.keys(Kinds.KINDS)], fileOf = k => (Pets.order.includes(k) ? PetFile.blank(k) : PetFile.blank('made', Kinds.made(k)));
const world = (w, h, o = {}) => ({ W: w, H: h, px: w * .6, py: h * .4, vx: 0, vy: 0, has: true, sv: 0, spot: '#ffcb3d', reduce: false, marks: [], print() {}, scratch() {}, web() {}, doodle() {}, ...o });
const make = (k, W, S) => { const f = fileOf(k), p = new Pets.Pet(f.body.animal, W, S); p.dress(PetFile.look(f.body), true, f.body.tune); return p; };
function visit(own, other, { w = 1440, h = 900, S = 1, ground = false, ...o } = {}) {
  const W = world(w, h, { muse: 'me', ...o }), floor = h - 50, pet = make(own, W, S), g = make(other, Object.create(W, { muse: { value: 'you' } }), S * .85), said = []; pet.place(w * .3, floor);
  const v = Guests.begin({ pet, guest: g, face: make(other, W, .5), W, floor, ground, patience: 30, on: (k, x) => { said.push(x === undefined ? k : k + ':' + x); if (k === 'tap') far = Math.max(far, Math.abs(g.x - pet.x) / ((g.k.wide * g.S * g.u) + (pet.k.wide * pet.S * pet.u))); } }); let out = 0, step = 0, far = 0;
  const run = (secs, until = () => false) => { for (let i = 0; i < secs * 60 && !until(); i++) { const was = [pet.x, pet.y, g.x, g.y]; gsap.updateRoot(T += 1 / 60); Guests.step(1 / 60, W, pet, floor); const l = Guests.lure(pet, floor); if (l) { [pet.tx, pet.ty] = l; } pet.lead = 0; pet.update(1 / 60); if (Guests.now) { g.update(1 / 60); step = Math.max(step, Math.hypot(g.x - was[2], g.y - was[3]), Math.hypot(pet.x - was[0], pet.y - was[1])); if (pet.x < -40 || pet.x > w + 40) out++; } } };
  return { W, pet, g, v, said, run, floor, get out() { return out; }, get step() { return step; }, get far() { return far; } };
}
let T = 0; gsap.ticker.sleep(); gsap.ticker.lagSmoothing(0); gsap.to({ n: 0 }, { n: 1, duration: 9e5 }); gsap.updateRoot(T += 1 / 60); after(() => { gsap.globalTimeline.clear(); gsap.ticker.sleep(); });

test('every kind is caught and brought to the pointer, by a cat and by a snail', () => {
  const late = []; for (const own of ['cat', 'snail'].filter(k => KINDS.includes(k))) for (const k of KINDS) {
    const r = visit(own, k); r.run(45, () => Guests.open()); const m = r.v.meet; if (!Guests.open()) { late.push(own + ' ' + k + ' ' + r.v.phase); Guests.end(); continue; }
    assert.deepEqual(r.said, ['tag', 'tap:1', 'tap:2', 'tap:3', 'caught', 'card'], own + ' ' + k); r.run(2.5); r.run(3, () => r.g.muse && r.g.muse.k > .5); const near = Math.hypot(r.g.x - m.gx, r.g.y - m.y); if (near > 40) late.push(`${own} ${k} stands ${Math.round(near)} away`); if (r.far > 1.5) late.push(`${own} ${k} tapped from ${r.far.toFixed(1)} away`); if (r.g.q.z > .5) late.push(`${own} ${k} hangs ${r.g.q.z.toFixed(1)} in the air`); if (r.g.muse && r.g.muse.k < .5 || !r.g.muse) late.push(`${own} ${k} does not show its wish`); if (r.out) late.push(`${own} ${k} left the screen`); if (r.step > 110) late.push(`${own} ${k} jumped ${Math.round(r.step)}`);
    Guests.free(); r.run(12, () => !Guests.now); assert.equal(Guests.now, null, k + ' goes home'); assert.equal(r.said.at(-1), 'gone');
  } assert.deepEqual(late, []);
});
test('the wish is granted once; something else is politely refused', () => {
  const r = visit('cat', 'dog'); assert.equal(Guests.give(r.v.wish), false, 'nothing before the card is there'); r.run(45, () => Guests.open()); const wrong = r.v.offers.filter(k => k !== r.v.wish); assert.equal(new Set(r.v.offers).size, 3); assert.ok(r.v.offers.includes(r.v.wish)); assert.notEqual(r.v.love, r.v.wish);
  assert.equal(Guests.stroke(), true); assert.equal(Guests.give('nonsense'), false); assert.equal(Guests.give(wrong[0]), true); assert.equal(Guests.give(r.v.wish), false, 'one thing at a time'); r.run(2); assert.equal(r.said.at(-1), 'passed:' + wrong[0]); assert.equal(r.v.given, false);
  assert.equal(Guests.give(r.v.wish), true); r.run(2); assert.equal(r.said.at(-1), 'liked:' + r.v.wish); assert.equal(r.v.given, true); assert.equal(Guests.give(wrong[0]), false); assert.equal(Guests.free(), true); assert.equal(Guests.free(), false); r.run(12, () => !Guests.now); assert.equal(Guests.now, null);
});
test('left alone it goes home by itself, and a second one cannot come meanwhile', () => { const r = visit('cat', 'frog'); assert.equal(Guests.begin({ pet: r.pet, guest: r.g, W: r.W, floor: r.floor }), null); r.run(45, () => Guests.open()); r.run(45, () => !Guests.now); assert.equal(Guests.now, null); });
test('the card stays on the screen and every key on it can be hit, on small screens and at every edge', () => {
  for (const [w, h] of [[800, 600], [1366, 768], [3440, 1440]]) for (const [fx, fy] of [[.01, .01], [.99, .01], [.5, .5], [.01, .99], [.99, .99]]) {
    const r = visit('cat', 'horse' in Kinds.KINDS ? 'horse' : 'dog', { w, h }); r.W.px = w * fx; r.W.py = h * fy; r.run(45, () => Guests.open()); const q = Guests.cardAt(r.W); assert.ok(q.x >= 0 && q.y >= 0 && q.x + q.w <= w && q.y + q.h <= h, `${w} ${fx} ${fy} ${JSON.stringify(q)}`);
    const hit = new Set(); for (let x = q.x; x < q.x + q.w; x += 4) hit.add(Guests.over(x, q.y + q.h - 30, r.W)); for (const k of ['stroke', 'free', ...r.v.offers]) assert.ok(hit.has(k), k); assert.equal(Guests.over(q.x - 9, q.y, r.W), null); assert.ok(r.g.x > 0 && r.g.x < w); Guests.end();
  }
});
test('less motion: no chase, the friend is simply there', () => { const r = visit('cat', 'dog', { reduce: true }); assert.ok(Guests.open()); assert.deepEqual(r.said, ['card']); assert.equal(Guests.give(r.v.wish), true); assert.equal(r.v.given, true); assert.equal(Guests.free(), true); assert.equal(Guests.now, null); });
test('names can be written with strokes', () => { for (const n of Guests.NAMES) for (const ch of n.toUpperCase()) assert.ok(Guests.GLYPH[ch], n + ' ' + ch); });
