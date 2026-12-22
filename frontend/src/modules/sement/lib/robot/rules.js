// Robot tahlilchi qoidalari: ma'lumot → "nimaga qarash kerak" ro'yxati.
// Hech narsani o'zgartirmaydi va saqlamaydi: yozuv tuzatilsa, topilma o'zi yo'qoladi.
// Topilma: { code, level: 'xato'|'ogoh'|'maslahat', title, why, to, btn, items: [{ key, text, sub, value, card, phone, msg }] }
import { reconcile } from '../birjaRecon.js';
import { ticketUse } from '../ticketUse.js';
import { auditState } from '../auditState.js';
import { isTransferRow } from '../transferRow.js';
import { debtorsOf, stockOf } from '../homeData.js';
import { nameKey } from '../customerRef.js';
import { openLoads } from '../loadControl.js';
import { openCounts, reasonOf } from '../stockCount.js';
import { DAY, num, money, tn, dayStart, daysAgo, custId, costFinder, allSalesOf, saleSumOf, rowTs } from './base.js';

const LEVEL_RANK = { xato: 0, ogoh: 1, maslahat: 2 };

const phoneOf = (data, name) => (data.customers || []).find(c => nameKey(c.name) === nameKey(name))?.phone || '';
const debtMsg = (name, sum) => `Hurmatli ${name}! Sizda ${money(sum)} so'm qarz bor. Iltimos, to'lab qo'ying. Rahmat.`;

// ── Qarz ─────────────────────────────────────────────────────────────────────
function debtAgain(data, now) {
  const fresh = new Map();
  (data.debtRows || []).forEach(r => {
    if (num(r.amount) - num(r.paid) > 0 && daysAgo(rowTs(r), now) <= 7) fresh.set(custId(r), (fresh.get(custId(r)) || 0) + num(r.amount));
  });
  const items = debtorsOf(data.debtRows, now).filter(d => d.days >= 30 && fresh.has(d.key)).map(d => ({
    key: d.key, text: d.name, sub: `${d.days} kunlik qarzi turibdi, shu hafta yana ${money(fresh.get(d.key))} so'mlik qarzga oldi`,
    value: d.sum, card: d.name, phone: phoneOf(data, d.name), msg: debtMsg(d.name, d.sum),
  }));
  return { code: 'debt-again', level: 'xato', title: "Eski qarzini to'lamay, yana qarzga olyapti", why: "Qarz shunday o'sib ketadi. Avval eskisini oling, keyin yangi yuk bering.", to: '/debts', btn: 'Qarzlar', items };
}
function debtOld(data, now) {
  const items = debtorsOf(data.debtRows, now).filter(d => d.days >= 30).map(d => ({
    key: d.key, text: d.name, sub: `${d.days} kundan beri to'lamagan`, value: d.sum, card: d.name, phone: phoneOf(data, d.name), msg: debtMsg(d.name, d.sum),
  }));
  return { code: 'debt-old', level: 'ogoh', title: "Bir oydan oshgan qarzlar", why: "Vaqt o'tgan sari qarzni undirish qiyinlashadi. Bugun qo'ng'iroq qiling.", to: '/debts', btn: 'Qarzlar', items };
}
function debtOneBig(data, now) {
  const all = debtorsOf(data.debtRows, now);
  const total = all.reduce((s, d) => s + d.sum, 0);
  const big = all[0];
  const share = total > 0 && big ? big.sum / total : 0;
  return { code: 'debt-one-big', level: 'ogoh', title: 'Qarzning katta qismi bitta mijozda', why: "Shu mijoz to'lamay qolsa, zarar katta bo'ladi.", to: '/debts', btn: 'Qarzlar',
    items: all.length >= 4 && share >= 0.4 ? [{ key: big.key, text: big.name, sub: `Hamma qarzning ${Math.round(share * 100)} foizi`, value: big.sum, card: big.name, phone: phoneOf(data, big.name), msg: debtMsg(big.name, big.sum) }] : [] };
}
function debtAndAdvance(data, now) {
  const adv = new Map();
  (data.advanceRows || []).forEach(r => { const left = num(r.amount) - num(r.used); if (left > 0) adv.set(custId(r), (adv.get(custId(r)) || 0) + left); });
  const items = debtorsOf(data.debtRows, now).filter(d => adv.has(d.key)).map(d => ({
    key: d.key, text: d.name, sub: `Qarzi ${money(d.sum)}, bizdagi puli ${money(adv.get(d.key))} so'm`, value: Math.min(d.sum, adv.get(d.key)), card: d.name,
  }));
  return { code: 'debt-advance', level: 'maslahat', title: "Qarzi ham, bizda puli ham bor", why: "Qarzni oldindan bergan pulidan yopib qo'ysangiz, hisob toza bo'ladi.", to: '/debts', btn: 'Qarzlar', items };
}
function debtNoPhone(data, now) {
  const items = debtorsOf(data.debtRows, now).filter(d => !phoneOf(data, d.name)).map(d => ({ key: d.key, text: d.name, sub: 'Telefon raqami yozilmagan', value: d.sum, card: d.name }));
  return { code: 'debt-no-phone', level: 'maslahat', title: "Qarzdor, lekin telefoni yo'q", why: "Telefonsiz qarzni so'rab bo'lmaydi. Raqamini yozib qo'ying.", to: '/customers', btn: 'Mijozlar', items };
}

