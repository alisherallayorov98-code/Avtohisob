import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from './reportData.js';
import { homeData, debtorsOf, stockOf, netWorth } from './homeData.js';

const NOW = new Date(2026, 11, 22, 15).getTime();
const sale = (id, date, tons, ch, extra = {}) => ({ id, createdAt: NOW, date, tons, pricePerTon: 100, paymentChannel: ch, customer: 'Ali', customerId: 1, ...extra });
const data = {
  salesRows: [sale(1, '22.12.2026', 10, 'naqd'), sale(2, '21.12.2026', 5, 'nasiya'), sale(3, '22.12.2026', 2, 'avans'), sale(9, '01.11.2026', 50, 'naqd')],
  soldRows: [sale(4, '22.12.2026', 1, 'bank')],
  skladRows: [
    { id: 5, type: 'chiqim', date: '22.12.2026', kg: -500, pricePerKg: 0.2, amount: 100, channel: 'naqd', customer: 'Vali' },
    { id: 6, type: 'kirim', date: '22.12.2026', kg: 5000 },
  ],
  cashRows: [
    { id: 10, date: '22.12.2026', amount: 1000, auto: true }, { id: 11, date: '22.12.2026', amount: 100, auto: true },
    { id: 12, date: '22.12.2026', amount: -300 }, { id: 13, date: '22.12.2026', amount: -200, transfer: true },
  ],
  bankRows: [{ id: 14, date: '22.12.2026', amount: 200, transfer: true }],
  incomeRows: [{ id: 15, date: '22.12.2026', amount: 50 }],
};
const from = new Date(2026, 11, 1).getTime(), to = new Date(2026, 11, 22, 23, 59).getTime();

test('pul farqi = kirim − chiqim, hech narsa ikki marta qo\'shilmaydi', () => {
  const r = buildReport(data, from, to);
  assert.equal(r.moneyIn, 1000 + 100 + 50 + 100);   // sotuv + chakana + qo'lda + eski sotuv (bank)
  assert.equal(r.moneyOut, 300);
  assert.equal(r.periodNetCash, r.moneyIn - r.moneyOut);
});

test('chakana sotuv ham sotuvda; to\'lov turlari yig\'indisi jamiga teng', () => {
  const r = buildReport(data, from, to);
  assert.equal(r.sales.totalTons, 18.5);
  assert.equal(r.sales.totalSum, 1900);
  assert.equal(Object.values(r.sales.byChannel).reduce((a, b) => a + b, 0), r.sales.totalSum);
});

test('bosh sahifa va hisobot bir kunda bir xil raqam beradi', () => {
  const h = homeData(data, NOW);
  const r = buildReport(data, new Date(2026, 11, 22).getTime(), to);
  assert.equal(h.today.sum, r.sales.totalSum);
  assert.equal(h.moneyIn - h.moneyOut, r.periodNetCash);
});

test('qarzdorlar mijoz bo\'yicha, eng eski qarz kuni bilan; to\'langani chiqmaydi', () => {
  const d = debtorsOf([
    { id: 1, customer: 'Ali', customerId: 1, date: '12.12.2026', amount: 100, paid: 40 },
    { id: 2, customer: 'Ali aka', customerId: 1, date: '20.12.2026', amount: 10, paid: 0 },
    { id: 3, customer: 'Vali', date: '01.01.2026', amount: 10, paid: 10 },
  ], NOW);
  assert.equal(d.length, 1);
  assert.equal(d[0].sum, 70);
  assert.equal(d[0].days, 10);
});

test('sement necha kunga yetishi: tarix kam bo\'lsa taxmin yo\'q', () => {
  const few = { totalCementBalance: 100, salesRows: [sale(1, '21.12.2026', 5, 'naqd')] };
  assert.equal(stockOf(few, NOW).daysLeft, null);
  const ten = { totalCementBalance: 100, totalSkladKg: 2000, salesRows: [sale(1, '13.12.2026', 50, 'naqd'), sale(2, '22.12.2026', 50, 'naqd')] };
  assert.equal(stockOf(ten, NOW).daysLeft, 10);
});

test('o\'z pulimiz: zavod qarzi va sement puli hisobga olinadi', () => {
  const w = netWorth({ totalCashBalance: 500, totalDebts: 200, totalCementBalance: 3, totalSupplierDebt: 400, totalAdvances: 50,
    recvRows: [{ id: 1, date: '01.12.2026', pricePerTon: 90 }, { id: 2, date: '10.12.2026', pricePerTon: 100 }, { id: 3, date: '20.12.2026', pricePerTon: 999, pending: true }] }, { workerDebt: 10 });
  assert.equal(w.has.cement, 300);
  assert.equal(w.net, 1000 - 460);
});
