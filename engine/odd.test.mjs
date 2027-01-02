// Things put together from parts: every form with every part is a drawing the engine can use, and none is taken for a thing it already knows.
import test from 'node:test'; import assert from 'node:assert/strict'; import './load.mjs';
if (!globalThis.Things) await import('../site/js/things.js').catch(() => import('./things.js'));
const { Things, Drawn, PetFile } = globalThis, { ODD } = Things;
const all = []; for (const form of ODD.form) for (const k of ['base', 'top', 'side', 'mark']) for (const v of ODD[k]) all.push({ form, [k]: v }); ODD.form.forEach((form, i) => { for (let j = 0; j < 12; j++) all.push({ form, base: ODD.base[(i + j) % 5], top: ODD.top[(i + j) % 9], side: ODD.side[(i * 2 + j) % 6], mark: ODD.mark[(i + j * 3) % 8] }); });
test('every combination is a solid drawing with two eyes on it, and fits a pet file', () => {
  for (const o of all) { const t = Things.make('thing', 0, o), n = JSON.stringify(o); assert.ok(t, n); const r = Drawn.analyse(t.strokes, { eyes: t.eyes.map((a) => a.map((q) => q / 10)) }); assert.ok(r && r.solid, n + ' is solid'); assert.ok(r.addEyes && r.W > 20 && r.H > 20 && r.W < 260 && r.H < 260, n); assert.ok(!PetFile.read({ kind: 'pet', v: 1, body: { animal: 'yours', gait: t.gait, strokes: PetFile.pack(t.strokes), look: {} } }).error, n); assert.ok(!r.thing, `${n} is taken for a ${r.thing}`); }
});
test('unknown words fall away, and without a form there is no thing', () => { assert.deepEqual(Things.sane({ form: 'box', base: 'rocket', evil: 1 }), { form: 'box', base: 'none', top: 'none', side: 'none', mark: 'none' }); for (const o of [null, 'box', {}, { form: 'gun' }, { form: 'constructor' }]) assert.equal(Things.sane(o), null); assert.equal(Things.make('thing'), null); });