// ── Sotuv ────────────────────────────────────────────────────────────────────
function saleChecks(data, now) {
  const cost = costFinder(data);
  const loss = [], zero = [], odd = [];
  allSalesOf(data).filter(r => daysAgo(rowTs(r), now) <= 60 && num(r.tons) > 0).sort((a, b) => rowTs(b) - rowTs(a)).forEach(r => {
    const p = num(r.pricePerTon), base = { key: String(r.id), text: r.customer || 'Mijoz yozilmagan', card: r.customer };
    if (p <= 0) { zero.push({ ...base, sub: `${r.date}, ${tn(r.tons)} tonna` }); return; }
    const c = cost(r);
    if (!c) return;
    // Narx 3 barobardan ko'p farq qilsa — bu zarar emas, nol adashgan
    if (p > c.price * 3 || p < c.price / 3) { odd.push({ ...base, sub: `${r.date}: 1 tonnasi ${money(p)} deb yozilgan, zavoddan ${money(c.price)} ga olingan`, value: saleSumOf(r) }); return; }
    if (p < c.price) loss.push({ ...base, sub: `${r.date}, ${tn(r.tons)} tonna: ${money(p)} ga sotilgan, ${c.exact ? '' : 'taxminan '}${money(c.price)} ga olingan`, value: (c.price - p) * num(r.tons) });
  });
  return [
    { code: 'sale-loss', level: 'xato', title: 'Zarariga sotilgan', why: "Sotish narxi zavoddan olingan narxdan past. O'ngda qancha zarar bo'lgani yozilgan.", to: '/distribution', btn: 'Sotuvlar', items: loss },
    { code: 'sale-odd', level: 'xato', title: 'Sotuv narxida nol adashganga o\'xshaydi', why: 'Narx zavod narxidan juda katta yoki juda kichik farq qiladi.', to: '/distribution', btn: 'Tuzatish', items: odd },
    { code: 'sale-zero', level: 'ogoh', title: 'Narxi yozilmagan sotuvlar', why: "Sement ketgan, lekin pul ham, qarz ham yozilmagan.", to: '/distribution', btn: "Narxni yozish", items: zero },
  ];
}
function saleTwice(data, now) {
  const rows = (data.salesRows || []).filter(r => daysAgo(rowTs(r), now) <= 30 && num(r.createdAt) > 1e11).sort((a, b) => a.createdAt - b.createdAt);
  const last = new Map(), items = [];
  rows.forEach(r => {
    const k = `${custId(r)}|${r.date}|${num(r.tons)}|${num(r.pricePerTon)}|${r.paymentChannel || ''}`;
    const p = last.get(k);
    // Turli zavod yukidan bo'lsa — bu ikkita haqiqiy mashina
    if (p && r.createdAt - p.createdAt <= 3 * 60e3 && (r.recvId ?? null) === (p.recvId ?? null))
      items.push({ key: String(r.id), text: r.customer || 'Mijoz yozilmagan', sub: `${r.date}: ${tn(r.tons)} tonna 3 daqiqa ichida ikki marta yozilgan`, value: saleSumOf(r), card: r.customer });
    last.set(k, r);
  });
  return { code: 'sale-twice', level: 'ogoh', title: "Bitta sotuv ikki marta yozilganmi?", why: "Bir mijozga bir xil tonna ketma-ket yozilgan. Haqiqatan ikkita mashina bo'lsa, yashirib qo'ying.", to: '/distribution', btn: 'Sotuvlar', items };
}

