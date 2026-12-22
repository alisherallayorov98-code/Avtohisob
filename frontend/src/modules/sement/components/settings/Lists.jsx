// Sozlamalar → Omborlar, Sement turlari, Haydovchi tariflari: oddiy ro'yxatlar.
import { useState } from 'react';
import { useData } from '../../context/DataContext';
import { brandRows } from '../../lib/cementBrand';
import { parseNum } from '../../lib/parseNum';
import { sameName } from '../../lib/customerRef';
import Modal from '../Modal';
import MoneyInput from '../MoneyInput';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const tn = (n) => Number(n || 0).toLocaleString('ru-RU', { maximumFractionDigits: 2 });

/** Nom yozib qo'shish. Shu nom bor bo'lsa — aytadi. */
function AddName({ placeholder, button, names, onAdd }) {
  const [v, setV] = useState('');
  const add = (e) => {
    e.preventDefault();
    const n = v.trim();
    if (!n) return;
    if (names.some(x => sameName(x, n))) { alert(`"${n}" allaqachon bor.`); return; }
    onAdd(n); setV('');
  };
  return <form className="pg-bar" onSubmit={add}><input value={v} onChange={e => setV(e.target.value)} placeholder={placeholder} aria-label={placeholder} /><button className="btn" disabled={!v.trim()}>{button}</button></form>;
}

function Rename({ title, name, names, onSave, onClose }) {
  const [v, setV] = useState(name);
  const save = (e) => {
    e.preventDefault();
    const n = v.trim();
    if (!n) { alert('Nomini yozing.'); return; }
    if (!sameName(n, name) && names.some(x => sameName(x, n))) { alert(`"${n}" allaqachon bor.`); return; }
    onSave(n); onClose();
  };
  return (
    <Modal title={title} onClose={onClose}><form onSubmit={save}>
      <div className="ld-p"><label className="c">Nomi<input value={v} onChange={e => setV(e.target.value)} autoFocus /></label></div>
      <div className="pg-go"><button className="btn">Saqlash</button><button type="button" className="btn q" onClick={onClose}>Bekor qilish</button></div>
    </form></Modal>
  );
}

export function Warehouses({ say }) {
  const { warehouses, addWarehouse, updateWarehouse, deleteWarehouse, cementByWarehouse, workers } = useData();
  const [edit, setEdit] = useState(null);
  const names = warehouses.map(w => w.name);
  const tons = (id) => (cementByWarehouse.find(w => w.id === id) || {}).balance || 0;
  return (
    <>
      <p className="rb-say"><b>{warehouses.length} ta ombor</b> bor. Har birining sementi alohida sanaladi.</p>
      <AddName placeholder="Yangi ombor nomi" button="Qo'shish" names={names} onAdd={n => { addWarehouse(n); say(`${n} qo'shildi`); }} />
      <table className="tb nar">
        <thead><tr><th>Ombor</th><th className="n">Sement</th><th>Xodimlari</th><th /></tr></thead>
        <tbody>{warehouses.map(w => (
          <tr key={w.id}>
            <td className="h">{w.name}</td>
            <td className="n" data-l="Sement">{tn(tons(w.id))} tn</td>
            <td data-l="Xodimlari">{workers.filter(x => x.warehouseId === w.id).map(x => x.name).join(', ') || '—'}</td>
            <td className="a"><div className="rb-b">
              <button onClick={() => setEdit(w)}>Nomini o'zgartirish</button>
              {warehouses.length > 1 && <button className="q" onClick={() => { if (window.confirm(`"${w.name}" ombori o'chirilsinmi?`) && deleteWarehouse(w.id) !== false) say("O'chirildi"); }}>O'chirish</button>}
            </div></td>
          </tr>
        ))}</tbody>
      </table>
      {edit && <Rename title="Ombor nomi" name={edit.name} names={names} onSave={n => { updateWarehouse(edit.id, n); say('Saqlandi'); }} onClose={() => setEdit(null)} />}
    </>
  );
}

export function CementTypes({ say }) {
  const { cementTypes, addCementType, removeCementType, recvRows, brandTypeMap, setBrandType } = useData();
  const rows = brandRows(recvRows, brandTypeMap, cementTypes);
  const open = rows.filter(r => r.source !== 'map').length;
  const remove = (t) => {
    if (cementTypes.length <= 1) { alert("Kamida bitta sement turi bo'lishi kerak."); return; }
    if (window.confirm(`"${t}" turi o'chirilsinmi?`) && removeCementType(t) !== false) say("O'chirildi");
  };
  return (
    <>
      <p className="rb-say"><b>{cementTypes.length} xil sement</b> bor. Sotishda va yuk olishda shu ro'yxatdan tanlanadi.</p>
      <AddName placeholder="Yangi tur, masalan: 400 Qoplik" button="Qo'shish" names={cementTypes} onAdd={n => { addCementType(n); say(`${n} qo'shildi`); }} />
      <table className="tb nar"><tbody>{cementTypes.map(t => (
        <tr key={t}><td className="h">{t}</td><td className="a"><div className="rb-b"><button className="q" onClick={() => remove(t)}>O'chirish</button></div></td></tr>
      ))}</tbody></table>

      <h2 className="rt-h st-h">Zavod yozgan nom qaysi tur?</h2>
      <p className="pg-t">Zavod sementni o'zicha yozadi. Bir marta tanlab qo'ying, keyin yuk kelganda turi o'zi qo'yiladi.</p>
      {rows.length === 0 ? <p className="sh-ok">Hozircha bo'sh. Birinchi yuk kelganda zavod yozgan nom shu yerda chiqadi.</p> : <>
        {open > 0 && <div className="im"><b>{open} tasi</b> hali tanlanmagan. Ular ro'yxat boshida turibdi.</div>}
        <table className="tb nar">
          <thead><tr><th>Zavod yozgani</th><th className="n">Yuklar</th><th>Bizdagi turi</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.key}>
              <td className="h">{r.brand}{r.source !== 'map' && <small className="bad">{r.type ? `Tanlanmagan. Balki ${r.type}?` : 'Tanlanmagan'}</small>}</td>
              <td className="n" data-l="Yuklar">{r.count || '—'}</td>
              <td data-l="Bizdagi turi"><div className="ks-w"><select aria-label={`${r.brand} turi`} value={r.source === 'map' ? r.type : ''} onChange={e => { setBrandType(r.brand, e.target.value); say('Saqlandi'); }}>
                <option value="">Tanlang</option>{cementTypes.map(t => <option key={t}>{t}</option>)}
              </select>{r.source === 'guess' && <button className="rb-n" onClick={() => { setBrandType(r.brand, r.type); say('Saqlandi'); }}>Ha, shu</button>}</div></td>
            </tr>
          ))}</tbody>
        </table>
      </>}
    </>
  );
}

