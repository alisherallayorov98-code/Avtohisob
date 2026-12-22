// Mijozlar xaritada: kim qayerda, kim qarzdor, kim yuk olmay qo'ydi. Joyi shu yerning o'zida belgilanadi.
// Hisob — lib/mapView.js. Kutubxona (leaflet) faqat shu sahifa ochilganda yuklanadi.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useData } from '../context/DataContext';
import { canOpen } from '../menu';
import { useLocation } from '../router';
import { findCust } from '../lib/customerRef';
import { COLORS, mapCustomers, radiusOf, toneOf } from '../lib/mapView';
import CustomerCard from '../components/CustomerCard';
import CustomerSelect from '../components/CustomerSelect';
import Paginator from '../components/Paginator';

const fmt = (n) => Math.round(Number(n || 0)).toLocaleString('ru-RU');
const tn = (n) => Number(n || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const route = (l) => `https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lon}`;
const PAGE = 100;
const PERIODS = [['today', 'Bugun'], ['week', 'Shu hafta'], ['month', 'Shu oy'], ['all', 'Hammasi']];
const LEGEND = {
  status: [['ok', 'Vaqtida olyapti'], ['soon', 'Vaqti kelyapti'], ['bad', 'Yuk olmayapti'], ['plain', 'Kuzatilmaydi']],
  debt: [['bad', 'Qarzi bor'], ['ok', "Qarzi yo'q"]],
  period: [['ok', 'Oldi'], ['off', 'Olmadi']],
};
const statusText = (m) => (!m.act ? '' : m.act.daysSince === null ? 'Hali yuk olmagan' : m.act.daysSince === 0 ? 'Bugun oldi' : `${m.act.daysSince} kundan beri olmagan`);

// Oynacha matni textContent bilan yoziladi: mijoz nomi ichidagi belgi kod bo'lib ishlab ketmasin
function popup(m, { money, onCard }) {
  const box = document.createElement('div');
  const add = (tag, text) => { const e = document.createElement(tag); e.textContent = text; box.append(e); return e; };
  add('b', m.c.name);
  if (statusText(m)) add('p', statusText(m));
  add('p', `Jami olgani: ${tn(m.tons)} tonna`);
  if (money && m.debt > 0) add('p', `Qarzi: ${fmt(m.debt)} so'm`).className = 'bad';
  if (m.c.phone) add('a', m.c.phone).href = `tel:${m.c.phone}`;
  const go = add('a', "Yo'lni ko'rsatish"); go.href = route(m.loc); go.target = '_blank'; go.rel = 'noreferrer';
  if (onCard) { const b = add('button', 'Mijoz kartochkasi'); b.type = 'button'; b.onclick = onCard; }
  return box;
}

export default function MapPage() {
  const data = useData();
  const { customers, appSettings, tgLocationFor, updateCustomer, currentUser } = data;
  const role = currentUser?.role || '';
  const money = canOpen('/debts', role), cards = canOpen('/customers', role);
  const [mode, setMode] = useState('status');
  const [period, setPeriod] = useState('month');
  const [only, setOnly] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [card, setCard] = useState(null);
  const [form, setForm] = useState(null); // { name, at } — joy belgilash
  const [L, setL] = useState(null);
  const [failed, setFailed] = useState(false);
  const [msg, setMsg] = useState('');
  const box = useRef(null), map = useRef(null), dots = useRef(null), pin = useRef(null), top = useRef(null);

  const every = useMemo(() => mapCustomers(data, { period, globalDays: Number(appSettings?.monitorDays) || 14, byPhone: tgLocationFor }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customers, data.salesRows, data.soldRows, data.skladRows, data.debtRows, data.tgContacts, appSettings?.monitorDays, period]);
  const text = q.trim().toLowerCase();
  const list = useMemo(() => every.filter(m => (!only || m.c.monitored) && (!text || `${m.c.name} ${m.c.phone || ''}`.toLowerCase().includes(text)))
    .sort((a, b) => (mode === 'debt' ? b.debt - a.debt : mode === 'period' ? b.periodTons - a.periodTons : b.tons - a.tons)), [every, only, text, mode]);
  const places = list.map(m => `${m.c.id}:${m.loc.lat}:${m.loc.lon}`).sort().join('|');
  const chosen = form ? findCust(customers, form.name) : null;
  const placing = !!chosen;
  const at = Math.min(page, Math.max(1, Math.ceil(list.length / PAGE)));

  useEffect(() => { if (!msg) return undefined; const t = setTimeout(() => setMsg(''), 2500); return () => clearTimeout(t); }, [msg]);

  useEffect(() => {
    let live = true;
    Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')]).then(([m]) => {
      if (!live || !box.current) return;
      const lib = m.default || m;
      const it = lib.map(box.current, { maxZoom: 21 }).setView([41.311, 69.24], 11);
      it.attributionControl.setPrefix(false);
      const street = lib.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxNativeZoom: 19, maxZoom: 21, attribution: '© OpenStreetMap' });
      const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services';
      const sat = lib.layerGroup([
        lib.tileLayer(`${esri}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { maxNativeZoom: 18, maxZoom: 21, attribution: 'Tiles © Esri' }),
        lib.tileLayer(`${esri}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { maxNativeZoom: 18, maxZoom: 21 }),
      ]);
      street.addTo(it);
      lib.control.layers({ "Ko'cha": street, "Osmondan ko'rinish": sat }, null, { collapsed: false }).addTo(it);
      map.current = it; dots.current = lib.layerGroup().addTo(it);
      setL(() => lib);
    }).catch(() => live && setFailed(true));
    return () => { live = false; map.current?.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    if (!L || !map.current) return;
    dots.current.clearLayers();
    list.forEach(m => {
      const dot = L.circleMarker([m.loc.lat, m.loc.lon], { radius: radiusOf(m.tons), color: '#fff', weight: 2, fillColor: COLORS[toneOf(m, mode)], fillOpacity: 0.92, interactive: !placing });
      dot.bindPopup(popup(m, { money, onCard: cards ? () => setCard(m.c.name) : null })).addTo(dots.current);
    });
  }, [L, list, mode, placing, money, cards]);

  // Faqat joylar o'zgarganda moslanadi: rang almashtirilsa, xarita surilib ketmasin
  useEffect(() => {
    if (!L || !places || placing) return;
    map.current.fitBounds(places.split('|').map(p => p.split(':').slice(-2).map(Number)), { padding: [40, 40], maxZoom: 15 });
  }, [L, places]); // eslint-disable-line react-hooks/exhaustive-deps

  // Joy belgilash: xaritani bosish
  useEffect(() => {
    if (!L || !placing) return undefined;
    const it = map.current, tap = (e) => { const p = e.latlng.wrap(); setForm(f => f && { ...f, at: { lat: p.lat, lon: p.lng } }); };
    it.on('click', tap);
    return () => it.off('click', tap);
  }, [L, placing]);
  useEffect(() => {
    pin.current?.remove(); pin.current = null;
    if (!L || !form?.at) return;
    pin.current = L.circleMarker([form.at.lat, form.at.lon], { radius: 13, color: '#141619', weight: 5, fillColor: '#fff', fillOpacity: 1 }).addTo(map.current);
  }, [L, form?.at]);

  const openForm = (name = '') => { setForm({ name, at: null }); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  // ?mijoz=<id>: kartochkadagi "Joyini belgilash" shu mijoz tanlangan holda ochadi (key — xaritaning o'zida qayta bosilsa ham)
  const loc = useLocation();
  useEffect(() => {
    const id = new URLSearchParams(loc.search).get('mijoz'), c = id && customers.find(x => String(x.id) === id);
    if (c) openForm(c.name);
  }, [loc.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const here = () => {
    if (!navigator.geolocation) { alert('Bu telefon yoki kompyuter turgan joyini ayta olmaydi. Xaritadan bosing.'); return; }
    navigator.geolocation.getCurrentPosition(
      p => { const spot = { lat: p.coords.latitude, lon: p.coords.longitude }; setForm(f => f && { ...f, at: spot }); map.current?.setView([spot.lat, spot.lon], 17); },
      () => alert("Turgan joyingiz aniqlanmadi. Brauzerga ruxsat bering yoki joyni xaritadan bosing."),
      { enableHighAccuracy: true, timeout: 10000 });
  };
  const save = () => {
    if (updateCustomer(chosen.id, { lat: form.at.lat, lon: form.at.lon }) === false) return;
    setForm(null); setMsg(`${chosen.name} xaritaga qo'yildi`);
  };

  const missing = customers.length - every.length;
  const bought = every.filter(m => m.periodTons > 0);
  const total = bought.reduce((s, m) => s + m.periodTons, 0);

  return (
    <div className="pg" ref={top}>
      <p className="rb-say">{!customers.length ? "Hali mijoz yo'q." : <>Xaritada <b>{every.length} ta mijoz</b> bor.{missing > 0 && <> Yana <b className={every.length ? '' : 'bad'}>{missing} tasining</b> joyi belgilanmagan.</>}</>}</p>

      {!form ? <div className="pg-bar"><button className="btn" onClick={() => openForm()} disabled={!customers.length}>Mijoz joyini belgilash</button></div> : (
        <div className="pg-f">
          <h2>Mijoz joyini belgilash</h2>
          <div className="ld-p"><label className="c">Mijoz<CustomerSelect value={form.name} onChange={v => setForm({ name: v, at: null })} placeholder="Ismini yozing" width="100%" /></label></div>
          <p className="ks-s">{!chosen ? "Avval mijozni ro'yxatdan tanlang." : !form.at ? <>Endi pastdagi xaritada <b>{chosen.name}</b> turgan joyni bosing.</> : <>Joy belgilandi. To'g'ri bo'lsa, saqlang. Xato bo'lsa, boshqa joyni bosing.</>}</p>
          <div className="pg-go ks-e">
            <button className="btn" onClick={save} disabled={!chosen || !form.at}>Saqlash</button>
            {chosen && <button className="btn q" onClick={here}>Men hozir shu yerdaman</button>}
            <button className="btn q" onClick={() => setForm(null)}>Bekor qilish</button>
          </div>
        </div>
      )}

      {!placing && every.length > 0 && <>
        <div className="chips">{[['status', 'Yuk olyaptimi'], ...(money ? [['debt', 'Qarzi bormi']] : []), ['period', 'Qaysi kunlarda oldi']].map(([k, l]) => <button key={k} className={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{l}</button>)}</div>
        {mode === 'period' && <>
          <div className="drf">{PERIODS.map(([k, l]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}</div>
          <p className="pg-t">{bought.length ? `${bought.length} ta mijoz ${tn(total)} tonna oldi${money ? `, ${fmt(bought.reduce((s, m) => s + m.periodSum, 0))} so'mlik` : ''}.` : 'Bu kunlarda hech kim olmagan.'}</p>
        </>}
        <div className="mp-l">{LEGEND[mode].map(([k, l]) => <span key={k}><i style={{ background: COLORS[k] }} />{l}</span>)}<span>Katta nuqta: ko'p olgan mijoz</span></div>
      </>}

      {failed && <p className="ks-s q">Xarita ochilmadi, internetni tekshiring. Pastdagi ro'yxat ishlayveradi.</p>}
      {/* Ichki div'ga leaflet o'z klasslarini qo'shadi, shuning uchun className faqat tashqarisida o'zgaradi */}
      <div className={`mp ${placing ? 'on' : ''}`} hidden={failed}><div ref={box} /></div>

      {every.length > 0 && <>
        <div className="pg-bar"><input type="search" placeholder="Mijoz yoki telefon" value={q} onChange={e => { setQ(e.target.value); setPage(1); }} />
          <select aria-label="Qaysi mijozlar" value={only ? '1' : ''} onChange={e => { setOnly(!!e.target.value); setPage(1); }}><option value="">Hamma mijoz</option><option value="1">Faqat kuzatilayotganlar</option></select></div>
        {list.length === 0 ? <p className="sh-ok">Bunday mijoz xaritada yo'q.</p> : <>
          <table className="tb">
            <thead><tr><th>Mijoz</th><th>Telefon</th><th className="n">Jami olgani</th>{mode === 'period' && <th className="n">Shu kunlarda</th>}{money && <th className="n">Qarzi</th>}<th /></tr></thead>
            <tbody>{list.slice((at - 1) * PAGE, at * PAGE).map(m => (
              <tr key={m.c.id}>
                <td className="h">{cards ? <button className="rb-n" onClick={() => setCard(m.c.name)}>{m.c.name}</button> : m.c.name}{m.act && <small className={toneOf(m, 'status') === 'bad' ? 'bad' : ''}>{statusText(m)}</small>}</td>
                <td className={m.c.phone ? '' : 'e'} data-l="Telefon">{m.c.phone ? <a href={`tel:${m.c.phone}`}>{m.c.phone}</a> : '—'}</td>
                <td className="n" data-l="Jami olgani">{tn(m.tons)} tn</td>
                {mode === 'period' && <td className="n" data-l="Shu kunlarda">{m.periodTons ? `${tn(m.periodTons)} tn` : '—'}</td>}
                {money && <td className={`n big ${m.debt > 0 ? '' : 'e'}`} data-l="Qarzi">{m.debt > 0 ? fmt(m.debt) : '—'}</td>}
                <td className="a"><div className="rb-b"><a className="mp-a" href={route(m.loc)} target="_blank" rel="noreferrer">Yo'l</a><button className="q" onClick={() => openForm(m.c.name)}>Joyini o'zgartirish</button></div></td>
              </tr>
            ))}</tbody>
          </table>
          <Paginator total={list.length} page={at} setPage={setPage} pageSize={PAGE} />
        </>}
      </>}
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {msg && <div className="ks-t" role="status">{msg}</div>}
    </div>
  );
}
