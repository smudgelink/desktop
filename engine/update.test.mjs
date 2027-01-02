// The round of 1 January 2027: spider legs, calico and cheeks, thought bubbles.
import test from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
const { PetFile: P, Pets, Looks, Antics, gsap } = globalThis, dt = 1 / 60;
const world = (o = {}) => ({ W: 1400, H: 900, px: 600, py: 400, vx: 0, vy: 0, has: true, sv: 0, spot: '#fff', reduce: false, ...o });
// Counts every drawing call and refuses a number that is not one.
const sheet = () => { const seen = { fills: [], n: 0 }, c = new Proxy({}, { get: (_, k) => (k === 'seen' ? seen : (...a) => { seen.n++; a.forEach((v) => { if (typeof v === 'number') assert.ok(Number.isFinite(v), String(k)); }); }), set: (_, k, v) => { if (k === 'fillStyle') { assert.ok(!/NaN|undefined/.test(String(v)), String(v)); seen.fills.push(v); } return true; } }); return c; };
// The same sheet for the soft style: the engine hands over one flat list of numbers a picture.
const soft = (got) => { const c = sheet(); return new Proxy({}, { get: (_, k) => (k === 'model' ? got : c[k]), set: (_, k, v) => { c[k] = v; return true; } }); };

test('a spider leg never grows longer than a leg: flick, scroll and a jump across the page', () => {
  gsap.ticker.sleep(); const W = world(), p = new Pets.Pet('spider', W, 1); p.place(200, 400); let worst = 0;
  for (let i = 0; i < 600; i++) {
    if (i === 120) { p.tx = 1300; p.ty = 200; } if (i === 260) { p.x = 100; p.y = 800; } W.sv = i > 380 && i < 440 ? 3600 : W.sv * .8; if (i > 380 && i < 440) p.tx = i % 20 < 10 ? 300 : 900;
    p.update(dt); const s = p.S * p.u; for (const a of p.feet) { const d = Math.hypot(a.x - p.x, a.y - p.y) / s; worst = Math.max(worst, d); assert.ok(Number.isFinite(d)); }
  }
  assert.ok(worst < 66, 'longest leg ' + worst.toFixed(1)); // home is at most 33.5 away, and a foot may be 30 from home
});
test('a spider still walks: it takes steps and its feet rest in between', () => {
  const W = world(), p = new Pets.Pet('spider', W, 1); p.place(200, 400); p.tx = 700; p.ty = 400; let steps = 0, rest = 0, was = null; for (let i = 0; i < 150; i++) { p.update(dt); const up = p.feet.map((a) => a.u < 1); if (was) up.forEach((u, k) => { if (u && !was[k]) steps++; if (!u) rest++; }); was = up; } assert.ok(steps > 12, 'steps ' + steps); assert.ok(rest > 100, 'resting feet ' + rest);
});

const calico = { coat: 'white', marks: 'orange', marks2: 'black', pattern: 'calico', cheeks: 'lines', eyes: 'squint', mood: 'grumpy', wear: [{ item: 'collar', color: 'red' }] };
test('calico and red cheeks survive the file, are layout 2, and old files stay as they were', () => {
  const f = P.read({ kind: 'pet', v: 2, body: { animal: 'cat', look: calico } }).file, l = P.look(f.body); assert.equal(f.v, 2); assert.deepEqual([l.pattern, l.marks2, l.cheeks, l.wear, l.mood], ['calico', 'black', 'lines', 'collar', 'grumpy']);
  for (const k of ['cheeks', 'pattern', 'marks2']) assert.equal(P.read({ kind: 'pet', v: 1, body: { animal: 'cat', look: { [k]: calico[k] } } }).file.v, 2, k); const old = P.read({ kind: 'pet', v: 1, body: { animal: 'cat', look: { coat: 'white', marks: 'orange' } } }).file; assert.equal(old.v, 1); assert.deepEqual(Object.keys(old.body.look), ['coat', 'marks']);
  assert.deepEqual(Looks.trim({ pattern: 'zebra', cheeks: 'green', marks2: 'no' }), {}); assert.match(Looks.describe(l), /orange and black calico patches, red lines on the cheeks/);
});
test('calico is drawn in both colours, in every pose, and only on a calico cat', () => {
  const colours = (look) => { const p = new Pets.Pet('cat', world(), 1), c = sheet(); p.dress({ animal: 'cat', ...look }); p.place(300, 400); for (const q of [{}, { sit: 1 }, { loaf: 1, sleep: 1 }]) { Object.assign(p.q, q); p.update(dt); p.draw(c); } return new Set(c.seen.fills); };
  const on = colours({ ...calico, marks2: 'brown', wear: 'collar', wear_color: 'red' }), off = colours({ coat: 'white' }); assert.ok(on.has(Looks.COLORS.orange)); assert.ok(on.has(Looks.COLORS.brown)); // black would prove nothing, ink is everywhere
 assert.ok(on.has('#e0555a'), 'cheek lines'); assert.ok(!off.has(Looks.COLORS.orange)); assert.ok(!off.has('#e0555a'));
});