// ── Mijozlar ─────────────────────────────────────────────────────────────────
function customerStopped(data, now) {
  const m = new Map();
  allSalesOf(data).forEach(r => {
    const k = custId(r); if (!k) return;
    const g = m.get(k) || { name: r.customer, days: new Set(), sum: 0 };
    g.days.add(dayStart(rowTs(r))); g.sum += saleSumOf(r); m.set(k, g);
  });
  const items = [...m.entries()].map(([key, g]) => {
    const d = [...g.days].sort((a, b) => a - b);
    if (d.length < 4) return null;
    const gap = (d[d.length - 1] - d[0]) / DAY / (d.length - 1);
    const quiet = daysAgo(d[d.length - 1], now);
    if (quiet < Math.max(10, gap * 3) || quiet > 120) return null;
    return { key, text: g.name, sub: `Har ${Math.max(1, Math.round(gap))} kunda olardi, ${quiet} kundan beri yo'q`, value: g.sum, card: g.name, phone: phoneOf(data, g.name), msg: `Assalomu alaykum, ${g.name}! Sement kerak emasmi? Yangi yuk keldi.` };
  }).filter(Boolean).sort((a, b) => b.value - a.value);
  return { code: 'customer-stopped', level: 'maslahat', title: "Doimiy mijoz kelmay qoldi", why: "Boshqa joydan olayotgan bo'lishi mumkin. O'ngda jami qancha olgani yozilgan.", to: '/monitoring', btn: 'Mijoz nazorati', items };
}

