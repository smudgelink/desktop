// A bed that is put down, the name in the bubble, the tuxedo cat, and looks that are shared by the studio and the app.
import test, { after } from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
const { Pets, Toys, Treats, Looks, PetFile, Antics, Above, gsap } = globalThis, dt = 1 / 60; let T = 0; gsap.ticker.sleep(); gsap.ticker.lagSmoothing(0); gsap.to({ n: 0 }, { n: 1, duration: 9e5 }); gsap.updateRoot(T += dt);
after(() => { gsap.globalTimeline.clear(); gsap.ticker.sleep(); }); // otherwise the clock keeps the process alive
const world = () => ({ W: 1280, H: 720, px: 300, py: 300, vx: 0, vy: 0, sv: 0, has: true, muse: 'x', spot: '#ffcb3d', marks: [] });
function run(kind, move, secs = 14, who = 'cat') {
  const w = world(), p = new Pets.Pet(who, w, 1), seen = []; p.dress(null); p.place(700, 600); Toys.set('none', w, 680); Toys.lay(kind, w, 680, p);
  for (let i = 0; i < secs * 60; i++) { const [x, y] = move(i * dt), px = w.px, py = w.py; w.px = x; w.py = y; w.vx = (x - px) / dt; w.vy = (y - py) / dt; Toys.step(dt, w, p, 680, false, 0); const l = Toys.lure(p, 680); if (l) { [p.tx, p.ty] = l; } else if (!p.treat) { p.tx = p.x; p.ty = p.y; } p.lead = 1; T += dt; gsap.updateRoot(T); p.update(dt); seen.push({ bed: Toys.bed && { ...Toys.bed }, treat: p.treat && p.treat.k, x: p.x, y: p.y, sleep: p.q.sleep }); }
  return seen;
}
test('a box stays where the pointer stops, and the animal walks there and sleeps in it', () => {
  for (const kind of ['box', 'pillow']) for (const who of ['cat', 'spider', 'duck']) { const s = run(kind, (t) => [300 + Math.min(t, 1) * 120, 300], 12, who), put = s.find((v) => v.bed && v.bed.down), in_ = s.find((v) => v.treat === kind); assert.ok(put, 'put down'); assert.ok(Math.abs(put.bed.x - 420) < 12, String(put.bed.x)); assert.ok(in_, who + ' lies down'); assert.ok(Math.hypot(in_.x - put.bed.x, in_.y - put.bed.y) < 2, who + ' is in it'); assert.ok(s.some((v) => v.sleep > .9)); assert.equal(s.at(-1).bed, null); }
});
test('it is put down even when the pointer never stops or never moves, and always inside the screen', () => {
  assert.ok(run('box', () => [300, 300], 5).some((v) => v.bed && v.bed.down)); const s = run('box', (t) => [1270 + Math.sin(t * 40) * 9, 300 + Math.cos(t * 40) * 200], 13), d = s.find((v) => v.bed && v.bed.down); assert.ok(d && d.bed.x < 1260);
});
test('the picture of a waiting bed is as big as the bed', () => {
  for (const who of ['cat', 'spider', 'duck']) for (const k of Treats.BEDS) { const w = world(), p = new Pets.Pet(who, w, 1); p.dress(null); p.place(600, 600); Toys.lay(k, w, 680, p); const b = Toys.softBox(), W = p.k.wide * 1.12 * p.S * p.u; assert.ok(b.w / 2 >= W + 20 * p.S * p.u && b.h > 50 * p.S * p.u); Toys.drop(); assert.equal(Toys.soft(), null); }
});
test('while it asks for a break it thinks of your name every other time, and of tea without one', () => {
  for (const call of [null, { w: 20, h: 26, d: [3, 2, 9] }]) { const w = { ...world(), call }, p = new Pets.Pet('cat', w, 1); p.dress(null); p.place(600, 600); assert.ok(p.give('laptop')); const e = p.treat, c = { n: 0 }, pen = new Proxy({}, { get: (_, k) => (k === 'moveTo' ? () => { c.n++; } : () => {}), set: () => true }); const drew = []; for (let i = 0; i < 4; i++) { e.say = true; p.muse = null; Treats; Antics.step(p, dt); c.n = 0; if (call && i % 2 === 0) { p.muse.paint(pen, 0); drew.push(c.n); } e.say = false; Antics.step(p, dt); } if (call) assert.deepEqual(drew, [1, 1]); }
});
test('ready-made looks leave nothing behind and ask only for parts the animal has', () => {
  for (const k in Looks.READY) { const l = { coat: 'red', marks: 'blue', marks2: 'gold', pattern: 'calico', eye_color: 'pink', view: 'above', mood: 'shy' }; Looks.dress(l, k, { legs: 1 }); assert.equal(l.marks2, undefined); assert.equal(l.view, 'above'); assert.equal(l.mood, 'shy'); assert.ok(Object.keys(l.parts || {}).every((x) => x === 'legs')); const r = PetFile.read({ kind: 'pet', v: 1, body: { animal: 'cat', look: l } }); assert.ok(!r.error, k); }
  assert.equal(PetFile.look(PetFile.read({ kind: 'pet', v: 1, body: { animal: 'cat', look: { coat: 'black', marks: 'white', pattern: 'tuxedo' } } }).file.body).pattern, 'tuxedo');
});
test('in soft 3D a head with a colour of its own keeps its eyes', () => {
  const marks = (parts) => { const w = world(), p = new Pets.Pet('cat', w, 1); p.dress({ animal: 'cat', coat: 'white', view: 'above', ...(parts ? { parts } : {}) }); p.place(600, 600); p.update(dt); const l = Above.build(p, p.q).list, pink = parseInt(Looks.COLORS.pink.slice(1), 16); let n = 0, own = 0; for (let i = 8; i < l.length; i += 14) if (l[i] === 1 && l[i + 11] === 2) { n++; if (l[i + 9] === pink) own++; } return [n, own]; };
  const [n, own] = marks({ head: 'pink' }); assert.ok(n > 6, String(n)); assert.equal(own, 0);
});