// The pointer goes round p at `per` rounds a second for `secs` seconds; way(t) can bend the path.
const round = (p, W, secs, way) => { for (let i = 0; i < secs * 60; i++) { const [x, y] = way(i * dt); W.px = x; W.py = y; p.tx = p.x; p.ty = p.y; p.update(dt); if (p.dizzy) return i * dt; } return null; };
const ring = (per, r = 90) => (t) => [600 + Math.cos(t * per * Math.PI * 2) * r, 400 + Math.sin(t * per * Math.PI * 2) * r];
test('circles make it dizzy, both ways round; a shake, a straight line and a slow circle do not', () => {
  const fresh = (o = {}, look) => { const W = world({ muse: 'abcdefghijklmnopqrstuv', ...o }), p = new Pets.Pet('cat', W, 1); if (look) p.dress(look); p.place(600, 500); return [p, W]; };
  for (const per of [1.6, -1.6]) { const [p, W] = fresh(), at = round(p, W, 5, ring(per)); assert.ok(at > 1 && at < 3.5, `${per}: ${at}`); p.draw(sheet()); for (let i = 0; i < 60 * 8; i++) p.update(dt); assert.equal(p.dizzy, 0); assert.ok(Math.abs(p.a.rot) < .2, 'steady again'); }
  const no = { shake: (t) => [600 + Math.sin(t * 22) * 90, 400 + Math.sin(t * 3) * 6], line: (t) => [100 + t * 250, 300], slow: ring(.3) }; for (const [k, way] of Object.entries(no)) { const [p, W] = fresh(); assert.equal(round(p, W, 5, way), null, k); }
  const [calm, CW] = fresh({ reduce: true }); assert.equal(round(calm, CW, 5, ring(1.6)), null); const [shelf, SW] = fresh({ muse: undefined }); assert.equal(round(shelf, SW, 5, ring(1.6)), null);
});

