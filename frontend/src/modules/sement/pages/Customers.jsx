import { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { useData } from '../context/DataContext';
import { customerSummaryAll } from '../lib/customerSummary';
import { sameCust } from '../lib/customerRef';
import CustomerCard from '../components/CustomerCard';
import Paginator from '../components/Paginator';
import { api } from '../api';
import { BOT_ENABLED } from '../lib/features';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };
const dateOf = (ts) => (ts && ts > 1e10 ? new Date(ts).toLocaleDateString('ru-RU') : '—');

export default function Customers() {
  const data = useData();
  const { customers, addCustomer, updateCustomer, deleteCustomer, setMonitor } = data;

  const [form, setForm]         = useState({ name: '', phone: '+998 ', address: '', note: '' });
  const [editId, setEditId]     = useState(null);
  const [editData, setEditData] = useState({});
  const [search, setSearch]     = useState('');
  const [showForm, setShowForm] = useState(false);
  const [modalName, setModalName] = useState(null); // ochilgan mijoz kartochkasi (nom)
  const [sortBy, setSortBy]     = useState('date'); // date | name | debt | xarid | avans | balans | recent
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 100;
  const [botUsername, setBotUsername] = useState('');
  const [copiedId,    setCopiedId]    = useState(null);
  const [menuId,      setMenuId]      = useState(null); // "⋮" menyusi ochiq mijoz

  useEffect(() => { api.getBotInfo().then(r => setBotUsername(r.botUsername)).catch(() => {}); }, []);

  const custLink = (c) => botUsername && c.linkCode ? `https://t.me/${botUsername}?start=${c.linkCode}` : null;
  const copyLink = (c) => {
    const url = custLink(c);
    if (!url) return;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedId(c.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // ── Yagona hisoblagich (yangi "Sotish" + eski "Sotilgan tonna" birga) ─────
  // BARCHA mijozlar uchun bir o'tishda hisoblanadi. Ilgari har mijoz uchun
  // alohida chaqirilardi va u har safar butun ro'yxatlarni boshidan aylanardi:
  // 420 mijozda bu ~750 ms bo'lib, qidiruvda har harf yozilganda sahifa
  // qotib qolardi. useMemo — faqat ma'lumot o'zgarganda qayta hisoblanadi.
  // Bog'liqlik ro'yxatida `data` ning O'ZI emas, uning ro'yxatlari sanalgan:
  // context qiymati har render'da yangi obyekt bo'ladi, ya'ni [data] qo'yilsa
  // memo hech qachon ishlamay, tezlik yutug'i yo'qolardi.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const statMap = useMemo(() => customerSummaryAll(data), [
    customers, data.salesRows, data.soldRows, data.debtRows, data.advanceRows,
    data.tgOrders, data.skladRows, data.cashRows, data.bankRows, data.clickRows,
    data.bankIncomeRows, data.bankExpenseRows,
  ]);
  const EMPTY_STAT = { totalTon: 0, totalXarid: 0, totalQarz: 0, totalTolandi: 0, qolganQarz: 0,
                       totalAvans: 0, qolganAvans: 0, balans: 0, lastSaleAt: 0, salesCount: 0,
                       sales: [], debts: [], advs: [], orders: [], unlinked: [], unlinkedIn: 0, unlinkedOut: 0 };
  const stat = (c) => statMap.get(c.id) || EMPTY_STAT;

  // ── Qo'shish ─────────────────────────────────────────────────────────────
  const handleAdd = (e) => {
    e.preventDefault();
    if (!form.name) return;
    // Bir xil nomli ikkinchi mijozga YO'L QO'YILMAYDI.
    // Ilgari tasdiqlash bilan qo'shsa bo'lardi, lekin natijasi chalkash edi:
    // yangi yozuvlar har doim BIRINCHI topilgan mijozga bog'lanadi (findCust),
    // ya'ni ikkinchisi hech qachon savdo ko'rmaydi va uning kartochkasi bo'sh
    // turadi. Tahrirlashda bunday to'qnashuv allaqachon bloklangan edi —
    // qo'shishda ham shunday bo'lishi kerak.
    const clash = customers.find(c => sameCust(c.name, form.name));
    if (clash) {
      alert(
        `"${clash.name}" nomli mijoz allaqachon bor.\n\n` +
        `Ikki xil mijoz bo'lsa, nomlarini ajratib yozing —\n` +
        `masalan "${form.name.trim()} (Chirchiq)".`
      );
      return;
    }
    const phone = form.phone.trim() === '+998' ? '' : form.phone.trim();
    addCustomer({ ...form, phone });
    setForm({ name: '', phone: '+998 ', address: '', note: '' });
    setShowForm(false);
  };

  // ── Tahrirlash / o'chirish ────────────────────────────────────────────────
  const startEdit = (c) => { setEditId(c.id); setEditData({ name: c.name, phone: c.phone || '', address: c.address || '', note: c.note || '' }); };
  // updateCustomer nom to'qnashuvida false qaytaradi — bunda tahrir oynasi
  // ochiq qolishi kerak, aks holda o'zgarish saqlanmagani bilinmay qolardi.
  const saveEdit  = (id) => { if (!editData.name) return; if (updateCustomer(id, editData) !== false) setEditId(null); };
  // O'chirish ikki qadamli: ✕ tugmasi juda "oson" edi — qo'l tegib ketsa
  // mijoz o'chib ketardi. Endi "⋮" bosiladi, ochilgan menyudan "O'chirish"
  // tanlanadi va shundan keyingina tasdiq so'raladi.
  const handleDelete = (id, name) => {
    setMenuId(null);
    if (window.confirm(
      `"${name}" mijozini o'chirasizmi?\n\nBu amalni qaytarib bo'lmaydi.`
    )) deleteCustomer(id);
  };

  // ── Filter + saralash ─────────────────────────────────────────────────────
  let filtered = customers
    .filter(c =>
      !search ||
      c.name.toLowerCase().includes(search.toLowerCase()) ||
      (c.phone || '').includes(search) ||
      (c.address || '').toLowerCase().includes(search.toLowerCase())
    )
    .map(c => ({ ...c, _s: stat(c) }));

  if (onlyDebt) filtered = filtered.filter(c => c._s.qolganQarz > 0);

  if (sortBy === 'name')   filtered.sort((a, b) => a.name.localeCompare(b.name));
  if (sortBy === 'debt')   filtered.sort((a, b) => b._s.qolganQarz - a._s.qolganQarz);
  if (sortBy === 'xarid')  filtered.sort((a, b) => b._s.totalXarid - a._s.totalXarid);
  if (sortBy === 'avans')  filtered.sort((a, b) => b._s.qolganAvans - a._s.qolganAvans);
  if (sortBy === 'balans') filtered.sort((a, b) => a._s.balans - b._s.balans); // eng manfiy (qarzdor) birinchi
  if (sortBy === 'recent') filtered.sort((a, b) => b._s.lastSaleAt - a._s.lastSaleAt);
  if (sortBy === 'date')   filtered.sort((a, b) => b.id - a.id);
  useEffect(() => { setPage(1); }, [search, sortBy, onlyDebt]);
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // ── Umumiy statistika ─────────────────────────────────────────────────────
  const allStats = customers.map(c => stat(c));
  const totalDebtAll  = allStats.reduce((s, x) => s + x.qolganQarz, 0);
  const totalAvansAll = allStats.reduce((s, x) => s + x.qolganAvans, 0);
  const totalXaridAll = allStats.reduce((s, x) => s + x.totalXarid, 0);
  const totalTonAll   = allStats.reduce((s, x) => s + x.totalTon, 0);
  const withDebt      = allStats.filter(x => x.qolganQarz > 0).length;

  // ── Excel eksport (ko'rinayotgan ro'yxat) ─────────────────────────────────
  const exportExcel = () => {
    const rows = filtered.map((c, i) => ({
      '#': i + 1,
      'Ism': c.name,
      'Telefon': c.phone || '',
      'Manzil': c.address || '',
      'Jami xarid (som)': c._s.totalXarid,
      'Tonna': c._s.totalTon,
      'Qolgan qarz (som)': c._s.qolganQarz,
      'Qoldiq avans (som)': c._s.qolganAvans,
      'Balans (som)': c._s.balans,
      'Oxirgi xarid': dateOf(c._s.lastSaleAt),
      'Izoh': c.note || '',
    }));
    if (!rows.length) { alert("Eksport uchun ma'lumot yo'q."); return; }
    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [{ wch: 4 }, { wch: 22 }, { wch: 16 }, { wch: 18 }, { wch: 16 }, { wch: 8 }, { wch: 16 }, { wch: 16 }, { wch: 12 }, { wch: 20 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Mijozlar');
    XLSX.writeFile(wb, `mijozlar-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };


  const FIELDS = [['name', 'Ismi yoki korxonasi', true], ['phone', 'Telefoni', false, 'tel'], ['address', 'Manzili'], ['note', 'Izoh']];

  return (
    <div className="pg">
      <div className="sh-has">
        <button onClick={() => setOnlyDebt(false)}><span>Hamma mijozlar</span><b>{customers.length}<small>ta</small></b><em>Jami {fmtT(totalTonAll)} tonna olgan</em></button>
        <button onClick={() => setOnlyDebt(true)}><span>Qarzdorlar</span><b>{withDebt}<small>ta</small></b><em>Bosing, ro'yxati chiqadi</em></button>
        <button onClick={() => { setOnlyDebt(true); setSortBy('debt'); }}><span>Bizga qarzi</span><b>{fmt(totalDebtAll)}<small>so'm</small></b><em>Eng kattasi tepada</em></button>
        {totalAvansAll > 0 && <button onClick={() => { setOnlyDebt(false); setSortBy('avans'); }}><span>Oldindan bergan puli</span><b>{fmt(totalAvansAll)}<small>so'm</small></b><em>Hali yuk olmagan</em></button>}
      </div>

      <div className="pg-bar">
        <input type="search" placeholder="Ism, telefon yoki manzil" value={search} onChange={e => setSearch(e.target.value)} />
        <select value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label="Tartib">
          <option value="date">Yangi qo'shilgani tepada</option>
          <option value="name">Ismi bo'yicha</option>
          <option value="debt">Ko'p qarzi tepada</option>
          <option value="xarid">Ko'p olgani tepada</option>
          <option value="avans">Ko'p puli bori tepada</option>
          <option value="balans">Hisobi eng yomoni tepada</option>
          <option value="recent">Yaqinda olgani tepada</option>
        </select>
        <button className="btn q" onClick={exportExcel}>Excelga olish</button>
        <button className="btn" onClick={() => setShowForm(v => !v)}>{showForm ? 'Yopish' : 'Yangi mijoz'}</button>
      </div>

      {showForm && (
        <form className="pg-f" onSubmit={handleAdd}>
          <h2>Yangi mijoz</h2>
          <div className="ld-p">
            {FIELDS.map(([k, l, req, mode]) => <label key={k}>{l}<input value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} required={req} inputMode={mode} autoFocus={k === 'name'} /></label>)}
          </div>
          <div className="pg-go"><button className="btn" type="submit">Saqlash</button>
            <button className="btn q" type="button" onClick={() => { setForm({ name: '', phone: '+998 ', address: '', note: '' }); setShowForm(false); }}>Bekor qilish</button></div>
        </form>
      )}

      {(onlyDebt || search) && <p className="pg-t">{onlyDebt ? 'Faqat qarzdorlar, ' : ''}{filtered.length} ta. <button className="rb-n" onClick={() => { setOnlyDebt(false); setSearch(''); }}>Hammasini ko'rsatish</button></p>}

      {filtered.length === 0 ? <p className="sh-ok">{customers.length ? 'Bunday mijoz topilmadi.' : "Hali mijoz yo'q. \"Yangi mijoz\"ni bosing."}</p> : (
        <>
          <table className="tb">
            <thead><tr><th>Mijoz</th><th>Telefon</th><th className="n">Jami olgan</th><th className="n">Qarzi</th><th className="n">Bizda puli</th><th>Oxirgi marta</th>{BOT_ENABLED && <th>Bot</th>}<th /></tr></thead>
            <tbody>
              {paged.map(c => {
                const st = c._s;
                if (editId === c.id) return (
                  <tr key={c.id} className="ed"><td colSpan={BOT_ENABLED ? 8 : 7}>
                    <div className="ld-p">{FIELDS.map(([k, l, , mode]) => <label key={k}>{l}<input value={editData[k]} inputMode={mode} onChange={e => setEditData({ ...editData, [k]: e.target.value })} /></label>)}</div>
                    <div className="pg-go"><button className="btn" onClick={() => saveEdit(c.id)}>Saqlash</button><button className="btn q" onClick={() => setEditId(null)}>Bekor qilish</button></div>
                  </td></tr>
                );
                return (
                  <tr key={c.id}>
                    <td className="h"><button className="rb-n" onClick={() => setModalName(c.name)}>{c.name}</button>
                      {(c.address || c.note || c.monitored) && <small>{[c.monitored && 'Nazoratda', c.address, c.note].filter(Boolean).join(', ')}</small>}</td>
                    <td data-l="Telefon">{c.phone ? <a href={`tel:${c.phone}`}>{c.phone}</a> : '—'}</td>
                    <td className={`n ${st.totalXarid > 0 ? '' : 'e'}`} data-l="Jami olgan">{st.totalXarid > 0 ? fmt(st.totalXarid) : '—'}{st.totalTon > 0 && <small>{fmtT(st.totalTon)} tonna</small>}</td>
                    <td className={`n big ${st.totalQarz > 0 ? '' : 'e'}`} data-l="Qarzi">{st.qolganQarz > 0 ? fmt(st.qolganQarz) : st.totalQarz > 0 ? <span className="ok">To'lagan</span> : '—'}</td>
                    <td className={`n ${st.qolganAvans > 0 ? '' : 'e'}`} data-l="Bizda puli">{st.qolganAvans > 0 ? fmt(st.qolganAvans) : '—'}</td>
                    <td className={st.lastSaleAt ? '' : 'e'} data-l="Oxirgi marta">{dateOf(st.lastSaleAt)}</td>
                    {BOT_ENABLED && <td data-l="Bot">{c.telegramChatId ? 'Ulangan' : <button className="rb-n" onClick={() => copyLink(c)}>{copiedId === c.id ? 'Nusxalandi' : 'Havola'}</button>}</td>}
                    <td className="a"><div className="rb-b">
                      <button onClick={() => startEdit(c)}>Tuzatish</button>
                      {/* O'chirish menyu ichida: qo'l tegib ketsa mijoz o'chib ketmasin */}
                      <div className="pg-m">
                        <button className="q" aria-label="Yana" aria-expanded={menuId === c.id} onClick={() => setMenuId(menuId === c.id ? null : c.id)}>Yana</button>
                        {menuId === c.id && <><i onClick={() => setMenuId(null)} /><div>
                          <button onClick={() => { setMonitor(c.id, !c.monitored); setMenuId(null); }}>{c.monitored ? 'Nazoratdan olish' : "Nazoratga qo'shish"}</button>
                          <button className="bad" onClick={() => handleDelete(c.id, c.name)}>O'chirish</button>
                        </div></>}
                      </div>
                    </div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Paginator total={filtered.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}
      {modalName && <CustomerCard name={modalName} onClose={() => setModalName(null)} />}
    </div>
  );
}
