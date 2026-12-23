// Bog'lanishlar testi: bir joyga yozilgan narsa boshqa hamma joyga to'g'ri tushadimi, tuzatilsa ergashadimi,
// o'chirilsa hammasi joyiga qaytadimi. Haqiqiy DataContext.jsx va server qoidalari ishlaydi (lib/testing/host.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeClock, openApp, makeServer } from './testing/host.js';
import { measure, diff, problems, rowsOf } from './testing/check.js';

const N = '450 Qoplik', N2 = '550 Qoplik';
const last = (rows) => rows[rows.length - 1];

/** Ishlab turgan kichik korxona: pul, ombor, mijozlar, zavod yuki, haydovchi, ishchi */
async function shop(opts = {}) {
  const clock = opts.clock || makeClock();
  const app = await openApp({ clock, ...opts });
  const go = (f) => app.do(f);
  go(d => d.setCashOpening({ date: '01.12.2026', amount: 50e6 }));
  go(d => d.setBankOpening({ date: '01.12.2026', amount: 100e6 }));
  go(d => d.setClickOpening({ date: '01.12.2026', amount: 5e6 }));
  go(d => d.setCementOpening({ date: '01.12.2026', tons: 100 }));
  go(d => ['Akmal', 'Bobur', 'Vali'].forEach(name => d.addCustomer({ name })));
  go(d => d.addWarehouse('Ikkinchi ombor'));
  go(d => d.addRecvRow({ source: 'Kizilkum', tons: 30, pricePerTon: 600000, cementType: N, vehicleNo: '01A111AA', contractNo: 'T-1', factoryTime: '30.11.2026 10:30' }));
  go(d => d.addRecvRow({ source: 'Ohangaron', tons: 20, pricePerTon: 590000, cementType: N2, vehicleNo: '01B222BB' }));
  go(d => d.addDriver('Hamid', '01C333CC'));
  go(d => d.addWorker('Sardor', 4e6));
  clock.tick(1000);
  const ok = (why) => assert.deepEqual(problems(app.d, clock.now()), [], why);
  const id = { load: app.d.recvRows[0].id, load2: app.d.recvRows[1].id, wh2: app.d.warehouses[1].id, driver: app.d.drivers[0].id, worker: app.d.workers[0].id };
  /** Amalni bajaradi va qoldiqlar aynan shuncha o'zgarganini tekshiradi */
  const step = (why, f, want) => {
    const was = measure(app.d), before = JSON.stringify(rowsOf(app.d));
    const res = go(d => f(d, id));
    ok(why);
    assert.deepEqual(diff(was, measure(app.d)), want, why);
    if (want && !Object.keys(want).length && res === false) assert.equal(JSON.stringify(rowsOf(app.d)), before, `${why}: rad etilgan amal hech narsani o'zgartirmasin`);
    return res;
  };
  /** Rad etilishi kerak: hech narsa o'zgarmaydi, xodimga sababi aytiladi */
  const refuse = (why, f, words) => {
    const said = app.said.length, before = JSON.stringify(rowsOf(app.d)), res = go(d => f(d, id));
    assert.ok(!res, `${why}: rad etilmadi`);
    assert.equal(JSON.stringify(rowsOf(app.d)), before, `${why}: rad etilgan amal hech narsani o'zgartirmasin`);
    assert.ok(app.said.length > said, `${why}: sababi aytilmadi`);
    if (words) assert.match(app.said.slice(said).join(' '), words, why);
  };
  /** Yozish, keyin bekor qilish: hammasi avvalgi holatga qaytadi */
  const there = (why, f, want, back) => {
    const was = measure(app.d);
    const res = step(why, f, want);
    step(`${why} — bekor qilish`, d => back(d, res), diff(measure(app.d), was));
    assert.deepEqual(measure(app.d), was, `${why}: bekor qilingach hammasi avvalgidek`);
  };
  ok('boshlanish');
  return { app, clock, id, step, refuse, there, ok, go };
}
const SALE = (x = {}) => ({ customer: 'Akmal', tons: 10, pricePerTon: 700000, paymentChannel: 'nasiya', ...x });

test('zavod yuki: ombor, sement turi va zavod qarziga tushadi, tuzatilsa va o\'chirilsa ergashadi', async () => {
  const { app, id, step, there, refuse } = await shop();
  there('yuk', d => d.addRecvRow({ source: 'Kizilkum', tons: '12,5', pricePerTon: 600000, cementType: N }),
    { sement: 12.5, 'ombor Asosiy sklad': 12.5, [`tur ${N}`]: 12.5, zavodQarzi: 7.5e6, 'Kizilkum ga qarz': 7.5e6 }, (d, r) => { assert.equal(d.deleteRecvRow(r.id), true, 'o\'chirildi deb qaytishi shart'); });
  step('yuk narxi', d => d.updateRecvRow(id.load, { pricePerTon: '610000' }), { zavodQarzi: 3e5, 'Kizilkum ga qarz': 3e5 });
  step('yuk tonnasi', d => d.updateRecvRow(id.load, { tons: '31' }), { sement: 1, 'ombor Asosiy sklad': 1, [`tur ${N}`]: 1, zavodQarzi: 610000, 'Kizilkum ga qarz': 610000 });
  step('boshqa omborga', d => d.updateRecvRow(id.load, { warehouseId: id.wh2 }), { 'ombor Asosiy sklad': -31, 'ombor Ikkinchi ombor': 31 });
  assert.equal(app.d.recvRows[0].date, '30.11.2026');
  step('sotuv', d => d.addSaleRow(SALE({ recvId: id.load, warehouseId: id.wh2, cementType: N, tons: 30 })), { sement: -30, 'ombor Ikkinchi ombor': -30, [`tur ${N}`]: -30, qarz: 21e6, 'Akmal qarzi': 21e6, 'Akmal oldi': 30 });
  refuse('sotilganidan kam tonna', d => d.updateRecvRow(id.load, { tons: 20 }), /chiqarilgan: 30/);
  refuse('sotilgan yukni o\'chirish', d => d.deleteRecvRow(id.load), /sotuv/);
});

test('fayldan kelgan yuk tasdiqlanmaguncha hech qaysi qoldiqqa kirmaydi', async () => {
  const { app, step } = await shop();
  step('fayl', d => d.importRecvRows([{ source: 'Kizilkum', tons: 25, pricePerTon: 600000, cementType: N, factoryTime: '05.12.2026 08:00' }]), {});
  assert.equal(last(app.d.recvRows).date, '05.12.2026');
  step('tasdiqlash', d => d.verifyRecvRow(last(d.recvRows).id, {}), { sement: 25, 'ombor Asosiy sklad': 25, [`tur ${N}`]: 25, zavodQarzi: 15e6, 'Kizilkum ga qarz': 15e6 });
});