test('ink is always seen from the side, wherever it goes', () => {
  for (const kind of ['cat', 'dog', 'rabbit', 'duck', 'spider']) {
    const p = new Pets.Pet(kind, world(), 1); p.place(600, 400);
    for (let a = 0; a < 8; a++) { p.tx = 600 + Math.cos(a * Math.PI / 4) * 500; p.ty = 400 + Math.sin(a * Math.PI / 4) * 380; for (let i = 0; i < 20; i++) { p.update(dt); assert.equal(p.cam, 0); assert.ok(p.yaw === 0 || p.yaw === Math.PI, kind); } p.draw(sheet()); }
  }
});
const SOFT = { view: 'above' }, apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
test('soft 3D turns to face where it goes, in every direction, the short way round', () => {
  for (const kind of ['cat', 'dog', 'rabbit', 'duck', 'frog', 'mouse', 'capybara']) for (let a = 0; a < 8; a++) {
    const W = world(), p = new Pets.Pet(kind, W, 1); p.dress({ animal: kind, ...SOFT }); p.place(700, 450); const u = a * Math.PI / 4; let worst = 0, was = p.yaw; p.tx = 700 + Math.cos(u) * 3000; p.ty = 450 + Math.sin(u) * 3000;
    for (let i = 0; i < 45; i++) { p.update(dt); if (i > 1) worst = Math.max(worst, apart(p.yaw, was)); was = p.yaw; } const want = Math.atan2((p.ty - p.y) / globalThis.Above.SE, p.tx - p.x);
    assert.ok(apart(p.yaw, want) < .35, `${kind} ${a}: faces ${p.yaw.toFixed(2)}, goes ${want.toFixed(2)}`); assert.ok(worst < .8, `${kind} ${a}: no jump, ${worst}`);
  }
});
test('every animal has a real soft model: it has parts on both sides, it turns, and it keeps its own look', () => {
  const all = [...Pets.order.filter((k) => k !== 'yours').map((k) => [k, { animal: k }]), ...Object.keys(globalThis.Kinds.KINDS).map((k) => [k, { animal: 'made', made: globalThis.Kinds.made(k) }])]; assert.ok(all.length > 100);
  for (const [name, l] of all) {
    const p = new Pets.Pet(l.animal, world(), 1); p.dress({ ...l, ...SOFT, wear: 'scarf', eyes: 'wide' }); p.place(700, 450); const made = JSON.stringify(p.made), look = JSON.stringify(p.look), lists = [];
    for (const q of [{}, { sit: 1 }, { loaf: 1, sleep: 1 }, { roll: 1.5 }, { rot: -.5 }]) { Object.assign(p.q, { sit: 0, loaf: 0, sleep: 0, roll: 0, rot: 0 }, q); p.draw(soft(() => {})); } Object.assign(p.q, { sit: 0, loaf: 0, sleep: 0, roll: 0, rot: 0 });
    for (const yaw of [0, 1.57, 3.14, 4.71]) { p.yaw = yaw; let n = 0; p.draw(soft((list) => { n++; lists.push(list.slice()); })); assert.equal(n, 1, name); }
    for (const list of lists) { assert.equal(list.length, globalThis.Above.HEAD + list[0] * globalThis.Above.SIZE, name); assert.ok(list[0] > 8 && list[0] < 700, `${name}: ${list[0]} pieces`); assert.ok(list.every(Number.isFinite), name); }
    const wide = lists.map((v) => v[3] - v[1]); assert.ok(Math.abs(wide[0] - wide[1]) > 1 || name.match(/jelly|octopus|spider|crab|ladybug|snail/) || JSON.stringify(lists[0]) !== JSON.stringify(lists[1]), name);
    assert.equal(JSON.stringify(p.made), made, name); assert.equal(JSON.stringify(p.look), look, name);
  }
});
test('the style is the visitor\'s choice, travels in the file, and is ink when nobody chose', () => {
  const old = P.blank('cat'); assert.equal(old.body.look.view, undefined); const p = new Pets.Pet('cat', world(), 1); p.dress(P.look(old.body)); assert.equal(p.above, false);
  const f = P.read({ kind: 'pet', v: 2, body: { animal: 'dog', look: SOFT } }).file; assert.equal(f.body.look.view, 'above'); assert.equal(P.look(f.body).view, 'above'); assert.deepEqual(Looks.VIEWS, ['above']); assert.match(Looks.describe({ animal: 'dog', view: 'above' }), /3D/); assert.deepEqual(Looks.trim({ view: 'sideways' }), {});
  const again = P.read(JSON.parse(P.write(f))).file; assert.equal(P.fingerprint(again.body), P.fingerprint(f.body));
});
test('handled roughly again and again, every animal gets dizzy, cross and limp, and gets over it', () => {
  for (const kind of ['cat', 'duck', 'frog', 'spider', 'butterfly', 'whale']) for (const view of [undefined, 'above']) {
    const own = Pets.order.includes(kind), W = world({ muse: 'x' }), p = new Pets.Pet(own ? kind : 'made', W, 1); p.dress({ ...(own ? { animal: kind } : { animal: 'made', made: globalThis.Kinds.made(kind) }), view }); p.place(600, 500); let cross = 0, limp = 0;
    for (let i = 0; i < 9; i++) Antics.rough(p, .9); for (let i = 0; i < 60 * 6; i++) { p.update(dt); gsap.updateRoot && gsap.updateRoot(i * dt); limp = Math.max(limp, p.limp); cross = Math.max(cross, p.cross || 0); if (i % 20 === 0) p.draw(view ? soft(() => {}) : sheet()); } assert.ok(limp > .8, `${kind} limps: ${limp}`);
    for (let i = 0; i < 60 * 70; i++) { p.update(dt); cross = Math.max(cross, p.cross || 0); } assert.ok(cross > .5, `${kind} is cross: ${cross}`); assert.equal(p.limp, 0, kind + ' is well again'); assert.ok(p.sore < .1, kind);
  }
});
test('every animal turns all the way round without losing a part or changing its own look', () => {
  const all = [...Pets.order.map((k) => [k, { animal: k }]), ...Object.keys(globalThis.Kinds.KINDS).map((k) => [k, { animal: 'made', made: globalThis.Kinds.made(k) }])]; assert.ok(all.length > 100);
  for (const [name, l] of all) {
    const p = new Pets.Pet(l.animal, world(), 1); p.dress({ ...l, wear: 'scarf', eyes: 'wide' }); p.place(700, 450); const made = JSON.stringify(p.made), look = JSON.stringify(p.look);
    for (let a = 0; a < 8; a++) { p.tx = 700 + Math.cos(a * Math.PI / 4) * 600; p.ty = 450 + Math.sin(a * Math.PI / 4) * 400; for (let i = 0; i < 14; i++) p.update(dt); const c = sheet(); p.draw(c); assert.ok(c.seen.n > 30, name); }
    assert.equal(JSON.stringify(p.made), made, name); assert.equal(JSON.stringify(p.look), look, name); assert.ok(Number.isFinite(p.yaw) && Number.isFinite(p.cam), name);
  }
});
test('what it is given: every animal does it to the end, once, and is itself afterwards', () => {
  const { Treats } = globalThis, all = [...Pets.order, ...Object.keys(globalThis.Kinds.KINDS).filter((_, i) => i % 9 === 0)];
  for (const k of all) for (const kind of Treats.KINDS) {
    const made = !Pets.order.includes(k), p = new Pets.Pet(made ? 'made' : k, world(), 1); p.dress(made ? { animal: 'made', made: globalThis.Kinds.made(k) } : { animal: k }); p.place(500, 600); p.tx = 500; p.ty = 600; let ends = []; assert.ok(p.give(kind, (t) => ends.push(t)), `${k} ${kind}`); assert.ok(p.treat);
    const long = p.tl.duration(); assert.ok(long < 75, `${k} ${kind}: ${long}`); p.tl.pause(); for (let i = 0; i <= 24; i++) { p.tl && p.tl.time(Math.min(long - .001, long * i / 24)); p.tx = 900; p.update(dt); p.draw(sheet()); assert.ok(Math.abs(p.x - 500) < 4, `${k} stays where it eats`); } p.tl.time(long); p.tl && p.tl.totalTime(long + 1); if (p.treat) Treats.stop(p);
    assert.deepEqual(ends, [false]); assert.equal(p.treat, null); for (let i = 0; i < 90; i++) { p.update(dt); p.draw(sheet()); } assert.ok(!p.gone, 'cleared away');
  }
});
test('a click answers the break reminder; a hand takes it away unanswered; an unknown treat is refused', () => {
  const make = () => { const p = new Pets.Pet('cat', world(), 1); p.place(500, 600); return p; }, said = [], p = make(); p.give('laptop', (t) => said.push(t)); p.click(500, 560); p.w.px = 500; const q = make(); q.give('laptop', (t) => said.push(t)); q.w.px = 900; q.click(900, 200); q.grab(); q.shake(); assert.ok(q.treat && !q.held, 'work beside it does not count'); q.w.px = 500; q.w.py = 570; q.grab(); assert.deepEqual(said, [true, false]); assert.equal(make().give('cake'), false);
  const r = make(); r.w.reduce = true; assert.ok(r.give('box')); r.draw(sheet()); globalThis.Treats.stop(r);
});
test('fetch: a thrown ball is caught, carried to the pointer and put down', () => {
  const { Toys } = globalThis, W = world({ px: 1100, py: 500 }), floor = 800, p = new Pets.Pet('dog', W, 1); p.place(300, floor); Toys.set('none', W, floor); Toys.set('ball', W, floor); const b = Toys.ball; b.held = false; b.thrown = true; b.x = 500; b.y = floor - 20; b.vx = 60; b.vy = 0; W.px = 1100; let carried = 0, last = 0;
  for (let i = 0; i < 60 * 12; i++) { const l = Toys.lure(p, floor); p.tx = l ? l[0] : p.x; p.ty = l ? l[1] : floor; p.update(dt); Toys.step(dt, W, p, floor, false, 1); if (b.carry > 0) { carried++; last = b.x; } } Toys.set('none', W, floor);
  assert.ok(carried > 20, 'frames carried ' + carried); assert.ok(last > 700, 'brought towards the pointer: ' + last);
  assert.ok(carried < 60 * 5, 'let go on arriving, not when the time is up: ' + carried);
});

