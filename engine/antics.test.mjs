// Habits, reactions, toys and eyes, without a browser.
import test from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
const { Antics, Toys, Pets, PetFile } = globalThis, all = [...Object.keys(Pets.SPECIES)];

test('every animal has habits, and every habit exists', () => {
  for (const k of all) { const l = Antics.of({ kind: k, k: Pets.SPECIES[k] }); assert.ok(l, k); }
  for (const [k, w] of Object.entries(Antics.WHO)) for (const h of [].concat(w.habits || w.all || (Array.isArray(w) ? w : []))) assert.ok(Antics.HABITS[h], `${k}: ${h}`);
});
test('a busy processor counts after six seconds and ends when it calms down', () => {
  const tell = Antics.senses(); for (let i = 0; i < 5; i++) assert.equal(tell({ cpu: .95 }, 1), null); assert.equal(tell({ cpu: .95 }, 1).k, 'busy'); let r = 1, n = 0; while (r && n++ < 20) r = tell({ cpu: .1 }, 1); assert.ok(n < 8, 'calms down');
});
test('the battery: plugging in is an event, being plugged in is not', () => {
  const tell = Antics.senses(); assert.equal(tell({ battery: .5, charging: true }, 1), null); assert.equal(tell({ battery: .5, charging: false }, 1), null); assert.equal(tell({ battery: .5, charging: true }, 1).k, 'charge'); for (let i = 0; i < 14; i++) tell({ battery: .5, charging: true }, 1); assert.equal(tell({ battery: .5, charging: true }, 1), null);
  assert.equal(Antics.senses()({ battery: .1, charging: false }, 1).k, 'low');
});
test('quiet time comes before everything else; unknown values are not guessed', () => {
  assert.equal(Antics.senses()({ focus: true, music: true, battery: .05, charging: false }, 1).k, 'focus'); assert.equal(Antics.senses()({ cpu: null, battery: null }, 1), null); assert.equal(Antics.senses()({ music: true, level: .3 }, 1).level, .3);
});
test('the four toys can be put out and taken away', () => {
  const W = { W: 800, H: 600, px: 300, py: 200, vx: 0, vy: 0, has: true }; for (const k of ['ball', 'firefly', 'thread', 'pot']) { Toys.set(k, W, 580); assert.equal(Toys.kind, k); assert.ok(k === 'ball' ? Toys.ball : Toys.soft(), k); } Toys.set('none', W, 580); assert.ok(!Toys.ball && !Toys.soft());
});
test('a file with an expression is layout 2 and keeps it; without one it stays layout 1', () => {
  const f = e => PetFile.read({ kind: 'pet', v: 1, body: { animal: 'cat', look: { coat: 'white', ...(e ? { eyes: e } : {}) } } }).file; assert.equal(f('squint').v, 2); assert.equal(f('squint').body.look.eyes, 'squint'); assert.equal(f().v, 1);
});
/* ---------- what happens to it ---------- */
const WORLD = (o = {}) => ({ W: 1200, H: 700, px: 600, py: 300, vx: 0, vy: 0, sv: 0, has: true, spot: '#ffffff', reduce: false, muse: 'a', ...o }), animal = (k, w) => { const p = new Pets.Pet(Pets.order.includes(k) ? k : 'made', w, 1); if (!Pets.order.includes(k)) p.dress({ animal: 'made', made: globalThis.Kinds.made(k) }); p.place(600, 500); return p; };
const arrive = (p, v) => { p.re = { top: v, quiet: 0, fall: 0, fright: 9 }; p.speed = 90; Antics.reflex(p, 1 / 60); return p.tl && p.tl.act; };
test('it trips after a run and slips after a flat-out one, and then not again for a while', () => {
  const p = animal('cat', WORLD()); assert.equal(arrive(p, 600), 'trip'); assert.ok(p.re.fall >= 25); p.alert(); p.re.top = 2000; Antics.reflex(p, 1 / 60); assert.equal(p.tl, null); assert.equal(arrive(animal('dog', WORLD()), 1500), 'slip'); assert.ok(!arrive(animal('cat', WORLD()), 200));
});
test('nothing befalls a shelf animal, one asleep, one in the hand, or anyone who asked for less motion', () => {
  for (const [w, o] of [[{ muse: null }, {}], [{ reduce: true }, {}], [{}, { asleep: true }], [{}, { held: true }], [{}, { still: true }]]) assert.ok(!arrive(Object.assign(animal('cat', WORLD(w)), o), 1500), JSON.stringify([w, o]));
});
test('it is up and after the pointer at once when the pointer goes on', () => {
  const w = WORLD(), p = animal('cat', w); arrive(p, 1500); p.tl.time(.6); w.vx = 900; Antics.reflex(p, 1 / 60); assert.equal(p.tl, null);
});
test('a pointer that rushes at a resting animal frightens it; one that passes by, or comes slowly, does not', () => {
  const go = (vx, px, vy = 0) => { const w = WORLD({ px, py: 420 }), p = animal('cat', w); p.re = { top: 0, quiet: 5, fall: 9, fright: -1 }; w.vx = vx; w.vy = vy; Antics.reflex(p, 1 / 60); return p.tl && p.tl.act; };
  assert.equal(go(1800, 420), 'startle'); assert.ok(!go(-1800, 420), 'going away'); assert.ok(!go(300, 420), 'slowly'); assert.ok(!go(1800, 100), 'far off');
});
test('an edge is only an edge when it is near', () => {
  const p = animal('cat', WORLD()); assert.equal(Antics.edge(p), null); p.x = 1100; assert.equal(Antics.edge(p)[0], 1); p.x = 60; assert.equal(Antics.edge(p)[0], -1); p.x = -40; assert.equal(Antics.edge(p), null);
});
test('every animal and drawing yawns and scratches, and every one of the seven ends on its own place', () => {
  for (const k of [...Pets.order, 'owl', 'shark', 'snake', 'crab', 'octopus', 'bee']) for (const a of ['yawn', 'scratch', ...Antics.REFLEXES]) { const p = animal(k, WORLD()); if (a === 'peek') p.x = 1120; const tl = p.perform(a); assert.ok(tl.duration() > 1 && tl.duration() < 9, k + ' ' + a); tl.progress(1); for (const z of ['ox', 'z', 'rot', 'roll', 'spin', 'gape', 'itch', 'flat', 'stare']) assert.ok(Math.abs(p.q[z] % (Math.PI * 2)) < .01, `${k} ${a} leaves ${z}`); assert.ok(!p.facing); assert.ok(k === 'owl' || Antics.of(p).habits.includes('scratch')); }
});
test('eye colour is a word of the look, makes a file layout 2, and is left out of older files', () => {
  const f = PetFile.read({ kind: 'pet', v: 1, body: { animal: 'cat', look: { coat: 'black', eye_color: 'yellow' } } }).file; assert.equal(f.v, 2); assert.equal(PetFile.look(f.body).eye_color, 'yellow'); assert.equal(globalThis.Looks.clean({ animal: 'cat', eye_color: 'plaid' }).eye_color, undefined); assert.match(globalThis.Looks.describe({ animal: 'cat', eye_color: 'yellow' }), /yellow eyes/);
});