test('zavod vaqti qanday yozilsa ham kuni to\'g\'ri o\'qiladi va sotuvga o\'tadi', async () => {
  const { app, go } = await shop();
  for (const [t, day] of [['05.12.2026 14:30', '05.12.2026'], ['05.12.2026', '05.12.2026'], ['22.11.2026 10:30', '22.11.2026'], ['2026-11-07 09:10', '07.11.2026'], ['46361.43', '05.12.2026'], ['ertalab', '01.12.2026'], ['', '01.12.2026']]) {
    assert.equal(go(d => d.addRecvRow({ source: 'Z', tons: 1, factoryTime: t })).date, day, `yuk: ${t}`);
    assert.equal(go(d => d.addSaleRow(SALE({ tons: 1, date: t, factoryTime: t }))).date, day, `sotuv: ${t}`);
  }
  assert.ok(app.d);
});

test('yuk tuzatilsa undan qilingan sotuv, qarz va kilolab sement ham ergashadi', async () => {
  const { app, id, step, refuse, ok } = await shop();
  const s = step('sotuv', d => d.addSaleRow(SALE({ recvId: id.load, warehouseId: d.defaultWhId, cementType: N, vehicleNo: '01A111AA', contractNo: 'T-1', date: '30.11.2026 10:30', factoryTime: '30.11.2026 10:30' })),
    { sement: -10, 'ombor Asosiy sklad': -10, [`tur ${N}`]: -10, qarz: 7e6, 'Akmal qarzi': 7e6, 'Akmal oldi': 10 });
  step('5 tonnasi kilolab skladga', d => d.addSkladKirim(id.load, 5000, '', N), { sement: -5, 'ombor Asosiy sklad': -5, [`tur ${N}`]: -5, kilo: 5000, [`kilo ${N}`]: 5000 });
  step('ombor va tur xato ekan', d => d.updateRecvRow(id.load, { warehouseId: id.wh2, cementType: N2, vehicleNo: '01Z999ZZ', contractNo: 'T-77', factoryTime: '29.11.2026 09:00' }),
    { 'ombor Asosiy sklad': -15, 'ombor Ikkinchi ombor': 15, [`tur ${N}`]: -15, [`tur ${N2}`]: 15, [`kilo ${N}`]: -5000, [`kilo ${N2}`]: 5000 });
  const sale = app.d.salesRows[0], debt = app.d.debtRows[0];
  assert.deepEqual([sale.warehouseId, sale.cementType, sale.vehicleNo, sale.contractNo, sale.date], [id.wh2, N2, '01Z999ZZ', 'T-77', '29.11.2026']);
  assert.deepEqual([debt.date, debt.contractNo, debt.factoryTime], ['29.11.2026', 'T-77', '29.11.2026 09:00']);
  assert.match(debt.note, /01Z999ZZ/); assert.match(debt.note, /T-77/);
  refuse('yukda qolganidan ko\'p skladga', d => d.addSkladKirim(id.load, 16000, '', N2), /qolgani: 15/);
  refuse('yukda qolganidan ko\'p sotish', d => d.addSaleRow(SALE({ recvId: id.load, tons: 16 })), /15 tonna qolgan/);
  refuse('sotuv tonnasini yukdan oshirish', d => d.updateSaleRow(s.id, { tons: 26 }), /25 tonna qolgan/);
  step('kilolab sotuv', d => d.addSkladSotuv({ customer: 'Vali', kg: 4000, pricePerKg: 800, channel: 'naqd', cementType: N2 }), { naqd: 3.2e6, kilo: -4000, [`kilo ${N2}`]: -4000, 'Vali oldi': 4 });
  refuse('kilosi sotilgan yukning turini o\'zgartirish', d => d.updateRecvRow(id.load, { cementType: N }), /kilolab/);
  ok('oxiri');
});

for (const [ch, want] of [['naqd', { naqd: 7e6 }], ['bank', { bank: 7e6 }], ['click', { click: 7e6 }], ['nasiya', { qarz: 7e6, 'Akmal qarzi': 7e6 }]]) {
  test(`sotuv (${ch}): yozish, tuzatish, o'chirish`, async () => {
    const { app, step, there, id } = await shop();
    const stock = { sement: -10, 'ombor Asosiy sklad': -10, [`tur ${N}`]: -10, 'Akmal oldi': 10 };
    there('sotuv', d => d.addSaleRow(SALE({ paymentChannel: ch, cementType: N })), { ...stock, ...want }, (d, r) => d.deleteSaleRow(r.id));
    const s = step('sotuv', d => d.addSaleRow(SALE({ paymentChannel: ch, cementType: N })), { ...stock, ...want });
    const k = Object.keys(want), x = (n) => Object.fromEntries(k.map(a => [a, n]));
    step('narx', d => d.updateSaleRow(s.id, { pricePerTon: 750000 }), x(5e5));
    step('tonna', d => d.updateSaleRow(s.id, { tons: 12 }), { sement: -2, 'ombor Asosiy sklad': -2, [`tur ${N}`]: -2, 'Akmal oldi': 2, ...x(1.5e6) });
    step('mijoz', d => d.updateSaleRow(s.id, { customer: 'Bobur' }), { 'Akmal oldi': -12, 'Bobur oldi': 12, ...(ch === 'nasiya' ? { 'Akmal qarzi': -9e6, 'Bobur qarzi': 9e6 } : {}) });
    step('mashina, tiket, sana', d => d.updateSaleRow(s.id, { vehicleNo: '01X', contractNo: 'T-5', date: '29.11.2026', factoryTime: '29.11.2026 07:00' }), {});
    const to = ch === 'nasiya' ? 'naqd' : 'nasiya';
    step('to\'lov turi', d => d.updateSaleRow(s.id, { paymentChannel: to }), ch === 'nasiya' ? { naqd: 9e6, qarz: -9e6, 'Bobur qarzi': -9e6 } : { [ch]: -9e6, qarz: 9e6, 'Bobur qarzi': 9e6 });
    step('o\'chirish', d => d.deleteSaleRow(s.id), diff(measure(app.d), (() => { const m = measure(app.d); for (const [a, b] of Object.entries({ sement: 12, 'ombor Asosiy sklad': 12, [`tur ${N}`]: 12, 'Bobur oldi': -12, ...(to === 'naqd' ? { naqd: -9e6 } : { qarz: -9e6, 'Bobur qarzi': -9e6 }) })) m[a] = (m[a] || 0) + b; return m; })()));
    assert.ok(id);
  });
}