test('a hand that slows down just before it opens still throws; one that has come to rest puts the ball down', () => {
  const { Toys } = globalThis, go = (pause) => { const W = world({ px: 700, py: 500 }), floor = 800; Toys.set('none', W, floor); Toys.set('ball', W, floor); const b = Toys.ball; Toys.grab(); for (let i = 0; i < 12; i++) { W.px += 14; W.vx = 840; W.vy = -200; Toys.step(dt, W, null, floor, true, 0); } W.vx = W.vy = 0; for (let i = 0; i < pause; i++) Toys.step(dt, W, null, floor, true, 0); Toys.step(dt, W, null, floor, false, 0); const r = [b.thrown, Math.round(b.vx)]; Toys.set('none', W, floor); return r; };
  assert.equal(go(2)[0], true); assert.ok(go(2)[1] > 700); assert.equal(go(20)[0], false);
});
test('the ball in the mouth can be taken out of it and thrown again', () => {
  const { Toys } = globalThis, W = world({ px: 1100, py: 500 }), floor = 800; Toys.set('none', W, floor); Toys.set('ball', W, floor); const b = Toys.ball; b.carry = 5; Toys.grab(); Toys.step(dt, W, null, floor, true, 0); assert.ok(b.held && !b.carry); Toys.set('none', W, floor);
});

