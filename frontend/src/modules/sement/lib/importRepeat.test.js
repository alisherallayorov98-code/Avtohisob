import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitRepeated } from './importRepeat.js';

const old = [{ customer: 'Anvar qurilish', amount: 500, date: '01.12.2026' }];

test('fayl qayta yuklansa hamma qatori "avval yozilgan" bo\'ladi', () => {
  const r = splitRepeated([{ customer: ' anvar  Qurilish', amount: 500, date: '01.12.2026' }], old);
  assert.equal(r.fresh.length, 0); assert.equal(r.repeated.length, 1);
});
test('boshqa sana yoki summa — yangi yozuv', () => {
  const r = splitRepeated([{ customer: 'Anvar qurilish', amount: 500, date: '02.12.2026' }, { customer: 'Anvar qurilish', amount: 501, date: '01.12.2026' }], old);
  assert.equal(r.fresh.length, 2);
});
test('bitta eski yozuv faqat bitta qatorni to\'xtatadi', () => {
  const row = { customer: 'Anvar qurilish', amount: 500, date: '01.12.2026' };
  const r = splitRepeated([row, { ...row }], old);
  assert.equal(r.fresh.length, 1); assert.equal(r.repeated.length, 1);
});
test('sanasi yo\'q qator mijoz va summa bo\'yicha, sanasi bori ustun', () => {
  assert.equal(splitRepeated([{ customer: 'Anvar qurilish', amount: 500, date: '' }], old).repeated.length, 1);
  const r = splitRepeated([{ customer: 'Anvar qurilish', amount: 500, date: '' }, { customer: 'Anvar qurilish', amount: 500, date: '01.12.2026' }], old);
  assert.equal(r.repeated[0].date, '01.12.2026'); assert.equal(r.fresh.length, 1);
});
test('bo\'sh kirish yiqilmaydi', () => assert.deepEqual(splitRepeated(null, null), { fresh: [], repeated: [] }));