function PriceAdd({ onAdd }) {
  const [v, setV] = useState('');
  const add = (e) => { e.preventDefault(); if (onAdd(parseNum(v))) setV(''); };
  return <form className="st-p" onSubmit={add}><MoneyInput value={v} onChange={e => setV(e.target.value)} placeholder="Yangi narx" aria-label="Yangi narx" /><button className="sh-go" disabled={!v}>Qo'shish</button></form>;
}

export function Tariffs({ say }) {
  const { driverTariffs = [], drivers = [], addDriverTariff, removeDriverTariff, renameDriverTariff, addPriceToTariff, removePriceFromTariff } = useData();
  const [edit, setEdit] = useState(null);
  const names = driverTariffs.map(t => t.name);
  const addPrice = (t, n) => {
    if (!(n > 0)) { alert('Narxni yozing.'); return false; }
    if (t.prices.includes(n)) { alert('Bu narx ro\'yxatda bor.'); return false; }
    addPriceToTariff(t.id, n); say('Saqlandi'); return true;
  };
  return (
    <>
      <p className="rb-say">{driverTariffs.length ? <><b>{driverTariffs.length} ta tarif</b> bor. Tarif bu haydovchining bir qatnovga oladigan narxlari.</> : "Hali tarif yo'q. Tarif bu haydovchining bir qatnovga oladigan narxlari."}</p>
      <AddName placeholder="Yangi tarif nomi" button="Qo'shish" names={names} onAdd={n => { addDriverTariff(n); say(`${n} qo'shildi`); }} />
      {driverTariffs.map(t => {
        const who = drivers.filter(d => d.tariffId === t.id).map(d => d.name);
        return (
          <section className="rt-s" key={t.id}>
            <div className="ks-h">
              <div><b>{t.name}</b><p>{who.length ? `Haydovchilar: ${who.join(', ')}` : 'Hali hech bir haydovchiga berilmagan'}</p></div>
              <div className="rb-b"><button onClick={() => setEdit(t)}>Nomini o'zgartirish</button><button className="q" onClick={() => { if (window.confirm(`"${t.name}" tarifi o'chirilsinmi?`) && removeDriverTariff(t.id) !== false) say("O'chirildi"); }}>O'chirish</button></div>
            </div>
            <div className="st-l">
              {t.prices.map(p => <span key={p}>{fmt(p)} so'm<button aria-label={`${fmt(p)} so'mni olib tashlash`} onClick={() => { if (window.confirm(`${fmt(p)} so'm narxi olib tashlansinmi?`)) removePriceFromTariff(t.id, p); }}>✕</button></span>)}
              <PriceAdd onAdd={n => addPrice(t, n)} />
            </div>
          </section>
        );
      })}
      {edit && <Rename title="Tarif nomi" name={edit.name} names={names} onSave={n => { renameDriverTariff(edit.id, n); say('Saqlandi'); }} onClose={() => setEdit(null)} />}
    </>
  );
}
