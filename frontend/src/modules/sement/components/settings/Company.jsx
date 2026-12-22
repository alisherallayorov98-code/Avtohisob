// Sozlamalar → Korxona va chek; Boshidagi qoldiq.
import { useState } from 'react';
import { useData } from '../../context/DataContext';
import { parseNum } from '../../lib/parseNum';
import MoneyInput from '../MoneyInput';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');

export function Company({ say }) {
  const { appSettings, updateAppSettings } = useData();
  const now = {
    appName: appSettings.appName || '', companyPhone: appSettings.companyPhone || '', companyAddress: appSettings.companyAddress || '',
    autoPrintReceipt: appSettings.autoPrintReceipt !== false, allowBulkDelete: !!appSettings.allowBulkDelete,
  };
  const [f, setF] = useState(now);
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const dirty = Object.keys(now).some(k => f[k] !== now[k]);
  const save = (e) => {
    e.preventDefault();
    if (!f.appName.trim()) { alert('Korxona nomini yozing.'); return; }
    // Faqat shu sahifadagilar yoziladi, boshqa sozlamalar tegilmaydi
    const v = { ...f, appName: f.appName.trim(), companyPhone: f.companyPhone.trim(), companyAddress: f.companyAddress.trim() };
    updateAppSettings(v); setF(v); say('Saqlandi');
  };
  return (
    <form onSubmit={save}>
      <p className="rb-say">Mijozga beriladigan chekda <b>{now.appName || 'nomsiz'}</b> deb chiqadi{now.companyPhone ? `, telefon ${now.companyPhone}` : ", telefon yozilmagan"}.</p>
      <div className="pg-f">
        <h2>Chek boshidagi yozuv</h2>
        <div className="ld-p">
          <label className="c">Korxona nomi<input value={f.appName} onChange={set('appName')} /></label>
          <label className="c">Telefon<input value={f.companyPhone} onChange={set('companyPhone')} placeholder="+998 90 000 00 00" inputMode="tel" /></label>
          <label className="c">Manzil<input value={f.companyAddress} onChange={set('companyAddress')} placeholder="Shahar, ko'cha, uy" /></label>
        </div>
      </div>
      <label className="st-c"><input type="checkbox" checked={f.autoPrintReceipt} onChange={set('autoPrintReceipt')} /><span><b>Kassir sotganda chek o'zi chiqsin</b><small>Har sotuvdan keyin printer oynasi ochiladi.</small></span></label>
      <label className="st-c"><input type="checkbox" checked={f.allowBulkDelete} onChange={set('allowBulkDelete')} /><span><b>Yuklarni ko'plab o'chirishga ruxsat</b><small>Olingan tonna sahifasida bir nechta yukni belgilab o'chirish mumkin bo'ladi. Kerak bo'lmasa yoqmang.</small></span></label>
      <div className="pg-go ks-e"><button className="btn" disabled={!dirty}>Saqlash</button>{dirty && <span>Hali saqlanmagan</span>}</div>
    </form>
  );
}

// Boshidagi qoldiq hech qaysi yozuvga bog'lanmagan: sotuvlar o'chirilsa ham jamida turaveradi.
export function Opening({ say }) {
  const d = useData();
  const ROWS = [
    ['cash', 'Naqd pul', d.cashOpening, d.setCashOpening, 'amount', "so'm"],
    ['bank', 'Bank', d.bankOpening, d.setBankOpening, 'amount', "so'm"],
    ['click', 'Click', d.clickOpening, d.setClickOpening, 'amount', "so'm"],
    ['cement', 'Sement', d.cementOpening, d.setCementOpening, 'tons', 'tn'],
  ];
  const start = () => Object.fromEntries(ROWS.map(([k, , cur, , field]) => [k, { v: String(cur?.[field] ?? 0), date: cur?.date || '' }]));
  const [f, setF] = useState(start);
  const put = (k, x) => setF(p => ({ ...p, [k]: { ...p[k], ...x } }));
  const num = (k) => (f[k].v.trim() === '' ? 0 : parseNum(f[k].v));
  const changed = ROWS.filter(([k, , cur, , field]) => num(k) !== Number(cur?.[field] || 0) || f[k].date.trim() !== (cur?.date || ''));

  const save = (e) => {
    e.preventDefault();
    for (const [k, label] of changed) {
      if (!isFinite(num(k))) { alert(`${label}: son noto'g'ri yozilgan.`); return; }
      const t = f[k].date.trim();
      if (t && !/^\d{2}\.\d{2}\.\d{4}$/.test(t)) { alert(`${label}: sanani 01.12.2026 kabi yozing.`); return; }
    }
    const lines = changed.map(([k, label, cur, , field, unit]) => `${label}: ${fmt(cur?.[field])} → ${fmt(num(k))} ${unit}`);
    const minus = changed.some(([k]) => num(k) < 0) ? '\n\nDiqqat: minus son yozilgan.' : '';
    if (!window.confirm(`Saqlansinmi?\n\n${lines.join('\n')}${minus}\n\nHozirgi qoldiq ham shunga qarab o'zgaradi.`)) return;
    changed.forEach(([k, , , set, field]) => set(p => ({ ...p, [field]: num(k), date: f[k].date.trim() })));
    say('Saqlandi');
  };

  return (
    <form onSubmit={save}>
      <p className="rb-say">Dasturni boshlagan kuni qo'lingizda <b>qancha pul va sement</b> bor edi?</p>
      <p className="pg-t">Bir marta yoziladi va hamma qoldiqqa qo'shiladi. Bosh sahifadagi pul yoki sement noto'g'ri ko'rinsa, birinchi shu yerni tekshiring. Noldan boshlagan bo'lsangiz, 0 qoldiring.</p>
      <div className="pg-f">
        {ROWS.map(([k, label, , , , unit]) => (
          <div className="ld-p" key={k}>
            <label className="c">{label} ({unit})<MoneyInput value={f[k].v} onChange={e => put(k, { v: e.target.value })} /></label>
            <label>{label}, qaysi kunda<input value={f[k].date} onChange={e => put(k, { date: e.target.value })} placeholder="01.12.2026" /></label>
          </div>
        ))}
        <div className="pg-go"><button className="btn" disabled={!changed.length}>Saqlash</button>{changed.length > 0 && <span>Hali saqlanmagan</span>}</div>
      </div>
    </form>
  );
}