test('qarz to\'lovi: kassaga tushadi, bekor qilinsa hammasi qaytadi', async () => {
  for (const ch of ['naqd', 'bank', 'click']) {
    const { app, step, there, refuse } = await shop();
    const s1 = step('1-qarz', d => d.addSaleRow(SALE()), { sement: -10, 'ombor Asosiy sklad': -10, qarz: 7e6, 'Akmal qarzi': 7e6, 'Akmal oldi': 10 });
    step('2-qarz', d => d.addDebtRow('Akmal', 3e6, 'eski'), { qarz: 3e6, 'Akmal qarzi': 3e6 });
    const pay = (d) => d.payCustomerDebt('Akmal', 8e6, ch);
    const want = { [ch]: 8e6, qarz: -8e6, 'Akmal qarzi': -8e6 };
    there('to\'lov (to\'lovlar ro\'yxatidan bekor)', pay, want, d => d.cancelPayment({ paymentId: d.debtRows[1].payments[0].id }));
    there('to\'lov (kassa yozuvidan bekor)', pay, want, d => d.cancelPayment({ row: last(d[{ naqd: 'cashRows', bank: 'bankRows', click: 'clickRows' }[ch]]) }));
    there('bitta qarzga to\'lov', d => d.payDebt(d.debtRows[1].id, 1e6, '', ch), { [ch]: 1e6, qarz: -1e6, 'Akmal qarzi': -1e6 }, d => d.cancelPayment({ paymentId: d.debtRows[1].payments[0].id }));
    // Qarzidan ko'p berdi: ortgani avans, bekor qilinsa ikkalasi birga qaytadi
    const both = (d) => { const r = d.payCustomerDebt('Akmal', 12e6, ch); return d.addAdvanceRow('Akmal', r.leftover, '', ch, { group: r.group }); };
    const w2 = { [ch]: 12e6, qarz: -10e6, 'Akmal qarzi': -10e6, avans: 2e6, 'Akmal avansi': 2e6 };
    there('ortig\'i avansga', both, w2, d => d.cancelPayment({ paymentId: d.debtRows[0].payments[0].id }));
    there('ortig\'i avansga (avansdan boshlab bekor)', both, w2, d => d.deleteAdvanceRow(d.advanceRows[0].id));
    there('bitta qarzga ortiqcha to\'lov avans bo\'ladi', d => d.payDebt(d.debtRows[1].id, 5e6, '', ch), { [ch]: 5e6, qarz: -3e6, 'Akmal qarzi': -3e6, avans: 2e6, 'Akmal avansi': 2e6 }, d => d.cancelPayment({ paymentId: d.debtRows[1].payments[0].id }));
    // To'lovi bor sotuv: avval to'lov bekor qilinadi, keyin o'chadi
    step('to\'lov', pay, want);
    refuse('to\'langan sotuvni o\'chirish', d => d.deleteSaleRow(s1.id), /to'lovni bekor qiling/);
    refuse('to\'langan sotuv mijozini almashtirish', d => d.updateSaleRow(s1.id, { customer: 'Vali' }), /to'lovni bekor qiling/);
    refuse('to\'langan qarzni o\'chirish', d => d.deleteDebtRow(d.debtRows[1].id), /to'lovni bekor qiling/);
    app.answer = false; refuse('"yo\'q" deb javob berdi', d => d.cancelPayment({ paymentId: d.debtRows[0].payments[0].id })); app.answer = true;
    step('to\'lovni bekor qilish', d => d.cancelPayment({ paymentId: d.debtRows[0].payments[0].id }), { [ch]: -8e6, qarz: 8e6, 'Akmal qarzi': 8e6 });
    step('endi o\'chadi', d => d.deleteSaleRow(s1.id), { sement: 10, 'ombor Asosiy sklad': 10, qarz: -7e6, 'Akmal qarzi': -7e6, 'Akmal oldi': -10 });
  }
});

test('eski (bog\'lanish belgisiz) to\'lovlar ham bekor bo\'ladi, aniq bo\'lmasa rad etiladi', async () => {
  const { app: first, clock } = await shop();
  let app = first;
  const go = (f) => app.do(f);
  // Eski yozuv: `group` yo'q. Sahifa qayta ochilgandek ishlaydi.
  const old = async (fix = (k, r) => r) => {
    const plain = (k, r) => { const { group: _g, ...x } = r; return fix(k, x.payments ? { ...x, payments: x.payments.map(({ group: _p, ...p }) => p) } : x); };
    app = await openApp({ clock, store: Object.fromEntries([...app.store].map(([k, v]) => { const x = JSON.parse(v); return [k, Array.isArray(x) && k.endsWith('_rows') ? JSON.stringify(x.map(r => plain(k, r))) : v]; })) });
  };
  go(d => d.addDebtRow('Akmal', 3e6)); go(d => d.addDebtRow('Akmal', 4e6)); go(d => d.addDebtRow('Bobur', 5e6));
  const base = measure(app.d);
  const kinds = [
    [d => d.payCustomerDebt('Akmal', 5e6, 'naqd'), d => d.cancelPayment({ paymentId: d.debtRows[0].payments[0].id })],
    [d => d.payDebt(d.debtRows[1].id, 2e6, '', 'naqd'), d => d.cancelPayment({ row: d.cashRows[0] })],
    [d => { d.addAdvanceRow('Bobur', 2e6); return d.payDebtFromAdvance('Bobur'); }, d => d.cancelPayment({ paymentId: d.debtRows[2].payments[0].id })],
  ];
  for (const [pay, back] of kinds) {
    go(pay); await old();
    assert.ok(app.d.debtRows.every(r => r.payments.every(p => p.group === undefined)));
    go(d => d.payCustomerDebt('Bobur', 1e5, 'naqd')); await old(); // keyin boshqa to'lov ham bo'lgan
    assert.equal(go(back), true, app.said.join('|'));
    if (app.d.advanceRows.length) assert.equal(go(d => d.deleteAdvanceRow(d.advanceRows[0].id)), true);
    assert.equal(go(d => d.cancelPayment({ row: last(d.cashRows) })), true);
    assert.deepEqual(problems(app.d, clock.now()), []);
    assert.deepEqual(measure(app.d), base);
  }
  // Bankdan kelgan eski to'lov: qarz va ortgan avans birga qaytadi, faylni yana yuklasa bo'ladi
  const file = [{ date: '02.12.2026', orgName: 'Akmal MCHJ', amount: 9e6, type: 'kirim', naznachenie: 'sement uchun' }];
  go(d => d.importOborotka(file)); go(d => d.confirmBankPendingRow(d.bankPendingRows[0].id, { customer: 'Akmal' })); await old();
  assert.deepEqual(diff(base, measure(app.d)), { bank: 9e6, qarz: -7e6, 'Akmal qarzi': -7e6, avans: 2e6, 'Akmal avansi': 2e6 });
  assert.equal(go(d => d.cancelPayment({ row: d.bankRows[0] })), true, app.said.join('|'));
  assert.deepEqual(measure(app.d), base);
  assert.equal(go(d => d.importOborotka(file)).added, 1);
  // Bir bosishda ikki marta to'langan (oborotkani "hammasini tasdiqlash"): faqat tanlangani qaytadi
  go(d => { d.payCustomerDebt('Akmal', 1e6, 'bank'); d.payCustomerDebt('Akmal', 2e6, 'bank'); }); await old();
  assert.equal(go(d => d.cancelPayment({ row: d.bankRows[0] })), true, app.said.join('|'));
  assert.deepEqual(diff(base, measure(app.d)), { bank: 2e6, qarz: -2e6, 'Akmal qarzi': -2e6 });
  assert.equal(go(d => d.cancelPayment({ row: d.bankRows[0] })), true);
  assert.deepEqual(measure(app.d), base);
  // Kassadagi summa to'lovlarga teng emas: taxmin qilinmaydi, hech narsa o'zgarmaydi
  go(d => d.payCustomerDebt('Akmal', 5e6, 'naqd')); await old((k, r) => (k === 'cash_rows' ? { ...r, amount: r.amount - 1000 } : r));
  const before = JSON.stringify(rowsOf(app.d));
  assert.equal(go(d => d.cancelPayment({ paymentId: d.debtRows[0].payments[0].id })), false);
  assert.equal(JSON.stringify(rowsOf(app.d)), before);
  assert.match(last(app.said), /aniq emas/);
});

test('avans: olinadi, sotuvda o\'zi yechiladi, sotuv o\'chsa qaytadi, xato bo\'lsa bekor bo\'ladi', async () => {
  const { step, there, refuse } = await shop();
  there('avans', d => d.addAdvanceRow('Akmal', 5e6, '', 'click'), { click: 5e6, avans: 5e6, 'Akmal avansi': 5e6 }, d => d.deleteAdvanceRow(last(d.advanceRows).id));
  step('avans', d => d.addAdvanceRow('Akmal', 5e6), { naqd: 5e6, avans: 5e6, 'Akmal avansi': 5e6 });
  const used = { sement: -10, 'ombor Asosiy sklad': -10, avans: -5e6, 'Akmal avansi': -5e6, qarz: 2e6, 'Akmal qarzi': 2e6, 'Akmal oldi': 10 };
  there('qarzga sotuv avansdan yechiladi', d => d.addSaleRow(SALE()), used, (d, r) => d.deleteSaleRow(r.id));
  const s = step('sotuv', d => d.addSaleRow(SALE({ paymentChannel: 'avans' })), used);
  refuse('ishlatilgan avansni bekor qilish', d => d.deleteAdvanceRow(d.advanceRows[0].id), /ishlatilgan/);
  step('sotuv boshqa mijozniki ekan', d => d.updateSaleRow(s.id, { customer: 'Bobur' }), { avans: 5e6, 'Akmal avansi': 5e6, qarz: 5e6, 'Akmal qarzi': -2e6, 'Bobur qarzi': 7e6, 'Akmal oldi': -10, 'Bobur oldi': 10 });
  there('qarzni avansdan yopish', d => { d.addDebtRow('Akmal', 3e6); d.payDebtFromAdvance('Akmal'); }, { avans: -3e6, 'Akmal avansi': -3e6 }, d => { d.cancelPayment({ paymentId: last(d.debtRows).payments[0].id }); d.deleteDebtRow(last(d.debtRows).id); });
});

test('kilolab sotuv: har to\'lov turi, mijozini tuzatish, o\'chirish', async () => {
  const { step, there, refuse, id, go } = await shop();
  step('skladga', d => d.addSkladKirim(id.load, 10000, '', N), { sement: -10, 'ombor Asosiy sklad': -10, [`tur ${N}`]: -10, kilo: 10000, [`kilo ${N}`]: 10000 });
  const kg = { kilo: -1000, [`kilo ${N}`]: -1000, 'Vali oldi': 1 }, S = (channel) => d => d.addSkladSotuv({ customer: 'Vali', kg: 1000, pricePerKg: 900, channel, cementType: N });
  there('naqd', S('naqd'), { ...kg, naqd: 9e5 }, (d, r) => d.deleteSkladSotuv(r.id));
  there('qarzga', S('nasiya'), { ...kg, qarz: 9e5, 'Vali qarzi': 9e5 }, (d, r) => d.deleteSkladSotuv(r.id));
  go(d => d.addAdvanceRow('Vali', 5e5)); go(d => d.addAdvanceRow('Bobur', 2e5));
  const r = step('avansdan', S('avans'), { ...kg, avans: -5e5, 'Vali avansi': -5e5, qarz: 4e5, 'Vali qarzi': 4e5 });
  step('mijozi xato ekan', d => d.updateSkladRow(r.id, { customer: 'Bobur', note: 'x' }), { 'Vali oldi': -1, 'Bobur oldi': 1, 'Vali avansi': 5e5, 'Bobur avansi': -2e5, avans: 3e5, 'Vali qarzi': -4e5, 'Bobur qarzi': 7e5, qarz: 3e5 });
  go(d => d.payCustomerDebt('Bobur', 1e5));
  refuse('to\'langanda mijozini almashtirish', d => d.updateSkladRow(r.id, { customer: 'Vali' }), /to'lovni bekor/);
  refuse('to\'langanda o\'chirish', d => d.deleteSkladSotuv(r.id), /to'lovni bekor/);
  refuse('kilosi sotilgan yukni o\'chirish', d => d.deleteRecvRow(id.load), /kilolab|sotuv/) || 0;
});

test('zavodga to\'lov, oylik, haydovchi, xarajat va ko\'chirish: yozish va bekor qilish', async () => {
  const { app, step, there, refuse, id, go } = await shop();
  for (const ch of ['naqd', 'bank', 'click']) {
    there(`zavodga (${ch})`, d => d.paySupplier('Kizilkum', 1e6, ch), { [ch]: -1e6, zavodQarzi: -1e6, 'Kizilkum ga qarz': -1e6 }, d => d.deleteSupplierPayment(last(d.supplierPayments).id));
    there(`oylik (${ch})`, d => d.payWorker(id.worker, 1e6, '', ch), { [ch]: -1e6, 'Sardor oyligi': 1e6 }, d => d.deleteSalaryPayment(last(d.salaryPayments).id));
    there(`haydovchiga (${ch})`, d => d.addDriverTrip(id.driver, 'Avans', 2e5, true, '', ch), { [ch]: -2e5, 'Hamid haydovchi': -2e5 }, d => d.deleteDriverTrip(last(d.driverTrips).id));
    const [add, del, key] = { naqd: ['addCashRow', 'deleteCashRow', 'cashRows'], bank: ['addBankRow', 'deleteBankRow', 'bankRows'], click: ['addClickRow', 'deleteClickRow', 'clickRows'] }[ch];
    there(`xarajat (${ch})`, d => d[add](-3e5, 'Ijara'), { [ch]: -3e5 }, d => d[del](last(d[key]).id));
    there(`mijozsiz kirim (${ch})`, d => d[add](3e5, 'Boshqa'), { [ch]: 3e5 }, d => d[del](last(d[key]).id));
  }
  there('qatnov', d => d.addDriverTrip(id.driver, 'Chirchiq', 2e5), { 'Hamid haydovchi': 2e5 }, d => d.deleteDriverTrip(last(d.driverTrips).id));
  step('Kassirda haydovchiga berildi', d => d.addCashRow(-1e5, 'yo\'lga', undefined, 'Hamid'), { naqd: -1e5, 'Hamid haydovchi': -1e5 });
  step('haydovchi ismi o\'zgardi', d => d.updateDriver(id.driver, { name: 'Hamid aka' }), { 'Hamid haydovchi': 1e5, 'Hamid aka haydovchi': -1e5 });
  there('ko\'chirish', d => { d.addBankRow(-1e6, 'ko\'chirish', undefined, '', { transfer: true, transferId: 7 }); d.addCashRow(1e6, 'ko\'chirish', undefined, '', { transfer: true, transferId: 7 }); }, { bank: -1e6, naqd: 1e6 }, d => d.deleteTransfer(7));
  go(d => { d.addBankRow(-1e6, 'k', undefined, '', { transfer: true, transferId: 8 }); d.addCashRow(1e6, 'k', undefined, '', { transfer: true, transferId: 8 }); });
  refuse('ko\'chirishning bir tomonini o\'chirish', d => d.deleteCashRow(last(d.cashRows).id), /ikki tomoni/);
  go(d => d.payWorker(id.worker, 1e6));
  refuse('avtomatik yozuvni o\'chirish', d => d.deleteCashRow(last(d.cashRows).id), /oylig/);
  // Haydovchi va mijoz ismi bir xil: haydovchi nomi o'zgarsa mijozning puli unga o'tib ketmasin
  go(d => d.addDriver('Vali', '')); go(d => d.addDebtRow('Vali', 1e6)); go(d => d.payCustomerDebt('Vali', 1e6));
  go(d => d.updateDriver(last(d.drivers).id, { name: 'Vali haydovchi' }));
  assert.equal(last(app.d.cashRows).customer, 'Vali');
});

test('bank fayli: qarz, avans, kirim va chiqim; ikki marta yuklansa ikkilanmaydi', async () => {
  const { step } = await shop();
  const file = [{ date: '02.12.2026', orgName: 'A', amount: 5e6, type: 'kirim', naznachenie: '1' }, { date: '02.12.2026', orgName: 'B', amount: 2e6, type: 'kirim', naznachenie: '2' }, { date: '02.12.2026', orgName: 'C', amount: 1e6, type: 'chiqim', naznachenie: '3' }];
  step('fayl', d => { d.importOborotka(file); }, {});
  step('qarz', d => { d.addDebtRow('Akmal', 3e6); }, { qarz: 3e6, 'Akmal qarzi': 3e6 });
  step('hammasini tasdiqlash (bir bosishda)', d => { d.confirmBankPendingRow(d.bankPendingRows[0].id, { customer: 'Akmal' }); d.confirmBankPendingRow(d.bankPendingRows[1].id); d.confirmBankPendingRow(d.bankPendingRows[2].id); },
    { bank: 6e6, qarz: -3e6, 'Akmal qarzi': -3e6, avans: 2e6, 'Akmal avansi': 2e6 });
  step('yana yuklash', d => { assert.deepEqual(d.importOborotka(file), { added: 0, skipped: 3 }); }, {});
});

test('ombor sanash: sanash qoldiqni o\'zgartirmaydi, to\'g\'rilash va uni bekor qilish o\'zgartiradi', async () => {
  const { step } = await shop();
  const r = step('sanash', d => d.addCountRow({ place: `wh:${d.defaultWhId}`, name: 'Asosiy sklad', actual: 148 }), {});
  assert.equal(r.book, 150);
  step('to\'g\'rilash', d => d.fixCountRow(r.id, -2), { sement: -2, 'ombor Asosiy sklad': -2 });
  step('bekor', d => d.fixCountRow(r.id, null), { sement: 2, 'ombor Asosiy sklad': 2 });
});

test('zavod narxi keyin o\'zgardi: zavod qarzi va mijoz qarzi birga to\'g\'rilanadi, to\'lov saqlanadi', async () => {
  const { step, id, refuse } = await shop();
  const s = step('sotuv', d => d.addSaleRow(SALE({ recvId: id.load, cementType: N })), { sement: -10, 'ombor Asosiy sklad': -10, [`tur ${N}`]: -10, qarz: 7e6, 'Akmal qarzi': 7e6, 'Akmal oldi': 10 });
  step('qisman to\'lov', d => { d.payCustomerDebt('Akmal', 6e6); }, { naqd: 6e6, qarz: -6e6, 'Akmal qarzi': -6e6 });
  step('narx oshdi', d => { d.updateRecvRow(id.load, { pricePerTon: 640000 }); d.fixSalePrice(s.id, 740000); }, { zavodQarzi: 1.2e6, 'Kizilkum ga qarz': 1.2e6, qarz: 4e5, 'Akmal qarzi': 4e5 });
  assert.equal(refuse('to\'langanidan past narx', d => d.fixSalePrice(s.id, 500000) || (d.addDebtRow('Akmal', -1), false)), undefined);
});

test('ism o\'zgarsa hamma yozuvda o\'zgaradi, qarzi yoki tarixi bor yozuv jimgina yo\'qolmaydi', async () => {
  const { app, step, refuse, go } = await shop();
  go(d => d.addSaleRow(SALE())); go(d => d.payCustomerDebt('Akmal', 1e6)); go(d => d.addAdvanceRow('Bobur', 1e6));
  step('mijoz ismi', d => d.updateCustomer(d.customers[0].id, { name: 'Akmal aka' }), { 'Akmal qarzi': -6e6, 'Akmal aka qarzi': 6e6, 'Akmal oldi': -10, 'Akmal aka oldi': 10 });
  step('ism o\'zgargandan keyin to\'lovni bekor qilish', d => d.cancelPayment({ paymentId: d.debtRows[0].payments[0].id }), { naqd: -1e6, qarz: 1e6, 'Akmal aka qarzi': 1e6 });
  refuse('qarzdorni o\'chirish', d => d.deleteCustomer(d.customers[0].id), /qarzi/);
  refuse('avansi borni o\'chirish', d => d.deleteCustomer(d.customers[1].id), /avansi/);
  refuse('band ism', d => d.updateCustomer(d.customers[1].id, { name: 'vali' }), /bor/);
  step('zavod nomi', d => { d.addSupplier({ name: 'Kizilkum' }); }, {});
  step('zavod nomi o\'zgardi', d => d.updateSupplier(d.suppliers[0].id, { name: 'Qizilqum' }), { 'Kizilkum ga qarz': -18e6, 'Qizilqum ga qarz': 18e6 });
  refuse('sementi bor omborni o\'chirish', d => d.deleteWarehouse(d.defaultWhId), /sement bor/);
  assert.ok(app.d);
});

test('noto\'g\'ri son hech qayerga yozilmaydi', async () => {
  const { refuse, id, step, go } = await shop();
  const s = go(d => d.addSaleRow(SALE()));
  for (const v of [0, -5, 'abc', NaN]) {
    refuse(`sotuv ${v}`, d => d.addSaleRow(SALE({ tons: v }))); refuse(`sotuvni tuzatish ${v}`, d => d.updateSaleRow(s.id, { tons: v }));
    refuse(`yuk ${v}`, d => d.addRecvRow({ source: 'Z', tons: v })); refuse(`yukni tuzatish ${v}`, d => d.updateRecvRow(id.load, { tons: v }));
    refuse(`kilo ${v}`, d => d.addSkladSotuv({ customer: 'Vali', kg: v, pricePerKg: 1, channel: 'naqd' }));
    refuse(`qarz ${v}`, d => d.addDebtRow('Vali', v)); refuse(`avans ${v}`, d => d.addAdvanceRow('Vali', v)); refuse(`to'lov ${v}`, d => d.payDebt(d.debtRows[0].id, v));
    refuse(`oylik ${v}`, d => d.payWorker(id.worker, v)); refuse(`zavodga ${v}`, d => d.paySupplier('Kizilkum', v)); refuse(`haydovchi ${v}`, d => d.addDriverTrip(id.driver, 'x', v));
  }
  step('probelli yozuv', d => d.paySupplier('Kizilkum', '1 000 000'), { naqd: -1e6, zavodQarzi: -1e6, 'Kizilkum ga qarz': -1e6 });
});

// Tasodifiy 1500 ta amal: har amaldan keyin hamma sahifa bir xil raqam aytishi va mustaqil hisob bilan teng chiqishi kerak
test('tasodifiy amallar ketma-ketligi mustaqil hisob bilan teng', async () => {
  for (let seed = 1; seed <= 5; seed++) {
    let z = seed * 7919;
    const rnd = (n) => { z = (z * 48271) % 2147483647; return z % n; }, pick = (a) => a[rnd(a.length)];
    const { app, id, go, clock } = await shop();
    const names = ['Akmal', 'Bobur', 'Vali'], CH = ['naqd', 'bank', 'click'], ALL = [...CH, 'nasiya', 'avans'];
    // Mustaqil hisob: faqat haqiqatda bo'lgan voqealar. Mijoz = bergan puli − olgan moli.
    const bal = { Akmal: 0, Bobur: 0, Vali: 0 }, money = { naqd: 50e6, bank: 100e6, click: 5e6 }; let tons = 150, kg = 0, factory = 30 * 600000 + 20 * 590000;
    const log = [];
    const credit = (ch) => ch === 'nasiya' || ch === 'avans';
    for (let k = 0; k < 300; k++) {
      const d = app.d, who = pick(names), ch = pick(CH), amt = (1 + rnd(40)) * 1e5, op = rnd(17);
      const s = d.salesRows.length && pick(d.salesRows), sk = d.skladRows.filter(r => r.type === 'chiqim'), load = pick(d.recvRows);
      const sum = (r) => r.tons * r.pricePerTon;
      const undo = (r) => { if (credit(r.paymentChannel)) bal[r.customer] += sum(r); else money[r.paymentChannel] -= sum(r); tons += r.tons; };
      const redo = (r) => { if (credit(r.paymentChannel)) bal[r.customer] -= sum(r); else money[r.paymentChannel] += sum(r); tons -= r.tons; };
      const was = s && { ...s };
      let what = op;
      if (op <= 2) { const r = go(x => x.addSaleRow({ customer: who, tons: 1 + rnd(80) / 10, pricePerTon: 650000 + rnd(10) * 1e4, paymentChannel: pick(ALL), recvId: rnd(2) ? load?.id : undefined, cementType: load?.cementType, warehouseId: load?.warehouseId })); if (r) redo(r); }
      else if (op === 3 && s) { if (go(x => x.deleteSaleRow(s.id))) undo(was); }
      else if (op === 4 && s) { if (go(x => x.updateSaleRow(s.id, { customer: who, tons: 1 + rnd(9), pricePerTon: 7e5, paymentChannel: pick(ALL) }))) { undo(was); redo(app.d.salesRows.find(r => r.id === s.id)); } }
      else if (op <= 6) { const r = go(x => { const q = x.payCustomerDebt(who, amt, ch); if (q.leftover > 0) x.addAdvanceRow(who, q.leftover, '', ch, { group: q.group }); return q; }); assert.ok(r); bal[who] += amt; money[ch] += amt; }
      else if (op === 7) { if (go(x => x.addDebtRow(who, amt))) bal[who] -= amt; }
      else if (op === 8 || op === 9) {
        const pays = d.debtRows.flatMap(r => (r.payments || []).map(p => ({ p, r }))), t = pays.length && pick(pays);
        if (t) { const m0 = CH.map(c => d[{ naqd: 'totalCashBalance', bank: 'totalBankBalance', click: 'totalClickBalance' }[c]]); if (go(x => x.cancelPayment({ paymentId: t.p.id }))) { const a = app.d, m1 = [a.totalCashBalance, a.totalBankBalance, a.totalClickBalance]; CH.forEach((c, i) => { const q = m0[i] - m1[i]; if (Math.abs(q) > 0.01) { money[c] -= q; bal[t.r.customer] -= q; assert.equal(c, t.p.channel); } }); } }
      }
      else if (op === 10) go(x => x.payDebtFromAdvance(who));
      else if (op === 11) { const t = 5 + rnd(30); go(x => x.addRecvRow({ source: 'Kizilkum', tons: t, pricePerTon: 6e5, cementType: pick([N, N2]) })); tons += t; factory += t * 6e5; }
      else if (op === 12 && load) { const t = 5 + rnd(30); if (go(x => x.updateRecvRow(load.id, { tons: t, cementType: pick([N, N2]), warehouseId: pick(x.warehouses).id }))) { tons += t - load.tons; factory += (t - load.tons) * load.pricePerTon; } }
      else if (op === 13 && load) { const kgs = d.skladRows.filter(r => r.type === 'kirim' && r.sourceId === load.id).reduce((a, r) => a + r.kg, 0); if (go(x => x.deleteRecvRow(load.id))) { tons -= load.tons - kgs / 1000; kg -= kgs; factory -= load.tons * load.pricePerTon; } }
      else if (op === 14 && load) { if (go(x => x.addSkladKirim(load.id, 1000, '', load.cementType))) { tons -= 1; kg += 1000; } }
      else if (op === 15) { const c = pick(ALL), r = go(x => x.addSkladSotuv({ customer: who, kg: 100 + rnd(400), pricePerKg: 800, channel: c, cementType: N })); if (credit(c)) bal[who] -= r.amount; else money[c] += r.amount; kg += r.kg; }
      else if (op === 16 && sk.length) { const r = pick(sk); if (rnd(2)) { if (go(x => x.deleteSkladSotuv(r.id))) { if (credit(r.channel)) bal[r.customer] += r.amount; else money[r.channel] -= r.amount; kg -= r.kg; } } else if (go(x => x.updateSkladRow(r.id, { customer: who }))) { if (credit(r.channel)) { bal[r.customer] += r.amount; bal[who] -= r.amount; } } }
      else what = '—';
      log.push(what);
      clock.tick(rnd(3) ? 0 : 1000 + rnd(9e6));
      const x = app.d, near = (a, b, n) => assert.ok(Math.abs(a - b) < 0.5, `seed ${seed}, ${k}-amal (${log.slice(-3)}): ${n} dasturda ${a}, aslida ${b}`);
      near(x.totalCashBalance, money.naqd, 'naqd'); near(x.totalBankBalance, money.bank, 'bank'); near(x.totalClickBalance, money.click, 'click');
      near(x.totalCementBalance * 1000, tons * 1000, 'sement (kg)'); near(x.totalSkladKg, kg, 'kilo'); near(x.totalSupplierDebt, factory, 'zavod qarzi');
      for (const c of x.customers) { const m = measure(x); near((m[`${c.name} avansi`] || 0) - (m[`${c.name} qarzi`] || 0), bal[c.name], c.name); }
      assert.deepEqual(problems(x, clock.now()), [], `seed ${seed}, ${k}-amal: ${log.slice(-5)}`);
    }
    assert.ok(id);
  }
});

// ── Bir necha xodim, internet uzilishi, eski sahifa, huquqlar ────────────────
const POLL = 9000;
async function office(roles = ['admin', 'sotuvchi', 'omborchi']) {
  const seed = await shop();
  const state = Object.fromEntries([...seed.app.store].filter(([k]) => !['current_user', 'app_settings'].includes(k)).map(([k, v]) => [k, JSON.parse(v)]));
  const clock = seed.clock, srv = await makeServer({ clock, state });
  const enter = async (role, k) => {
    const u = { id: 100 + k, sub: 100 + k, name: `${role} ${k}`, role };
    const app = await openApp({ clock, user: u, token: 't', api: srv.apiFor(u) });
    await clock.tick(POLL); assert.ok(app.d.hydrated); return app;
  };
  const apps = []; for (const [k, r] of roles.entries()) apps.push(await enter(r, k));
  const sync = async (n = 4) => { for (let i = 0; i < n; i++) await clock.tick(POLL); };
  const boss = apps[0];
  const calm = (why) => { apps.forEach(a => assert.equal(a.d.dirty, false, `${why}: saqlanmagan narsa qoldi`)); assert.deepEqual(problems(boss.d, clock.now()), [], why); };
  /** Serverdan yangi ochilgan sahifa rahbar ko'rayotgani bilan bir xilmi */
  const fresh = async (why) => { const a = await enter('admin', 90); assert.deepEqual(measure(a.d), measure(boss.d), why); assert.deepEqual(rowsOf(a.d).debtRows, rowsOf(boss.d).debtRows, why); };
  return { apps, boss, srv, clock, sync, calm, fresh, id: seed.id, enter };
}

test('uch xodim bir vaqtda yozadi: hech narsa yo\'qolmaydi, hamma bir xil raqam ko\'radi', async () => {
  const { apps: [a, b, c], sync, calm, fresh, srv, id } = await office(['admin', 'sotuvchi', 'admin']);
  a.do(d => d.addDebtRow('Akmal', 10e6)); await sync();
  const was = measure(a.d);
  // Bir lahzada: uchalasi ham shu mijozga yozadi
  a.do(d => d.payCustomerDebt('Akmal', 2e6, 'naqd')); b.do(d => d.payCustomerDebt('Akmal', 3e6, 'click')); c.do(d => d.addSaleRow(SALE({ tons: 5, recvId: id.load, cementType: N })));
  b.do(d => d.addSaleRow(SALE({ customer: 'Vali', tons: 4, paymentChannel: 'bank' }))); a.do(d => d.updateRecvRow(id.load, { vehicleNo: '01NEW' }));
  await sync(); calm('uchalasi');
  const want = { naqd: 2e6, click: 3e6, bank: 2.8e6, qarz: -1.5e6, 'Akmal qarzi': -1.5e6, sement: -9, 'ombor Asosiy sklad': -9, [`tur ${N}`]: -5, 'Akmal oldi': 5, 'Vali oldi': 4 };
  assert.deepEqual(diff(was, measure(a.d)), want); assert.deepEqual(diff(was, measure(c.d)), want);
  assert.equal(b.d.totalDebts, a.d.totalDebts); assert.equal(b.d.totalCashBalance, a.d.totalCashBalance);
  await fresh('yangi ochilgan sahifa');
  // Sotuvchi to'lovni bekor qildi: rahbarda ham qaytadi va jurnalda ko'rinadi
  b.do(d => d.cancelPayment({ paymentId: d.debtRows[0].payments.find(p => p.channel === 'click').id })); await sync(); calm('bekor');
  assert.equal(a.d.totalClickBalance, 5e6); assert.equal(a.d.totalDebts, 11.5e6);
  const e = last(srv.log.filter(x => x.coll === 'debt_rows' && x.action === 'update'));
  assert.equal(e.userName, 'sotuvchi 1'); assert.ok(srv.audit.analyze(e).some(f => /to'lov/i.test(f.text)), 'jurnalda "to\'lov bekor qilindi" belgisi');
  await fresh('bekor qilingandan keyin');
});

test('internet uzilsa yozuv saqlanib turadi va ulangach bir marta yoziladi', async () => {
  const { apps: [a, b], sync, calm, fresh, srv } = await office();
  a.do(d => d.addDebtRow('Akmal', 10e6)); await sync(); const was = measure(a.d);
  srv.online = false;
  b.do(d => d.addSaleRow(SALE({ customer: 'Vali', tons: 3, paymentChannel: 'naqd' }))); await sync(1); b.do(d => d.payCustomerDebt('Akmal', 4e6)); await sync();
  assert.equal(b.d.dirty, true, 'saqlanmaganini bilib turadi'); assert.deepEqual(diff(was, measure(a.d)), {});
  srv.online = true; await sync(8); calm('ulandi');
  const want = { naqd: 6.1e6, qarz: -4e6, 'Akmal qarzi': -4e6, sement: -3, 'ombor Asosiy sklad': -3, 'Vali oldi': 3 };
  assert.deepEqual(diff(was, measure(a.d)), want);
  // Server yozdi-yu, javobi yetib kelmadi: qayta yuborilganda ikkilanmaydi
  srv.dropReply = true; b.do(d => d.payCustomerDebt('Akmal', 1e6)); await clockTick(b, 2000); srv.dropReply = false; await sync(8); calm('javob yo\'qoldi');
  assert.deepEqual(diff(was, measure(a.d)), { ...want, naqd: 7.1e6, qarz: -5e6, 'Akmal qarzi': -5e6 });
  await fresh('oxiri');
});
const clockTick = (app, ms) => app.clock.tick(ms);

test('ochiq qolgan eski sahifa boshqalarning yangi yozuvini qaytarib yubormaydi', async () => {
  const { apps: [a, b], sync, calm, fresh, id, srv, clock } = await office(['admin', 'admin']);
  b.document.visibilityState = 'hidden'; const real = srv.online;
  a.do(d => d.updateRecvRow(id.load, { pricePerTon: 650000 })); a.do(d => d.addDebtRow('Vali', 2e6)); await clock.tick(2000);
  const sale = a.do(d => d.addSaleRow(SALE({ recvId: id.load, cementType: N }))); await clock.tick(2000); a.do(d => d.deleteSaleRow(sale.id)); await clock.tick(2000);
  // Eski sahifa hali eski narxni ko'rib turibdi va o'sha yukning boshqa joyini tuzatadi
  b.do(d => d.updateRecvRow(id.load, { izoh: 'nam' })); await sync(); b.document.visibilityState = 'visible'; await sync(); calm('eski sahifa');
  const load = a.d.recvRows.find(r => r.id === id.load);
  assert.deepEqual([load.pricePerTon, load.izoh], [650000, 'nam']); assert.equal(a.d.totalDebts, 2e6); assert.equal(a.d.salesRows.length, 0, 'o\'chirilgan sotuv qayta paydo bo\'lmadi');
  assert.deepEqual(measure(b.d), measure(a.d)); await fresh('oxiri'); assert.ok(real);
});

test('huquqlar: xodim ko\'rmasligi kerak bo\'lganini ko\'rmaydi, yozgani rahbarda to\'g\'ri chiqadi', async () => {
  const { apps: [a, s, o], sync, calm, fresh, id } = await office();
  a.do(d => d.payWorker(id.worker, 1e6)); a.do(d => d.paySupplier('Kizilkum', 2e6)); a.do(d => d.addDebtRow('Akmal', 3e6)); await sync(); const was = measure(a.d);
  for (const x of [s, o]) {
    const seen = JSON.stringify(rowsOf(x.d));
    if (x === s) assert.ok(x.d.recvRows.length === 2 && x.d.recvRows.every(r => r.pricePerTon === undefined), 'yukning kelish narxi sotuvchiga ko\'rinmaydi'); assert.equal(x.d.salaryPayments.length, 0); assert.equal(x.d.supplierPayments.length, 0);
    assert.ok(x.d.workers.every(w => !w.salary && !w.paid), 'oylik ko\'rinmaydi');
  }
  assert.equal(s.d.totalCashBalance, a.d.totalCashBalance, 'sotuvchi kassa qoldig\'ini to\'g\'ri ko\'radi');
  s.do(d => d.addSaleRow(SALE({ recvId: id.load, cementType: N, paymentChannel: 'naqd' }))); s.do(d => d.payCustomerDebt('Akmal', 1e6));
  await sync(2);
  o.do(d => d.updateRecvRow(id.load, { vehicleNo: '01OMB' })); o.do(d => d.addRecvRow({ source: 'Kizilkum', tons: 7, cementType: N }));
  o.do(d => d.addCountRow({ place: `wh:${d.defaultWhId}`, name: 'Asosiy sklad', actual: 140 })); await sync(); calm('uch xil xodim');
  assert.deepEqual(diff(was, measure(a.d)), { naqd: 8e6, qarz: -1e6, 'Akmal qarzi': -1e6, sement: -3, 'ombor Asosiy sklad': -3, [`tur ${N}`]: -3, 'Akmal oldi': 10 });
  assert.equal(a.d.recvRows[0].pricePerTon, 600000, 'omborchi tuzatgan yukning narxi o\'chmadi');
  assert.match(a.d.cashRows.find(r => r.sourceType === 'sale').desc, /01OMB|Sotuv/);
  // Omborchi ko'rmagan bo'limini o'zgartira olmaydi
  const cash = a.d.totalCashBalance; o.do(d => d.addCashRow(-5e6, 'x')); o.do(d => d.fixCountRow(d.countRows[0].id, -10)); await sync(6);
  assert.equal(a.d.totalCashBalance, cash); assert.equal(a.d.cementFixTons, 0); await fresh('oxiri');
});

test('ikki xodim bir vaqtda bir avans yoki bir yukni ishlatsa, "Xatolarni tekshirish" aytadi', async () => {
  const { apps: [a, b], sync, id } = await office(['admin', 'admin']);
  a.do(d => d.addAdvanceRow('Akmal', 5e6)); await sync();
  a.do(d => d.addSaleRow(SALE({ tons: 20, recvId: id.load, cementType: N }))); b.do(d => d.addSaleRow(SALE({ tons: 20, recvId: id.load, cementType: N }))); await sync();
  const bad = problems(a.d, a.clock.now());
  assert.ok(bad.some(x => /avans/i.test(x)) && bad.some(x => /mashina/i.test(x)), bad.join('|'));
  // Bittasini o'chirish hammasini joyiga qaytaradi
  a.do(d => d.deleteSaleRow(d.salesRows[1].id)); await sync(); assert.deepEqual(problems(a.d, a.clock.now()), []);
  // Biri qarzga to'lov olayotganda ikkinchisi o'sha sotuvni o'chirdi
  const debt = a.do(d => d.debtRows[0]), sale = a.d.salesRows[0];
  a.do(d => d.payDebt(debt.id, 1e6)); b.do(d => d.deleteSaleRow(sale.id)); await sync();
  assert.ok(problems(a.d, a.clock.now()).length, 'egasiz pul aytiladi');
});
