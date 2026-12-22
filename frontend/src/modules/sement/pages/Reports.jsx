// Hisobotlar: kunni tanlaysiz → oddiy gap bilan javob → jadval → hozirgi holat.
// Hisob lib/reportData.js (davr) va lib/homeData.js netWorth (hozir) da — bu yerda faqat ko'rinish.
import { useState, useMemo } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import CustomerCard from '../components/CustomerCard';
import { totalDriverDebt } from '../lib/driverBalance';
import { buildReport, parseDate } from '../lib/reportData';
import { generateReportExcel } from '../lib/reportExcel';
import { netWorth } from '../lib/homeData';
import { todayISO, isoToRu } from '../lib/dateRange';

const fmt  = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('ru-RU');

// MAHALLIY sana: toISOString() UTC beradi va O'zbekistonda (UTC+5) "Shu oy" bir kun
// oldin boshlanib, "Kecha" esa avvalgi kunni ko'rsatardi.
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function presetRange(key, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const t = iso(now);
  switch (key) {
    case 'today':     return [t, t];
    case 'yesterday': { const yd = iso(new Date(y, m, d - 1)); return [yd, yd]; }
    case 'week':      return [iso(new Date(y, m, d - (now.getDay() + 6) % 7)), t];
    case 'lastmonth': return [iso(new Date(y, m - 1, 1)), iso(new Date(y, m, 0))];
    case 'year':      return [iso(new Date(y, 0, 1)), t];
    case 'all':       return ['2020-01-01', t];
    default:          return [iso(new Date(y, m, 1)), t];
  }
}

const PRESETS = [
  ['today', 'Bugun'], ['yesterday', 'Kecha'], ['week', 'Shu hafta'], ['month', 'Shu oy'],
  ['lastmonth', "O'tgan oy"], ['year', 'Shu yil'], ['all', 'Hammasi'],
];

