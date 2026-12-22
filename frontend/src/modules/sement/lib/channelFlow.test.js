import test from 'node:test';
import assert from 'node:assert/strict';
import { channelFlow, flowIn, flowOut } from './channelFlow.js';
import { bankKey, splitImported, writtenByHand } from './bankImport.js';

const data = {
  channel: 'bank',
  rows: [
    { id: 1, date: '01.12.2026', amount: 500, auto: true, sourceType: 'debt_payment', customer: 'Ali', desc: "🔗 Qarz to'lovi: Ali" },
    { id: 2, date: '03.12.2026', amount: -200, auto: true, sourceType: 'salary', desc: '🔗 Oylik: Sardor' },
    { id: 3, date: '02.12.2026', amount: -50, transfer: true, transferId: 9, desc: "↔️ Bank → Naqd" },
  ],
  incomeRows: [{ id: 4, date: '04.12.2026', amount: 70, desc: "O'tkazma" }],
  expenseRows: [{ id: 5, date: '05.12.2026', amount: 30, desc: 'Komissiya' }],
  soldRows: [{ id: 6, date: '01.12.2026', tons: 2, pricePerTon: 100, paymentChannel: 'bank', customer: 'Vali' }, { id: 7, tons: 9, pricePerTon: 9, paymentChannel: 'naqd' }],
};

test("hamma manba bitta ro'yxatda, yangi sana tepada, kirdi − chiqdi qoldiq farqiga teng", () => {
  const l = channelFlow(data);
  assert.deepEqual(l.map(r => r.id), [5, 4, 2, 3, 6, 1]);
  assert.equal(flowIn(l) - flowOut(l), 500 - 200 - 50 + 70 - 30 + 200);
});

test('kim va nima uchun ekani izohdan olinadi', () => {
  const by = Object.fromEntries(channelFlow(data).map(r => [r.id, r]));
  assert.deepEqual([by[2].who, by[2].what, by[2].note], ['Sardor', 'Oylik', '']);
  assert.deepEqual([by[1].who, by[1].what], ['Ali', "Qarz to'lovi"]);
  assert.equal(by[3].what, "Ko'chirish");
  assert.equal(by[4].note, "O'tkazma");
});

const f = (o) => ({ date: '01.12.2026', type: 'kirim', amount: 100, orgName: 'BARAKA', naznachenie: 'sement uchun', ...o });

test('bank fayli qayta yuklansa takror qator tashlanadi, haqiqiy ikkita bir xil to\'lov qoladi', () => {
  const r = splitImported([f(), f(), f({ amount: 200 })], [bankKey(f()), undefined]);
  assert.equal(r.old.length, 1);
  assert.deepEqual(r.fresh.map(x => x.amount), [100, 200]);
  assert.notEqual(bankKey(f()), bankKey(f({ type: 'chiqim' })));
});

test("qo'lda yozilgan pul topiladi, bank faylidan kelgani va uzoq sanasi topilmaydi", () => {
  const list = channelFlow({ channel: 'bank', rows: [{ id: 1, date: '03.12.2026', amount: 100 }] });
  assert.equal(writtenByHand(f(), list)?.id, 1);
  assert.equal(writtenByHand(f({ type: 'chiqim' }), list), null);
  assert.equal(writtenByHand(f({ date: '20.12.2026' }), list), null);
  assert.equal(writtenByHand(f(), channelFlow({ channel: 'bank', rows: [{ id: 1, date: '03.12.2026', amount: 100, bankKey: 'x' }] })), null);
});