// ── Sement va zavod ──────────────────────────────────────────────────────────
function stockLow(data, now) {
  const s = stockOf(data, now);
  const need = Math.ceil(s.perDay * 14 - s.tons);
  return { code: 'stock-low', level: s.daysLeft !== null && s.daysLeft <= 2 ? 'xato' : 'ogoh', title: 'Sement tugayapti', why: "Oxirgi 30 kundagi sotuvga qarab hisoblandi.", to: '/recv_tons', btn: 'Olingan tonna',
    items: s.daysLeft !== null && s.daysLeft <= 5 ? [{ key: 'all', text: s.daysLeft < 1 ? 'Bugun tugaydi' : `${s.daysLeft} kunga yetadi`, sub: `Omborda ${tn(s.tons)} tonna, kuniga ${tn(s.perDay)} tonna ketyapti. 2 haftaga yetishi uchun ${tn(need)} tonna oling` }] : [] };
}
function loadsLost(data, now) {
  const items = openLoads(data, now).filter(x => x.days >= 1).map(x => ({
    key: String(x.row.id), text: [x.row.vehicleNo || 'Raqamsiz mashina', x.row.source].filter(Boolean).join(', '),
    sub: `${x.days} kun oldin kelgan, ${tn(x.left)} tonna${x.row.worker ? `. ${x.row.worker} yozgan` : ''}`, value: x.left * num(x.row.pricePerTon),
  }));
  return { code: 'loads-lost', level: 'xato', title: 'Yuk kelgan, lekin hech kimga yozilmagan', why: "Mijozga ketgan bo'lsa, qarzi yozilmagan: pulini hech kim so'ramaydi. Yuk kimga ketganini aniqlang.", to: '/egasiz', btn: 'Yozish', items };
}
function stockCounts(data) {
  const whOf = data.whOf || (r => r.warehouseId || 'main');
  const items = openCounts(data, whOf).map(({ row, diff, redo }) => ({ key: String(row.id), text: `${row.name}: ${tn(Math.abs(diff))} tonna ${diff < 0 ? 'kam' : 'ortiq'}`, sub: `${row.date} kuni ${row.worker || 'xodim'} sanagan. ${redo ? "To'g'rilangandan keyin eski kunga yozuv kiritilgan, qoldiqni qayta to'g'rilang." : reasonOf(row, diff, data, whOf)?.text || ''}` }));
  return { code: 'count-diff', level: items.some(x => / kam$/.test(x.text)) ? 'xato' : 'ogoh', title: "Omborni sanaganda qoldiq to'g'ri kelmadi", why: "Sababini toping: yozilmagan savdo yoki yo'qolgan sement bo'lishi mumkin.", to: '/sanash', btn: "Ko'rish", items };
}
function recvChecks(data, now) {
  const noPrice = [], pending = [], twice = [], seen = new Map();
  (data.recvRows || []).forEach(r => {
    const text = [r.source || 'Zavod yozilmagan', r.vehicleNo].filter(Boolean).join(', ');
    const sub = `${r.date}, ${tn(r.tons)} tonna`;
    if (r.pending) { if (daysAgo(rowTs(r), now) >= 1) pending.push({ key: String(r.id), text, sub }); return; }
    if (num(r.pricePerTon) <= 0 && daysAgo(rowTs(r), now) <= 90) noPrice.push({ key: String(r.id), text, sub });
    if (!r.vehicleNo || daysAgo(rowTs(r), now) > 60) return;
    const k = [nameKey(r.source), r.vehicleNo, r.date, num(r.tons), r.factoryTime || '', r.cardName || '', r.contractNo || ''].join('|');
    if (seen.has(k)) twice.push({ key: String(r.id), text, sub, value: num(r.tons) * num(r.pricePerTon) }); else seen.set(k, 1);
  });
  return [
    { code: 'recv-twice', level: 'ogoh', title: 'Bitta yuk ikki marta yozilganmi?', why: 'Zavod, mashina, kun va tonna bir xil. Ortiqchasi qoldiqni va zavod qarzini oshirib yuboradi.', to: '/recv_tons', btn: "Ko'rish", items: twice },
    { code: 'recv-no-price', level: 'ogoh', title: 'Kelgan yukning narxi yozilmagan', why: "Narxsiz yuk zavod qarziga va foydaga qo'shilmaydi.", to: '/recv_tons', btn: 'Narxni yozish', items: noPrice },
    { code: 'recv-pending', level: 'ogoh', title: 'Kelgan yuk tasdiqlanmagan', why: "Tasdiqlanmaguncha omborga qo'shilmaydi.", to: '/recv_tons', btn: 'Tasdiqlash', items: pending },
  ];
}
function tickets(data, now) {
  const short = reconcile(data.birjaRows || [], data.recvRows || [], data.birjaClosed || []).rows
    .filter(r => !r.closed && (r.status === 'kam' || r.status === 'zavod_yoq'))
    .filter(r => daysAgo(Math.max(...r.birja.map(rowTs)), now) >= 10)
    .map(r => ({ key: r.key, text: `Tiket ${r.ticket}`, sub: `Birjada ${tn(r.birjaTons)} tonna olingan, zavoddan ${tn(r.zavodTons)} tonna kelgan. ${tn(-r.diff)} tonna yetishmaydi` }));
  const ending = (data.tickets || []).filter(t => t.status === 'open' && num(t.totalTonna) > 0)
    .map(t => ({ t, used: ticketUse(t, data.recvRows, data.salesRows).used })).filter(x => x.used >= num(x.t.totalTonna) * 0.9)
    .map(({ t, used }) => ({ key: String(t.id), text: `Tiket ${t.number}`, sub: used > num(t.totalTonna) ? `Tiketdan ${tn(used - num(t.totalTonna))} tonna ortiq olingan` : `${tn(num(t.totalTonna) - used)} tonna qoldi` }));
  return [
    { code: 'birja-short', level: 'ogoh', title: "Pulini to'lagansiz, sement to'liq kelmagan", why: "Zavoddan so'rang: qolgan sement qachon keladi?", to: '/birja', btn: 'Solishtirish', items: short },
    { code: 'ticket-ending', level: 'maslahat', title: 'Tiket tugayapti', why: 'Yangi tiket kerakmi, oldindan o\'ylab qo\'ying.', to: '/tiketlar', btn: 'Tiketlar', items: ending },
  ];
}
function factory(data, now) {
  const have = num(data.totalCashBalance) + num(data.totalBankBalance) + num(data.totalClickBalance);
  const debt = num(data.totalSupplierDebt);
  const first = (data.recvRows || []).filter(r => !r.pending && num(r.pricePerTon) > 0).reduce((mn, r) => Math.min(mn, rowTs(r)), Infinity);
  const neverPaid = debt > 0 && !(data.supplierPayments || []).length && isFinite(first) && daysAgo(first, now) >= 30;
  return [
    { code: 'factory-never', level: 'ogoh', title: "Zavodga to'lov hali yozilmagan", why: "To'lagan bo'lsangiz-u yozmagan bo'lsangiz, qarz va o'z pulingiz noto'g'ri ko'rinadi.", to: '/supplier_debts', btn: "To'lovni yozish", items: neverPaid ? [{ key: 'all', text: 'Zavodlarga qarz', sub: "Bir oydan oshdi, birorta to'lov yo'q", value: debt }] : [] },
    { code: 'factory-more', level: 'ogoh', title: "Zavodga qarz qo'ldagi puldan ko'p", why: "Zavod pul so'rasa, yetmaydi. Qarzdor mijozlardan yig'ishni tezlashtiring.", to: '/supplier_debts', btn: 'Zavodlarga qarz', items: !neverPaid && debt > have ? [{ key: 'all', text: `Yetmaydi: ${money(debt - have)} so'm`, sub: `Zavodlarga qarz ${money(debt)}, qo'lda ${money(have)} so'm`, value: debt - have }] : [] },
  ];
}

