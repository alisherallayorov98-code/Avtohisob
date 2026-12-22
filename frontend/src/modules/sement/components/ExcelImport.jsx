// ─────────────────────────────────────────────────────────────────────────────
// Excel orqali import — qayta ishlatiladigan komponent.
//   1) Bo'sh shablon (.xlsx) yuklab olish
//   2) To'ldirilgan faylni yuklash → ustunlar avtomatik moslanadi
//   3) Ko'rib chiqish (nechta yozuv) → "Import qilish"
//
// Props:
//   title, sheetName, templateName
//   columns: [{ key, header, aliases?, required? }]
//   onImport: (rows) => { added, skipped }   // haqiqiy qo'shishni ota komponent bajaradi
//   hint?: ko'rsatma matni;  sum?: jami ko'rsatiladigan ustun kaliti
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react';
import * as XLSX from 'xlsx';

import { excelDateToStr } from '../lib/excelDate';
import { parseNum } from '../lib/parseNum';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/[ʻʼ'`]/g, "'");

export default function ExcelImport({ title, sheetName, templateName, columns, onImport, hint, sum }) {
  const [preview, setPreview] = useState(null); // { rows, total, invalid }
  const [done, setDone] = useState('');

  // ── Shablon yuklab olish ─────────────────────────────────────────────────
  const downloadTemplate = () => {
    const headers = columns.map(c => c.header);
    const ws = XLSX.utils.aoa_to_sheet([headers]);
    ws['!cols'] = columns.map(() => ({ wch: 22 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, templateName);
  };

  // ── Fayl o'qish va moslashtirish ──────────────────────────────────────────
  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDone(''); setPreview(null);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        // cellDates: false — sana XOM SERIYA RAQAMI bo'lib keladi va
        // lib/excelDate.js da o'zimiz aylantiramiz. cellDates:true bilan xlsx
        // Date ni vaqt zonasi bilan buzib qaytaradi (46209 → 05.07.2026 18:59Z),
        // ya'ni butun fayldagi sanalar bir kunga surilib ketardi.
        const wb = XLSX.read(ev.target.result, { type: 'array', cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json(ws, { defval: '' });

        const mapped = raw.map(row => {
          // qatorning ustunlarini normallashtirilgan kalit bilan saqlash
          const lk = {};
          Object.keys(row).forEach(k => { lk[norm(k)] = row[k]; });
          const obj = {};
          columns.forEach(col => {
            let val = '';
            for (const alias of [col.header, ...(col.aliases || [])]) {
              const v = lk[norm(alias)];
              if (v !== undefined && v !== '') { val = v; break; }
            }
            if (col.type === 'date')      obj[col.key] = excelDateToStr(val);
            else if (col.type === 'text') obj[col.key] = String(val ?? '').trim();
            else obj[col.key] = typeof val === 'string' ? val.trim() : val;
          });
          return obj;
        });

        const valid = mapped.filter(o => columns.every(c => !c.required || String(o[c.key] ?? '').trim() !== ''));
        setPreview({ rows: valid, total: raw.length, invalid: raw.length - valid.length });
      } catch {
        alert("Fayl ochilmadi. Excel fayl (.xlsx) ekanini tekshiring.");
      }
      e.target.value = '';
    };
    reader.readAsArrayBuffer(file);
  };

  // ── Import ────────────────────────────────────────────────────────────────
  const doImport = () => {
    if (!preview?.rows.length) return;
    const res = onImport(preview.rows) || {};
    if (res.cancelled) return;
    setPreview(null);
    setDone([
      res.added === 0 ? "Yangi yozuv yo'q." : `${res.added ?? preview.rows.length} ta yozuv qo'shildi.`,
      res.repeated ? `${res.repeated} tasi avval bor edi, qayta yozilmadi.` : '',
      res.skipped ? `${res.skipped} tasi o'tkazib yuborildi (bo'sh yoki avval bor).` : '',
      res.extra || '',
    ].filter(Boolean).join(' '));
  };

  const total = sum && preview ? preview.rows.reduce((s, r) => s + (Math.abs(parseNum(r[sum])) || 0), 0) : 0;

  return (
    <section className="pg-f">
      <h2>{title}</h2>
      {hint && <p className="pg-t">{hint}</p>}
      <p className="pg-t">Fayldagi ustunlar: {columns.map(c => c.header + (c.required ? ' (shart)' : '')).join(', ')}.</p>
      <div className="pg-go">
        <label className="btn">Faylni tanlash<input type="file" accept=".xlsx,.xls" hidden onChange={handleFile} /></label>
        <button type="button" className="btn q" onClick={downloadTemplate}>Namuna faylni olish</button>
      </div>
      {done && <p className="ks-s ks-e" role="status">{done}</p>}
      {preview && (
        <>
          <p className={`ks-s ks-e ${preview.rows.length ? '' : 'q'}`}>
            {preview.rows.length ? <>Faylda <b>{preview.rows.length} ta</b> yozuv topildi{total > 0 && <>, jami <b>{fmt(total)} so'm</b></>}.</> : "Fayldan yozuv topilmadi. Birinchi qatorda ustun nomlari turganini tekshiring."}
            {preview.invalid > 0 && ` ${preview.invalid} ta qatorda ${columns.filter(c => c.required).map(c => c.header.toLowerCase()).join(' yoki ')} yozilmagan, ular qo'shilmaydi.`}
          </p>
          {preview.rows.length > 0 && (
            <table className="tb">
              <thead><tr>{columns.map(c => <th key={c.key}>{c.header}</th>)}</tr></thead>
              <tbody>{preview.rows.slice(0, 5).map((r, i) => <tr key={i}>{columns.map((c, n) => <td key={c.key} className={n === 0 ? 'h' : ''} data-l={n === 0 ? undefined : c.header}>{(c.key === sum ? fmt(Math.abs(parseNum(r[c.key]))) : String(r[c.key] ?? '')) || '—'}</td>)}</tr>)}</tbody>
            </table>
          )}
          {preview.rows.length > 5 && <p className="pg-t ks-e">Birinchi 5 tasi ko'rsatildi, yana {preview.rows.length - 5} ta bor.</p>}
          <div className="pg-go ks-e">
            {preview.rows.length > 0 && <button type="button" className="btn" onClick={doImport}>Hammasini qo'shish</button>}
            <button type="button" className="btn q" onClick={() => setPreview(null)}>Bekor qilish</button>
          </div>
        </>
      )}
    </section>
  );
}
