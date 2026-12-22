import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../context/DataContext';
import { parseNum } from '../lib/parseNum';
import { excelDateToStr } from '../lib/excelDate';
import { writtenByHand } from '../lib/bankImport';
import CustomerSelect from '../components/CustomerSelect';
import MoneyChannel, { useChannel } from '../components/MoneyChannel';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const QUEUE_PAGE = 50;

// Pul shu yerda qo'lda kiritilmaydi: Kassirdan kiradi. Bu yerda bank fayli
// yuklanadi va har bir pul kimniki ekani belgilanadi.
export default function IncomeBank() {
  const { bankPendingRows, importOborotka, confirmBankPendingRow, deleteBankPendingRow, totalBankBalance } = useData();
  const { list } = useChannel('bank');
  const fileRef = useRef();
  const [msg, setMsg] = useState('');
  const timer = useRef();
  const flash = (m) => { setMsg(m); clearTimeout(timer.current); timer.current = setTimeout(() => setMsg(''), 5000); };
  const [bankEnd, setBankEnd] = useState(null); // fayldagi oxirgi qoldiq
  const [more, setMore] = useState(false);
  const [edits, setEdits] = useState({}); // { [id]: { customer, izoh } }
  const getEdit = (id) => edits[id] || { customer: '', izoh: '' };
  const setEdit = (id, patch) => setEdits(p => ({ ...p, [id]: { ...getEdit(id), ...patch } }));

  // ── Oborotka Excel parser ─────────────────────────────────────────────────
  const handleOborotka = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const wb = XLSX.read(ev.target.result, { type: 'array', cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

        // Oxirgi qoldiq
        let closingBal = null;
        for (const row of raw) {
          const text = String(row.join(' '));
          const mC = text.match(/кон[^:]*[:\s]+([0-9][0-9\s,.]+)/i);
          if (mC) closingBal = parseNum(mC[1].replace(/\s/g,''));
        }

        // Sarlavha qatorini topish
        let hIdx = -1;
        for (let i = 0; i < raw.length; i++) {
          if (raw[i].some(c => /дата|date/i.test(String(c)))) { hIdx = i; break; }
        }
        if (hIdx < 0) { alert('Bu faylda "Дата" ustuni topilmadi. Bankdan olingan Excel faylni tanlang.'); return; }

        const hdrs = raw[hIdx].map(c => String(c).toLowerCase().replace(/\s+/g,' ').trim());
        const col = (...keys) => {
          for (const k of keys) {
            const i = hdrs.findIndex(h => h.includes(k));
            if (i >= 0) return i;
          }
          return -1;
        };

        const iDate   = col('дата', 'date');
        const iOrg    = col('счет', 'инн', 'контраг', 'отправ', 'получат');
        const iDebet  = col('дебет', 'debet', 'расход');
        const iKredit = col('кредит', 'kredit', 'приход');
        const iNazn   = col('назначение', 'описание', 'izoh', 'наз');

        const rows = [];
        for (let i = hIdx + 1; i < raw.length; i++) {
          const row = raw[i];
          const rawDate = row[iDate];
          if (!rawDate && !row.some(c => c !== '')) continue;

          const debet  = iDebet  >= 0 ? parseNum(row[iDebet])  : 0;
          const kredit = iKredit >= 0 ? parseNum(row[iKredit]) : 0;
          if (!debet && !kredit) continue;

          // Tashkilot nomini ajratish: "12345/INN/TASHKILOT NOMI" → "TASHKILOT NOMI"
          const orgFull = String(row[iOrg] ?? '').trim();
          const parts   = orgFull.split('/');
          const orgName = parts.length >= 3 ? parts.slice(2).join('/').trim() : orgFull;
          const naznachenie = iNazn >= 0 ? String(row[iNazn] ?? '').trim() : '';

          // Sanani formatlash — barcha importlar bilan bir xil funksiya orqali
          // (seriya raqami, matn, ISO — hammasi "kk.oo.yyyy" ga keladi).
          const dateStr = excelDateToStr(rawDate);

          // Bizning oborotkada: Kredit = kirim, Debet = chiqim
          if (kredit > 0) rows.push({ date: dateStr, orgName, amount: kredit, type: 'kirim',  naznachenie });
          if (debet  > 0) rows.push({ date: dateStr, orgName, amount: debet,  type: 'chiqim', naznachenie });
        }

        if (!rows.length) { alert("Bu fayldan summa topilmadi.\n\nDebet va Kredit ustunlari borligini tekshiring."); return; }

        setBankEnd(closingBal);
        const res = importOborotka(rows);
        flash(!res.added ? "Bu fayl oldin yuklangan, yangi pul yo'q" : `${res.added} ta pul qo'shildi${res.skipped > 0 ? `, ${res.skipped} tasi oldin yuklangan` : ''}`);
      } catch (err) {
        console.error(err);
        alert("Faylni o'qib bo'lmadi. Excel fayl ekanini tekshiring.");
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const said = (applied, advance) => [applied > 0 && `${fmt(applied)} so'm qarzidan yechildi`, advance > 0 && `${fmt(advance)} so'm avansga yozildi`].filter(Boolean).join(', ') || 'Yozildi';

  const confirmOne = (r) => {
    const e = getEdit(r.id);
    const res = confirmBankPendingRow(r.id, { customer: e.customer, izoh: e.izoh });
    flash(said(res?.applied, res?.advance));
    setEdits(p => { const n = { ...p }; delete n[r.id]; return n; });
  };

  const queue = bankPendingRows.map(r => ({ ...r, hand: writtenByHand(r, list) }));
  const clean = queue.filter(r => !r.hand);
  const sumOf = (t) => queue.filter(r => r.type === t).reduce((s, r) => s + Number(r.amount || 0), 0);

  // Kassirda allaqachon yozilgani "Hammasini yozish"ga kirmaydi — pul ikki marta hisoblanmasin
  const confirmAll = () => {
    const noName = clean.filter(r => r.type === 'kirim' && !getEdit(r.id).customer).length;
    if (!window.confirm(`${clean.length} ta pul yozilsinmi?${noName ? `\n\n${noName} tasida mijoz tanlanmagan. Ular hech kimning qarzidan yechilmaydi.` : ''}`)) return;
    let applied = 0, advance = 0;
    clean.forEach(r => {
      const e = getEdit(r.id);
      const res = confirmBankPendingRow(r.id, { customer: e.customer, izoh: e.izoh });
      applied += res?.applied || 0; advance += res?.advance || 0;
    });
    setEdits({});
    flash(said(applied, advance));
  };
  const drop = (r) => { if (window.confirm(`Shu qator ro'yxatdan olib tashlansinmi?\n\n${r.orgName || r.naznachenie || ''}, ${fmt(r.amount)} so'm. Hisobga yozilmaydi.`)) deleteBankPendingRow(r.id); };
  const diff = bankEnd == null ? 0 : totalBankBalance - bankEnd;

  return (
    <>
      {msg && <div className="ks-t" role="status">{msg}</div>}
      <MoneyChannel channel="bank" name="Bankda" inName="Bank" actions={<>
        <button className="btn" onClick={() => fileRef.current.click()}>Bank faylini yuklash</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" onChange={handleOborotka} style={{ display: 'none' }} />
      </>}>
        {bankEnd != null && (
          <div className="im">
            {queue.length > 0 ? <>Bank faylida oxirida <b>{fmt(bankEnd)} so'm</b> turibdi. Pastdagi pullarni yozib bo'lgach, bizdagi hisob bilan solishtiramiz.</>
              : Math.abs(diff) < 1 ? <>Bank fayli bilan hisobimiz <b>to'g'ri keldi</b>: {fmt(bankEnd)} so'm.</>
                : <><b className="bad">Bank fayli bilan {fmt(Math.abs(diff))} so'm farq bor.</b> Bankda {fmt(bankEnd)}, bizda {fmt(totalBankBalance)}. {diff > 0 ? 'Biror chiqim yozilmagan yoki pul ikki marta yozilgan.' : "Biror kirim yozilmagan yoki boshidagi pul noto'g'ri."}</>}
            {' '}<button className="rb-n" onClick={() => setBankEnd(null)}>Yopish</button>
          </div>
        )}

        {queue.length > 0 && (
          <section className="bk-q">
            <h2 className="rt-h">Bank faylidan {queue.length} ta pul hali yozilmagan</h2>
            <p className="pg-t">{[sumOf('kirim') > 0 && `${fmt(sumOf('kirim'))} so'm kelgan`, sumOf('chiqim') > 0 && `${fmt(sumOf('chiqim'))} so'm ketgan`].filter(Boolean).join(', ')}. Kelgan pulda mijozni tanlasangiz, u qarzidan yechiladi, ortgani avansga yoziladi. Zavodga berilgan pulni bu yerdan olib tashlab, "Zavodlarga qarz" sahifasida yozing.</p>
            <table className="tb">
              <thead><tr><th>Bank faylidagi yozuv</th><th>Sana</th><th className="n">Summa</th><th>Kimniki</th><th>Izoh</th><th /></tr></thead>
              <tbody>
                {queue.slice(0, more ? undefined : QUEUE_PAGE).map(r => (
                  <tr key={r.id}>
                    <td className="h">{r.orgName || "Nomi yo'q"}{r.naznachenie && <small>{r.naznachenie.slice(0, 90)}{r.naznachenie.length > 90 ? '…' : ''}</small>}{r.hand && <small className="bad">{r.hand.date} kuni shu summa yozilgan ({r.hand.who || r.hand.note || r.hand.what}). Ikki marta yozmang.</small>}</td>
                    <td data-l="Sana">{r.date || '—'}</td>
                    <td className={`n big ${r.type === 'kirim' ? 'in' : ''}`} data-l="Summa">{r.type === 'kirim' ? '+' : '−'}{fmt(r.amount)}</td>
                    <td><CustomerSelect value={getEdit(r.id).customer} onChange={v => setEdit(r.id, { customer: v })} placeholder={r.type === 'kirim' ? 'Mijozni tanlang' : 'Kimga (shart emas)'} width="100%" /></td>
                    <td><input className="bk-i" aria-label="Izoh" value={getEdit(r.id).izoh} onChange={e => setEdit(r.id, { izoh: e.target.value })} placeholder="Izoh" /></td>
                    <td className="a"><div className="rb-b"><button onClick={() => confirmOne(r)}>Yozish</button><button className="q" onClick={() => drop(r)}>Olib tashlash</button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!more && queue.length > QUEUE_PAGE && <button className="rb-n" onClick={() => setMore(true)}>Yana {queue.length - QUEUE_PAGE} tasini ko'rsatish</button>}
            <div className="pg-go">
              {clean.length > 1 && <button className="btn" onClick={confirmAll}>{clean.length} tasini birdan yozish</button>}
              {queue.length > 1 && <button className="btn q" onClick={() => { if (window.confirm(`${queue.length} ta qatorning hammasi olib tashlansinmi?\n\nHech biri hisobga yozilmaydi.`)) { queue.forEach(r => deleteBankPendingRow(r.id)); setEdits({}); } }}>Hammasini olib tashlash</button>}
            </div>
          </section>
        )}
      </MoneyChannel>
    </>
  );
}