// ── Pul va tartib ────────────────────────────────────────────────────────────
function moneyChecks(data, now) {
  const bare = [...(data.cashRows || []), ...(data.bankRows || []), ...(data.clickRows || [])]
    .filter(r => !r.auto && num(r.amount) < 0 && !isTransferRow(r) && daysAgo(rowTs(r), now) <= 30)
    .filter(r => !r.expenseType && !r.customer && !String((r.desc && r.desc.latn) || r.desc || '').trim())
    .map(r => ({ key: String(r.id), text: `${r.date}`, sub: r.worker ? `${r.worker} yozgan` : '', value: -num(r.amount) }));
  const queue = (data.bankPendingRows || []).length + num(data.pendingBankCount);
  const rows = [...allSalesOf(data), ...(data.recvRows || []), ...(data.cashRows || []), ...(data.bankRows || []), ...(data.clickRows || [])];
  const last = rows.reduce((mx, r) => Math.max(mx, num(r.createdAt) > 1e11 ? num(r.createdAt) : rowTs(r)), 0);
  const silent = last ? daysAgo(last, now) : 0;
  return [
    { code: 'expense-bare', level: 'ogoh', title: "Nimaga ketgani yozilmagan pul", why: "Sababi yozilmasa, keyin hech kim eslay olmaydi.", to: '/kassir?tab=chiqim', btn: 'Kassir', items: bare },
    { code: 'bank-unknown', level: 'ogoh', title: "Bankdan kelgan pul kimniki ekani yozilmagan", why: "Belgilamasangiz, mijoz to'lagan bo'lsa ham qarzdor bo'lib turadi.", to: '/income_bank', btn: 'Belgilash', items: queue ? [{ key: 'all', text: `${queue} ta to'lov`, sub: "Har biriga mijozni tanlang" }] : [] },
    { code: 'no-records', level: 'ogoh', title: "Dasturga yozilmay qolyapti", why: "Sotuv yoki pul bo'lgan bo'lsa, unutmasdan yozib qo'ying.", to: '/kassir', btn: 'Kassir', items: silent >= 3 ? [{ key: String(dayStart(last)), text: `${silent} kundan beri yozuv yo'q`, sub: `Oxirgisi ${new Date(last).toLocaleDateString('ru-RU')}` }] : [] },
  ];
}
// Server jurnali (kim nima qildi): oxirgi 7 kundagi eng xavfli harakatlar
function journal(entries, now) {
  const items = (entries || []).filter(e => now - num(e.ts) <= 7 * DAY && (e.flags || []).some(f => f.severity === 'critical'))
    .map(e => ({ key: String(e.id ?? e.ts), text: e.userName || 'Xodim', sub: `${new Date(e.ts).toLocaleDateString('ru-RU')}: ${e.label || ''}. ${(e.flags || []).filter(f => f.severity === 'critical').map(f => f.text).join('; ')}`, value: Math.abs(num(e.amount)) || undefined }));
  return { code: 'journal', level: 'xato', title: "Eski kunga yozuv kiritilgan yoki o'zgartirilgan", why: "Yopilgan kunning hisobi o'zgargan. Xodimdan sababini so'rang.", to: '/audit', btn: 'Kim nima qildi', items };
}

