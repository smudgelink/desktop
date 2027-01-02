// The anatomy itself: no body that turns into a tube, tails that taper, two ears and two eyes in sight, paws in sight in every pose.
import test from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
const { Pets, Kinds, Gait } = globalThis, HEAD = 8, SIZE = 14, BODY = 1, SKULL = 2, EARS = 4, LEGS = 8, TAIL = 16;
const world = () => ({ W: 9e9, H: 900, px: 0, py: 0, vx: 0, vy: 0, has: true, sv: 0, spot: '#fff', reduce: false });
const BEASTS = ['cat', 'dog', 'mouse', 'rabbit', 'capybara', ...Object.keys(Kinds.KINDS).filter((k) => Kinds.made(k).build === 'beast')];
const make = (k, view = 'above') => { const own = Pets.order.includes(k), p = new Pets.Pet(own ? k : 'made', world(), 1), v = view ? { view } : {}; p.dress(own ? { animal: k, ...v } : { animal: 'made', made: Kinds.made(k), ...v }); p.place(0, 0); p.turned = true; p.yaw = .62; p.lx = .6; p.ly = .1; return p; };
// Solid pieces: screen place, depth and radius at both ends, and the part they belong to.
const pieces = (p) => { let l; p.draw(new Proxy({}, { get: (_, k) => (k === 'model' ? (a) => { l = Array.from(a); } : () => {}), set: () => true })); const o = []; for (let i = HEAD; i + SIZE <= l.length; i += SIZE) if (l[i] === 0) o.push({ a: l.slice(i + 1, i + 5), b: l.slice(i + 5, i + 9), part: l[i + 11] }); return o; };
const ride = (p, v, secs) => { p.still = true; for (let i = 0; i < secs * 60; i++) { p.carried = v / 60 * p.S * p.u; p.vx = v * p.S * p.u; p.update(1 / 60); } };

test('at full speed a body is hardly longer than standing still', () => {
  for (const k of BEASTS) { const p = make(k); ride(p, 1000, 2.5); let most = 0; for (let i = 0; i < 60; i++) { ride(p, 1000, 1 / 60); most = Math.max(most, Math.abs(Gait.pose(p).reach)); } assert.ok(most < 3.2, k + ' stretches by ' + most.toFixed(1)); }
});
test('a long or short tail is thin at its end', () => { for (const k of BEASTS) { const m = Kinds.KINDS[k] && Kinds.made(k); if (m && !['long', 'thick', 'bushy'].includes(m.tail) || k === 'rabbit' || k === 'capybara') continue; const t = pieces(make(k)).filter((q) => q.part === TAIL), most = Math.max(...t.map((q) => q.a[3])); assert.ok(t.at(-1).b[3] < most * .55, k + ' ' + t.at(-1).b[3] + ' of ' + most); } });
test('from the side and coming closer both ears are in sight', () => {
  const two = ['cat', 'dog', 'mouse', 'rabbit', 'fox', 'bear', 'horse'];
  for (const k of two) for (const yaw of [0, .62, 1.57, 2.5, Math.PI]) { const p = make(k); p.yaw = yaw; p.lx = Math.cos(yaw) * .6; const all = pieces(p), skull = all.filter((q) => q.part === SKULL).slice(0, 1).flatMap((q) => [q.a, q.b]), ears = all.filter((q) => q.part === EARS), half = ears.length / 2;
    for (const side of [ears.slice(0, half), ears.slice(half)]) assert.ok(side.some((q) => skull.every((s) => Math.hypot(q.b[0] - s[0], q.b[1] - s[1]) + q.b[3] > s[3] || q.b[2] > s[2])), `${k} at ${yaw} hides an ear`); }
});
test('paws are in sight in every pose', () => {
  const POSE = { rest: {}, sit: { sit: 1 }, loaf: { loaf: 1 }, sleep: { loaf: 1, sleep: 1 }, crouch: { crouch: 1 } };
  for (const k of BEASTS) for (const n in POSE) { const p = make(k); Object.assign(p.q, POSE[n]); const all = pieces(p), over = all.filter((q) => q.part === SKULL || q.part === BODY), paws = all.filter((q) => q.part === LEGS).filter((q) => Math.hypot(q.a[0] - q.b[0], q.a[1] - q.b[1], q.a[2] - q.b[2]) < 5 && q.b[3] < 8);
    const seen = paws.filter((q) => over.every((o) => [o.a, o.b].every((c) => c[2] < q.b[2] || Math.hypot(c[0] - q.b[0], c[1] - q.b[1]) > c[3]))); assert.ok(seen.length >= 2, `${k} ${n} shows ${seen.length} paws`); }
});
