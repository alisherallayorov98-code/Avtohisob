import test from 'node:test';
import assert from 'node:assert/strict';
import { openLoads, likelySales, matchImport, priceEffect, debtAfterPrice, plate } from './loadControl.js';

const NOW = new Date(2026, 11, 22, 15).getTime();
let id = 1;
const d = (n) => new Date(2026, 11, 22 - n).toLocaleDateString('ru-RU');
const load = (n, tons, x = {}) => ({ id: ++id, date: d(n), tons, pricePerTon: 600, source: 'Qizilqum', vehicleNo: '01A' + id, ...x });
const sale = (n, tons, x = {}) => ({ id: ++id, date: d(n), tons, pricePerTon: 700, customer: 'Ali', paymentChannel: 'nasiya', ...x });
const left = (data) => openLoads(data, NOW).map(x => [x.row.id, x.left]);

test('yozilmagan yuk topiladi; yozilgani, omborga tushgani, tasdiqlanmagani chiqmaydi', () => {
  const a = load(2, 30), b = load(2, 30), c = load(1, 30, { toStock: { at: 1 } }), p = load(1, 30, { pending: true });
  assert.deepEqual(left({ recvRows: [a, b, c, p], salesRows: [sale(2, 30, { recvId: b.id })] }), [[a.id, 30]]);
});
test("qisman yozilgan yukda qolgan tonna ko'rinadi, 50 kg farq e'tiborsiz", () => {
  const a = load(1, 30), b = load(1, 30);
  assert.deepEqual(left({ recvRows: [a, b], salesRows: [sale(1, 20, { recvId: a.id }), sale(1, 29.98, { recvId: b.id })], skladRows: [{ type: 'kirim', sourceId: a.id, kg: 5000 }] }), [[a.id, 5]]);
});
test("ombordan sotuv yo'qolgan yukni YASHIRMAYDI", () => {
  const lost = load(3, 30), st = load(2, 30, { toStock: { at: 1 } });
  assert.deepEqual(left({ recvRows: [lost, st], salesRows: [sale(1, 30)] }), [[lost.id, 30]]);
  assert.deepEqual(left({ cementOpening: { tons: 40 }, recvRows: [lost], salesRows: [sale(1, 30)] }), [[lost.id, 30]]);
});
test("omborda yo'q sementdan ortiq sotuv yukni yopadi: avval tonnasi teng, keyin eskisi", () => {
  const a = load(4, 30), b = load(2, 25);
  assert.deepEqual(left({ recvRows: [a, b], salesRows: [sale(2, 25)] }), [[a.id, 30]]);
  assert.deepEqual(left({ recvRows: [a, b], salesRows: [sale(2, 40)] }), [[b.id, 15]]);
});
test("yukka o'xshash sotuv taklif qilinadi", () => {
  const a = load(2, 30), s = sale(1, 30);
  assert.deepEqual(likelySales({ row: a, left: 30 }, [s, sale(1, 20), sale(8, 30), sale(1, 30, { recvId: 5 })]).map(x => x.id), [s.id]);
});
test("fayl ikki marta yuklansa yangi yo'q; narx tuzatilsa farq; bir kunda ikki reys adashmaydi", () => {
  const f = [{ source: 'Q', vehicleNo: '01 А 777 AA', date: d(1), tons: 30, pricePerTon: 600, factoryTime: '10:00' }, { source: 'Q', vehicleNo: '01A777AA', date: d(1), tons: 30, pricePerTon: 600, factoryTime: '18:00' }];
  const db = f.map((x, i) => ({ ...x, id: 900 + i }));
  assert.deepEqual([matchImport(f, db).yangi.length, matchImport(f, db).bor], [0, 2]);
  const r = matchImport([f[0], { ...f[1], pricePerTon: 650 }, { ...f[1], factoryTime: '22:00' }], db);
  assert.equal(r.farq[0].row.id, 901);
  assert.equal(r.farq[0].price, true);
  assert.equal(r.yangi.length, 1);
  assert.deepEqual(matchImport([f[0]], db).faylda_yoq.map(x => x.id), [901]);
});
test('bitta faylda bir xil ikki mashina: ikkalasi ham yangi; narxsiz fayl narxni buzmaydi', () => {
  const f = { source: 'Q', vehicleNo: '01A', date: d(1), tons: 30, pricePerTon: 0, factoryTime: '' };
  assert.equal(matchImport([f, f], []).yangi.length, 2);
  assert.equal(matchImport([f], [{ ...f, id: 1, pricePerTon: 600 }]).bor, 1);
});
test("zavod narxi: qarzga sotilgani farqqa o'zgaradi, puli olingani belgilanadi", () => {
  const a = load(1, 30);
  const r = priceEffect([{ row: a, price: 650 }], [sale(1, 30, { recvId: a.id }), sale(1, 5, { recvId: a.id, paymentChannel: 'naqd' }), sale(1, 5)]);
  assert.deepEqual(r.map(x => [x.to, x.how]), [[750, 'qarz'], [750, 'puli-olingan']]);
});
test("to'lovi bor qarz joyida to'g'rilanadi, ko'p to'langan bo'lsa rad", () => {
  assert.equal(debtAfterPrice({ tons: 10, advanceUsed: 1000 }, { paid: 3000 }, 700), 6000);
  assert.equal(debtAfterPrice({ tons: 10 }, { paid: 6900 }, 650), null);
});
test('davlat raqami kirill/lotin bir xil', () => assert.equal(plate('01 А 777 АА'), plate('01a777aa')));
