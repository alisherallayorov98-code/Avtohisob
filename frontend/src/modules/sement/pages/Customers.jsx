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

  const inp = { padding: '4px 7px', fontSize: 13, border: '1px solid #ccc', borderRadius: 3, fontFamily: 'inherit' };

  return (
    <div style={{ fontFamily: 'inherit', fontSize: 13 }}>

      {/* ── STATISTIKA PANELI ─────────────────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <StatBox label="Jami mijozlar" value={customers.length}      unit="ta"       color="#283593" bg="#e8eaf6" />
        <StatBox label="Umumiy xarid"  value={fmt(totalXaridAll)}    unit="so'm"     color="#166534" bg="#e8f5e9" />
        <StatBox label="Jami tonna"    value={fmtT(totalTonAll)}     unit="tn"       color="#0a4a8c" bg="#e3f2fd" />
        <StatBox label="Qarzdorlar"    value={withDebt}              unit="ta mijoz" color="#dc2626" bg="#ffebee" onClick={() => setOnlyDebt(v => !v)} active={onlyDebt} />
        <StatBox label="Umumiy qarz"   value={fmt(totalDebtAll)}     unit="so'm"     color="#dc2626" bg="#ffebee" bold />
        {totalAvansAll > 0 && <StatBox label="Qoldiq avans" value={fmt(totalAvansAll)} unit="so'm" color="#6a1b9a" bg="#f3e5f5" />}
      </div>

      {/* ── QIDIRUV + SARALASH + AMALLAR ─────────────────────────────────── */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          placeholder="🔍 Ism, telefon, manzil..."
          value={search} onChange={e => setSearch(e.target.value)}
          style={{ ...inp, width: 230, border: '1px solid #9fa8da' }}
        />
        <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ ...inp, border: '1px solid #ccc' }}>
          <option value="date">↓ Yangi qo'shilgan</option>
          <option value="name">А-Z Ism bo'yicha</option>
          <option value="debt">↓ Qarz bo'yicha</option>
          <option value="xarid">↓ Xarid bo'yicha</option>
          <option value="avans">↓ Avans bo'yicha</option>
          <option value="balans">↑ Balans (eng qarzdori yuqorida)</option>
          <option value="recent">↓ Oxirgi xarid</option>
        </select>
        <button onClick={() => setOnlyDebt(v => !v)} style={{
          padding: '5px 12px', cursor: 'pointer', borderRadius: 4, fontSize: 12, fontWeight: 'bold',
          background: onlyDebt ? '#dc2626' : '#fff', color: onlyDebt ? '#fff' : '#dc2626', border: '1px solid #dc2626',
        }}>
          {onlyDebt ? '✓ Faqat qarzdorlar' : 'Faqat qarzdorlar'}
        </button>
        <button onClick={() => setShowForm(v => !v)} style={{
          padding: '5px 18px', cursor: 'pointer',
          background: showForm ? '#dc2626' : '#283593',
          color: '#fff', border: 'none', borderRadius: 4, fontWeight: 'bold', fontSize: 13,
        }}>
          {showForm ? '✕ Yopish' : '+ Yangi mijoz'}
        </button>
        <button onClick={exportExcel} style={{
          padding: '5px 14px', cursor: 'pointer', background: '#166534', color: '#fff',
          border: 'none', borderRadius: 4, fontWeight: 'bold', fontSize: 12,
        }}>
          ⬇️ Excel
        </button>
        <span style={{ color: '#888', fontSize: 12 }}>{filtered.length} ta ko'rinmoqda</span>
      </div>

      {/* ── YANGI MIJOZ FORMASI ───────────────────────────────────────────── */}
      {showForm && (
        <form onSubmit={handleAdd} style={{
          marginBottom: 16, padding: '14px 16px',
          background: '#e8eaf6', border: '1px solid #9fa8da', borderRadius: 6,
          display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10,
        }}>
          {[
            { key: 'name',    label: 'Ism *',   ph: 'Ism yoki korxona', req: true  },
            { key: 'phone',   label: 'Telefon', ph: '+998 90 000 00 00', req: false, mode: 'tel' },
            { key: 'address', label: 'Manzil',  ph: "Shahar, ko'cha",   req: false },
            { key: 'note',    label: 'Izoh',    ph: "Qo'shimcha",       req: false },
          ].map(({ key, label, ph, req, mode }) => (
            <div key={key}>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 'bold', color: '#555', marginBottom: 3 }}>{label}</label>
              <input placeholder={ph} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })}
                required={req} inputMode={mode} autoFocus={key === 'name'}
                style={{ ...inp, width: '100%', boxSizing: 'border-box' }} />
            </div>
          ))}
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8 }}>
            <button type="submit" style={{ padding: '6px 20px', cursor: 'pointer', background: '#283593', color: '#fff', border: 'none', borderRadius: 4, fontWeight: 'bold', fontSize: 13 }}>
              ✓ Qo'shish
            </button>
            <button type="button" onClick={() => { setForm({ name:'', phone:'', address:'', note:'' }); setShowForm(false); }}
              style={{ padding: '6px 14px', cursor: 'pointer', background: '#fff', border: '1px solid #ccc', borderRadius: 4 }}>
              Bekor
            </button>
          </div>
        </form>
      )}

      {/* ── MIJOZLAR JADVAL ───────────────────────────────────────────────── */}
      {filtered.length === 0 ? (
        <p style={{ color: '#888', fontStyle: 'italic', marginTop: 20 }}>Mijoz topilmadi.</p>
      ) : (
        <>
        <table className="data-table" style={{ width: '100%' }}>
          <thead>
            <tr>
              <th style={{ width: 35 }}>#</th>
              <th style={{ minWidth: 160 }}>Ism</th>
              <th style={{ width: 135 }}>Telefon</th>
              <th style={{ width: 130 }}>Manzil</th>
              <th style={{ textAlign: 'right', width: 120 }}>Jami xarid</th>
              <th style={{ textAlign: 'right', width: 70 }}>Tonna</th>
              <th style={{ textAlign: 'right', width: 120 }}>Qolgan qarz</th>
              <th style={{ textAlign: 'right', width: 110 }}>Qoldiq avans</th>
              <th style={{ textAlign: 'right', width: 120 }} title="Qoldiq avans − qolgan qarz. Manfiy = mijoz qarzdor.">Balans</th>
              <th style={{ width: 85 }}>Oxirgi xarid</th>
              {BOT_ENABLED && <th style={{ width: 40, textAlign: 'center' }}>Bot</th>}
              <th style={{ width: 90 }}>Amal</th>
            </tr>
          </thead>
          <tbody>
            {paged.map((c, i) => {
              const st = c._s;
              return (
                <tr key={c.id} style={{ background: st.qolganQarz > 0 ? '#fff9f0' : (i % 2 === 0 ? '#fff' : '#f4f5ff') }}>
                  <td style={{ textAlign: 'center', color: '#888', fontSize: 11 }}>{(page - 1) * PAGE_SIZE + i + 1}</td>

                  {editId === c.id ? (
                    <>
                      <td><input value={editData.name}    onChange={e => setEditData({...editData, name: e.target.value})}    style={{ ...inp, width: '100%', fontSize: 12 }} /></td>
                      <td><input value={editData.phone}   onChange={e => setEditData({...editData, phone: e.target.value})}   style={{ ...inp, width: '100%', fontSize: 12 }} placeholder="+998..." /></td>
                      <td><input value={editData.address} onChange={e => setEditData({...editData, address: e.target.value})} style={{ ...inp, width: '100%', fontSize: 12 }} /></td>
                      {/* Xarid | Tonna | Qarz | Avans | Balans | Oxirgi xarid | Bot = 7 ustun */}
                      <td colSpan={7}><input value={editData.note} onChange={e => setEditData({...editData, note: e.target.value})} style={{ ...inp, width: '100%', fontSize: 12 }} placeholder="Izoh" /></td>
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button onClick={() => saveEdit(c.id)} style={greenBtn}>✓</button>
                          <button onClick={() => setEditId(null)} style={redBtn}>✕</button>
                        </div>
                      </td>
                    </>
                  ) : (
                    <>
                      <td>
                        <button onClick={() => setModalName(c.name)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#283593', fontWeight: 'bold', fontSize: 13, padding: 0, textDecoration: 'underline', textAlign: 'left' }}>
                          {c.name}
                        </button>
                        {c.monitored && <span title="Nazoratda" style={{ marginLeft: 6, fontSize: 11 }}>🔔</span>}
                        {c.note && <span style={{ color: '#999', fontSize: 10, marginLeft: 6 }}>{c.note}</span>}
                      </td>
                      <td>
                        {c.phone
                          ? <a href={`tel:${c.phone}`} style={{ color: '#0b5cad', textDecoration: 'none', fontWeight: 'bold', fontSize: 12 }}>📞 {c.phone}</a>
                          : <span style={{ color: '#bbb' }}>—</span>}
                      </td>
                      <td style={{ fontSize: 11, color: '#444' }}>{c.address || <span style={{ color: '#bbb' }}>—</span>}</td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 'bold', color: '#0b5cad', fontSize: 12 }}>
                        {st.totalXarid > 0 ? fmt(st.totalXarid) : <span style={{ color: '#bbb' }}>—</span>}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', color: '#0b5cad', fontSize: 12 }}>
                        {st.totalTon > 0 ? `${fmtT(st.totalTon)}` : <span style={{ color: '#bbb' }}>—</span>}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {st.qolganQarz > 0 ? (
                          <span style={{ background: '#dc2626', color: '#fff', padding: '2px 8px', borderRadius: 10, fontSize: 12, fontWeight: 'bold', fontFamily: 'monospace' }}>
                            {fmt(st.qolganQarz)}
                          </span>
                        ) : st.totalQarz > 0 ? (
                          <span style={{ color: '#15803d', fontSize: 12 }}>✓ To'landi</span>
                        ) : (
                          <span style={{ color: '#bbb', fontSize: 11 }}>—</span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 12, color: '#6a1b9a', fontWeight: st.qolganAvans > 0 ? 'bold' : 'normal' }}>
                        {st.qolganAvans > 0 ? fmt(st.qolganAvans) : <span style={{ color: '#bbb' }}>—</span>}
                      </td>
                      {/* Sof balans: manfiy = qarzdor (qizil), musbat = oldindan to'lagan (yashil) */}
                      <td style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: 12, fontWeight: 'bold',
                                   color: st.balans < 0 ? '#dc2626' : st.balans > 0 ? '#15803d' : '#bbb' }}>
                        {st.balans === 0 ? '—' : `${st.balans > 0 ? '+' : '−'}${fmt(Math.abs(st.balans))}`}
                      </td>
                      <td style={{ fontSize: 11, color: '#777' }}>{dateOf(st.lastSaleAt)}</td>
                      {BOT_ENABLED && <td style={{ textAlign: 'center' }}>
                        {c.telegramChatId
                          ? <span title="Telegram ulangan" style={{ color: '#15803d', fontSize: 15 }}>✅</span>
                          : <button onClick={() => copyLink(c)} title="Bot ssilkasini nusxalash"
                              style={{ padding: '2px 6px', fontSize: 11, cursor: 'pointer', border: '1px solid #0b5cad', borderRadius: 3, background: copiedId === c.id ? '#e8f5e9' : '#e3f2fd', color: copiedId === c.id ? '#15803d' : '#0b5cad', fontWeight: 'bold' }}>
                              {copiedId === c.id ? '✓' : '🔗'}
                            </button>
                        }
                      </td>}
                      <td>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <button onClick={() => setModalName(c.name)} style={infoBtn}>👁</button>
                          <button onClick={() => setMonitor(c.id, !c.monitored)}
                            title={c.monitored ? 'Nazoratdan olib tashlash' : "Nazoratga qo'shish"}
                            style={c.monitored ? monBtnOn : monBtnOff}>🔔</button>
                          <button onClick={() => startEdit(c)} style={editBtn}>✎</button>
                          {/* Uch nuqta → menyu → "O'chirish" → tasdiq.
                              Bitta ✕ tugmasi juda oson edi: tasodifiy
                              bosilsa mijoz o'chib ketardi. */}
                          <div style={{ position: 'relative' }}>
                            <button
                              onClick={() => setMenuId(menuId === c.id ? null : c.id)}
                              title="Yana"
                              style={{ ...moreBtn, background: menuId === c.id ? '#e2e8f0' : '#f5f5f5' }}
                            >⋮</button>
                            {menuId === c.id && (
                              <>
                                {/* Tashqariga bosilsa menyu yopiladi */}
                                <div onClick={() => setMenuId(null)}
                                  style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                                <div style={{
                                  position: 'absolute', right: 0, top: '100%', marginTop: 3, zIndex: 41,
                                  background: '#fff', border: '1px solid #ccc', borderRadius: 4,
                                  boxShadow: '0 3px 10px rgba(0,0,0,0.18)', minWidth: 130, overflow: 'hidden',
                                }}>
                                  <button
                                    onClick={() => handleDelete(c.id, c.name)}
                                    style={{
                                      display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer',
                                      padding: '8px 12px', fontSize: 12.5, border: 'none',
                                      background: '#fff', color: '#dc2626', fontFamily: 'inherit',
                                    }}
                                    onMouseEnter={e => { e.currentTarget.style.background = '#ffebee'; }}
                                    onMouseLeave={e => { e.currentTarget.style.background = '#fff'; }}
                                  >
                                    🗑 O'chirish
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        <Paginator total={filtered.length} page={page} setPage={setPage} pageSize={PAGE_SIZE} />
        </>
      )}

      {/* ── MIJOZ KARTOCHKASI (yagona) ───────────────────────────────────── */}
      {modalName && <CustomerCard name={modalName} onClose={() => setModalName(null)} />}
    </div>
  );
}

// ─── Yordamchi komponentlar ──────────────────────────────────────────────────
function StatBox({ label, value, unit, color, bg, bold, onClick, active }) {
  return (
    <div onClick={onClick} style={{
      padding: '8px 16px', background: bg, borderLeft: `4px solid ${color}`, borderRadius: 4, minWidth: 140,
      cursor: onClick ? 'pointer' : 'default', boxShadow: active ? `0 0 0 2px ${color}` : 'none',
    }}>
      <div style={{ fontSize: 11, color: '#666', marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: bold ? 18 : 16, fontWeight: 'bold', color, fontFamily: 'monospace' }}>
        {value} <span style={{ fontSize: 12 }}>{unit}</span>
      </div>
    </div>
  );
}

// ─── Stil konstantlari ──────────────────────────────────────────────────────
const infoBtn  = { padding: '2px 7px', cursor: 'pointer', background: '#e8eaf6', border: '1px solid #3949ab', borderRadius: 3, color: '#283593', fontSize: 12 };
const editBtn  = { padding: '2px 7px', cursor: 'pointer', background: '#e3f2fd', border: '1px solid #1976d2', borderRadius: 3, color: '#0b5cad', fontSize: 12 };
const greenBtn = { padding: '2px 7px', cursor: 'pointer', background: '#e8f5e9', border: '1px solid #4caf50', borderRadius: 3, color: '#15803d', fontSize: 12, fontWeight: 'bold' };
const redBtn   = { padding: '2px 7px', cursor: 'pointer', background: '#ffebee', border: '1px solid #e53935', borderRadius: 3, color: '#dc2626', fontSize: 12 };
// "⋮" — neytral ko'rinish: bu tugma o'zi hech narsa o'chirmaydi, faqat
// menyu ochadi. Qizil rang bermaymiz, aks holda yana "xavfli" tuyulardi.
const moreBtn  = { padding: '2px 7px', cursor: 'pointer', background: '#f5f5f5', border: '1px solid #bbb', borderRadius: 3, color: '#555', fontSize: 14, lineHeight: 1, fontWeight: 'bold' };
const monBtnOn  = { padding: '2px 7px', cursor: 'pointer', background: '#fff3e0', border: '1px solid #ef6c00', borderRadius: 3, fontSize: 12 };
const monBtnOff = { padding: '2px 7px', cursor: 'pointer', background: '#f1f5f9', border: '1px solid #ccc', borderRadius: 3, fontSize: 12, filter: 'grayscale(1)', opacity: 0.6 };