export default function Reports() {
  const data = useData();
  const navigate = useNavigate();
  const [preset, setPreset] = useState('month');
  const [[from, to], setRange] = useState(() => presetRange('month'));
  const [busy, setBusy] = useState(false);
  const [card, setCard] = useState(null);

  const pick = (key) => { setPreset(key); setRange(presetRange(key)); };
  const custom = (f, t) => { if (!f || !t) return; setPreset('custom'); setRange(f <= t ? [f, t] : [t, f]); };

  const fromTs = useMemo(() => new Date(from + 'T00:00:00').getTime(), [from]);
  const toTs   = useMemo(() => new Date(to   + 'T23:59:59.999').getTime(), [to]);
  const report = useMemo(() => buildReport(data, fromTs, toTs), [data, fromTs, toTs]);
  const inRange = (r) => { const t = parseDate(r.date) || Number(r.createdAt || r.id || 0); return t >= fromTs && t <= toTs; };

  // Xodim qarzi — JORIY OY (WorkerSalary bilan bir xil)
  const nowMonth = (() => { const n = new Date(); return `${String(n.getMonth() + 1).padStart(2, '0')}.${n.getFullYear()}`; })();
  const workerDebt = (data.workers || []).reduce((s, w) => s + Math.max(0, Number(w.salary || 0) - (data.salaryPayments || [])
    .filter(p => p.workerId === w.id && (p.date || '').endsWith(nowMonth))
    .reduce((a, p) => a + Number(p.amount || 0), 0)), 0);
  const driverDebt = totalDriverDebt(data.drivers || [], data);
  const worth = netWorth(data, { workerDebt, driverDebt });

  const label = from === to ? isoToRu(from) : `${isoToRu(from)} — ${isoToRu(to)}`;
  const { sales, recv, finance: f } = report;
  const diff = report.periodNetCash;

  const handleExcel = async () => {
    setBusy(true);
    try {
      await generateReportExcel(report, {
        appName: (data.appSettings?.appName || 'SEMENT') + ' — MOLIYAVIY HISOBOT',
        fromLabel: isoToRu(from), toLabel: isoToRu(to),
        generatedAt: new Date().toLocaleString('ru-RU'),
        worker: data.currentWorker || data.currentUser?.name || '',
        fileName: `sement-hisobot_${from}_${to}.xlsx`,
        raw: data, inRange,
      });
    } catch (e) {
      alert('Excel yaratishda xato: ' + e.message);
    } finally {
      setBusy(false);
    }
  };

  const channels = [
    ["Naqd to'ladi", sales.byChannel.naqd], ["Bank orqali to'ladi", sales.byChannel.bank], ["Click orqali to'ladi", sales.byChannel.click],
    ['Qarzga oldi (nasiya)', sales.byChannel.nasiya], ['Oldin bergan pulidan (avans)', sales.byChannel.avans],
  ].filter(([, v]) => v > 0);
  const flows = [['Naqd', f.naqdIn, f.naqdOut], ['Bank', f.bankIn, f.bankOut], ['Click', f.clickIn, f.clickOut]];

  return (
    <div className="sr">
      <div className="sr-pick no-print">
        <div className="chips">{PRESETS.map(([k, l]) => <button key={k} className={preset === k ? 'on' : ''} onClick={() => pick(k)}>{l}</button>)}</div>
        <div className="dates">
          <input type="date" aria-label="Qaysi kundan" value={from} max={todayISO()} onChange={e => custom(e.target.value, to)} />
          <span>dan</span>
          <input type="date" aria-label="Qaysi kungacha" value={to} max={todayISO()} onChange={e => custom(from, e.target.value)} />
          <span>gacha</span>
          <button className="btn q" onClick={() => window.print()}>Chop etish</button>
          <button className="btn" onClick={handleExcel} disabled={busy}>{busy ? 'Tayyorlanmoqda…' : 'Excelga olish'}</button>
        </div>
      </div>

      <h2 className="sr-when">{label}</h2>

      <div className="sr-say">
        <button onClick={() => navigate('/distribution')}>
          <span>Sotdik</span><b>{fmt(sales.totalSum)}<small>so'm</small></b>
          <em>{fmtT(sales.totalTons)} tonna, {sales.rows.length} ta sotuv</em>
        </button>
        <button onClick={() => navigate('/recv_tons')}>
          <span>Zavoddan oldik</span><b>{fmtT(recv.totalTons)}<small>tonna</small></b>
          <em>{fmt(recv.totalCost)} so'mlik, {recv.rows.length} ta mashina</em>
        </button>
        <button onClick={() => navigate('/gen_info?tab=cash&all=1')}>
          <span>Pul keldi</span><b>{fmt(report.moneyIn)}<small>so'm</small></b>
          <em>Naqd, bank va Click birga</em>
        </button>
        <button onClick={() => navigate('/kassir?tab=xarajat')}>
          <span>Pul ketdi</span><b>{fmt(report.moneyOut)}<small>so'm</small></b>
          <em>Nimaga ketganini ko'rish</em>
        </button>
      </div>
      <p className={`sr-diff ${diff < 0 ? 'bad' : ''}`}>
        {diff === 0 ? 'Kelgan va ketgan pul teng.' : diff > 0
          ? <>Kelgan pul ketganidan <b>{fmt(diff)} so'm ko'p</b>.</>
          : <>Ketgan pul kelganidan <b>{fmt(-diff)} so'm ko'p</b>.</>}
      </p>

      <div className="sr-two">
        <section>
          <h3>Mijozlar qanday to'ladi</h3>
          {channels.length === 0 ? <p className="sh-ok">Bu kunlarda sotuv yo'q.</p> : (
            <table><tbody>
              {channels.map(([l, v]) => <tr key={l}><td>{l}</td><td className="n">{fmt(v)}</td></tr>)}
            </tbody><tfoot><tr><td>Jami sotdik</td><td className="n">{fmt(sales.totalSum)}</td></tr></tfoot></table>
          )}
        </section>
        <section>
          <h3>Pul qayerga keldi, qayerdan ketdi</h3>
          <table>
            <thead><tr><th /><th className="n">Keldi</th><th className="n">Ketdi</th></tr></thead>
            <tbody>{flows.map(([l, a, b]) => <tr key={l}><td>{l}</td><td className="n">{fmt(a)}</td><td className="n">{fmt(b)}</td></tr>)}</tbody>
            <tfoot><tr><td>Jami</td><td className="n">{fmt(report.moneyIn)}</td><td className="n">{fmt(report.moneyOut)}</td></tr></tfoot>
          </table>
        </section>
      </div>

      <section className="sr-worth">
        <h3>O'z pulimiz qancha <small>(hozirgi holat, tanlangan kunga bog'liq emas)</small></h3>
        <div className="sr-two">
          <table>
            <thead><tr><th>Bizda bor</th><th /></tr></thead>
            <tbody>
              <Go to="/gen_info" nav={navigate} l="Kassa, bank va Clickdagi pul" v={worth.has.money} />
              <Go to="/debts" nav={navigate} l="Mijozlar bizga qarz" v={worth.has.debts} />
              <Go to="/gen_info?tab=cement" nav={navigate} l={`Ombordagi sement (${fmtT(worth.tons)} tonna × ${fmt(worth.price)})`} v={worth.has.cement} />
            </tbody>
            <tfoot><tr><td>Jami</td><td className="n">{fmt(worth.hasSum)}</td></tr></tfoot>
          </table>
          <table>
            <thead><tr><th>Biz berishimiz kerak</th><th /></tr></thead>
            <tbody>
              <Go to="/supplier_debts" nav={navigate} l="Zavodlarga qarz" v={worth.owe.factory} />
              <Go to="/advances" nav={navigate} l="Mijozlar oldindan bergan pul" v={worth.owe.advances} />
              <Go to="/worker_salary" nav={navigate} l="Ishchilar oyligi (shu oy)" v={worth.owe.workers} />
              <Go to="/drivers" nav={navigate} l="Haydovchilarga" v={worth.owe.drivers} />
            </tbody>
            <tfoot><tr><td>Jami</td><td className="n">{fmt(worth.oweSum)}</td></tr></tfoot>
          </table>
        </div>
        <p className={`sr-net ${worth.net < 0 ? 'bad' : ''}`}><span>Hammasini hisoblasak, o'zimizniki</span><b>{fmt(worth.net)}<small>so'm</small></b></p>
        <p className="sr-note">Sement oxirgi olingan narxda hisoblandi. Zavodga to'langan pul yozilmagan bo'lsa, bu raqam kam chiqadi.</p>
      </section>

      <section>
        <h3>Kim ko'p oldi</h3>
        {report.topCustomers.length === 0 ? <p className="sh-ok">Bu kunlarda sotuv yo'q.</p> : (
          <table>
            <thead><tr><th>Mijoz</th><th className="n">Tonna</th><th className="n">Summa, so'm</th></tr></thead>
            <tbody>
              {report.topCustomers.slice(0, 15).map((x, i) => (
                <tr key={i} className="go" onClick={() => setCard(x.name)}>
                  <td><button>{x.name}</button></td><td className="n">{fmtT(x.tons)}</td><td className="n">{fmt(x.sum)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
    </div>
  );
}

function Go({ to, nav, l, v }) {
  return <tr className="go" onClick={() => nav(to)}><td><button>{l}</button></td><td className="n">{fmt(v)}</td></tr>;
}