test('every thought can be drawn', () => { for (const [k, f] of Object.entries(Antics.THINGS)) for (const t of [0, .7, 3.1, 50]) { const c = sheet(); f(c, t); assert.ok(c.seen.n > 3, k); } });
test('an idle animal thinks of different things; a busy, sleeping or shelf animal keeps quiet', () => {
  const live = new Pets.Pet('cat', world({ muse: 'abcdefghijklmnopqrstuv' }), 1), about = new Set(), dice = Math.random; let n = 7; Math.random = () => (n = n * 16807 % 2147483647) / 2147483647; /* the same dice every time: a run of bad luck is not a fault */ live.dress({ animal: 'cat', wear: 'scarf' }); live.place(500, 500); let shown = 0, spells = 0, was = false;
  for (let i = 0; i < 60 * 180; i++) { live.tx = live.x; live.ty = live.y; live.update(dt); const m = live.muse; if (m) { shown++; about.add(m.paint.about.join('+')); } if (m && !was) spells++; was = !!m; if (i % 300 === 0) live.draw(sheet()); }
  assert.ok(spells >= 9, 'bubbles ' + spells); assert.ok(about.size >= spells * .6, 'different ' + about.size); assert.ok(shown < 60 * 180 * .7, 'not all the time');
  const quiet = new Pets.Pet('cat', world(), 1); quiet.place(500, 500); for (let i = 0; i < 1800; i++) quiet.update(dt); assert.ok(!quiet.muse); assert.equal(Antics.dreamt(quiet), null);
  const calm = new Pets.Pet('cat', world({ muse: 'x', reduce: true }), 1); calm.place(500, 500); for (let i = 0; i < 1800; i++) calm.update(dt); assert.ok(!calm.muse);
  live.muse = null; live.asleep = true; live.q.sleep = live.q.dream = 1; for (let i = 0; i < 600; i++) live.update(dt); assert.ok(!live.muse); live.draw(sheet()); Math.random = dice;
});
test('each pet has one thing it keeps coming back to, and it does not change', () => { const ids = Array.from({ length: 60 }, () => P.id()), f = ids.map(Antics.fixation); assert.deepEqual(ids.map(Antics.fixation), f); assert.ok(new Set(f).size > 10); f.forEach((k) => assert.ok(Antics.THINGS[k], k)); });