/** Barcha qoidalar. `hidden` — yashirilganlar: { 'code|key': vaqt }, 30 kun yashirin turadi. */
export function runRobot(data, { now = Date.now(), entries = [], hidden = {} } = {}) {
  const audit = auditState(data).map(f => ({ code: `audit-${f.code}`, level: f.level, title: f.title, why: '', to: '/tekshiruv', btn: 'Batafsil', items: [].concat(f.detail || []).map(d => ({ key: String(d), text: String(d) })) }));
  const all = [
    loadsLost(data, now), stockCounts(data), ...audit, journal(entries, now),
    ...saleChecks(data, now), saleTwice(data, now),
    debtAgain(data, now), debtOld(data, now), debtOneBig(data, now), debtAndAdvance(data, now), debtNoPhone(data, now),
    stockLow(data, now), ...recvChecks(data, now), ...tickets(data, now), ...factory(data, now),
    ...moneyChecks(data, now), customerStopped(data, now),
  ];
  // Bitta mijoz ikki joyda chiqmasin: "yana qarzga olyapti" bo'lsa, "eski qarz"da takrorlanmaydi
  const again = new Set(all.find(f => f.code === 'debt-again').items.map(i => i.key));
  const isHidden = (f, i) => { const at = num(hidden[`${f.code}|${i.key}`]); return at > 0 && now - at < 30 * DAY; };
  let hiddenCount = 0;
  const findings = all.map(f => ({ ...f, items: f.items.filter(i => {
    if (f.code === 'debt-old' && again.has(i.key)) return false;
    if (isHidden(f, i)) { hiddenCount += 1; return false; }
    return true;
  }) })).filter(f => f.items.length).map(f => ({ ...f, value: f.items.reduce((s, i) => s + num(i.value), 0) }))
    .sort((a, b) => LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.value - a.value);
  const count = (l) => findings.filter(f => f.level === l).length;
  return { findings, hiddenCount, xato: count('xato'), ogoh: count('ogoh'), maslahat: count('maslahat') };
}
