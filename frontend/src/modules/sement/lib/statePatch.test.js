import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyChange, diffChanges, diffKey, rebase, same, withDelta } from './statePatch.js';

const cases = JSON.parse(readFileSync(new URL('../../../../../backend/src/modules/sement/lib/__fixtures__/patch-cases.json', import.meta.url)));
const apply = (s, ch) => ch.reduce((o, c) => ({ ...o, [c.key]: applyChange(o[c.key], c) }), { ...s });

for (const c of cases) test(c.name, () => {
  assert.deepEqual(apply(c.server, JSON.parse(JSON.stringify(diffChanges(c.base, c.mine)))), c.want);
});

test("o'zgarmagan holatdan hech narsa yuborilmaydi", () => {
  const s = { a_rows: [{ id: 1, x: 1 }], m: { k: 1 }, l: ['a'] };
  assert.deepEqual(diffChanges(s, { a_rows: [{ x: 1, id: 1, y: undefined }], m: { k: 1 }, l: ['a'] }), []);
});
test("ming qatordan bittasi o'zgarsa faqat o'sha maydon ketadi", () => {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ id: i, p: 1, n: 'x' }));
  assert.deepEqual(diffKey('sales_rows', rows, rows.map(r => (r.id === 5 ? { ...r, p: 2 } : r))), { key: 'sales_rows', set: [{ id: 5, f: { p: 2 } }] });
});
test("qarz summasi to'lovga mos kelmasa, aniq qiymat ham yuboriladi", () => {
  const d = diffKey('debt_rows', [{ id: 1, paid: 5, payments: [] }], [{ id: 1, paid: 50, payments: [{ id: 2, amount: 10 }] }]);
  assert.equal(d.set[0].f.paid, 50);
});
test('server javobi: tegilgan qator yangilanadi, qolganlari o\'sha obyekt', () => {
  const s = { r: [{ id: 1, a: 1 }, { id: 2, a: 1 }, { id: 3 }] };
  const out = withDelta(s, { rows: { r: { up: [{ id: 2, a: 9 }, { id: 4 }], del: [3] } } });
  assert.deepEqual(out.r, [{ id: 1, a: 1 }, { id: 2, a: 9 }, { id: 4 }]);
  assert.equal(out.r[0], s.r[0]);
  assert.equal(withDelta(s, { rows: { r: { up: [{ a: 1, id: 2 }], del: [77] } } }).r, s.r);
});
test("so'rov ketayotganda kiritilgan yozuv yo'qolmaydi", () => {
  const sent = [{ id: 1, p: 1, n: '' }], local = [{ id: 1, p: 1, n: 'izoh' }, { id: 2 }], remote = [{ id: 1, p: 7, n: '' }, { id: 5 }];
  assert.deepEqual(rebase('sales_rows', sent, local, remote), [{ id: 1, p: 7, n: 'izoh' }, { id: 5 }, { id: 2 }]);
  assert.equal(rebase('sales_rows', sent, sent, remote), remote);
});
test('tasodifiy sinov: farq qo\'llansa aynan o\'sha holat chiqadi', () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  for (let k = 0; k < 300; k++) {
    const mk = (i) => ({ id: i, amount: rnd(50), paid: 0, payments: [], ...(rnd(2) ? { note: 'n' + rnd(3) } : {}) });
    const pay = (r) => { const p = { id: 1000 + rnd(9999) * 10 + k, amount: 1 + rnd(9) }; return { ...r, paid: r.paid + p.amount, payments: [...r.payments, p] }; };
    const base = { debt_rows: Array.from({ length: rnd(8) }, (_, i) => pay(mk(i))) };
    const mine = { debt_rows: base.debt_rows.filter(() => rnd(5)).map(r => (rnd(2) ? pay(r) : rnd(2) ? { ...r, amount: rnd(50) } : r)).concat(rnd(2) ? [mk(500)] : []) };
    assert.ok(same(apply(base, JSON.parse(JSON.stringify(diffChanges(base, mine)))), mine));
  }
});
