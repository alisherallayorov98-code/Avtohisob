/**
 * SupplierSelect — yetkazib beruvchi (manbaa/zavod) uchun autocomplete.
 * CustomerSelect bilan bir xil mantiq, lekin yetkazib beruvchilar bazasi bo'yicha.
 *
 * Props:
 *   value      : string
 *   onChange   : (name) => void
 *   placeholder: string
 *   width      : number | string (default 160)
 *   required   : bool
 *   accentColor: string (default '#00695c')
 */

import { useState } from 'react';
import Modal from './Modal';
import { useData } from '../context/DataContext';
import { sameName } from '../lib/customerRef';

export default function SupplierSelect({
  value = '',
  onChange,
  placeholder = 'Manbaa (zavod)',
  style = {},
  width = 160,
  required = false,
  accentColor = '#00695c',
}) {
  const { suppliers, supplierList, addSupplier } = useData();

  const [open,  setOpen]  = useState(false);
  const [modal, setModal] = useState(false);
  const [newSup, setNewSup] = useState({ name: '', phone: '', note: '' });

  // Nom → telefon (saqlangan yetkazib beruvchilardan)
  const phoneOf = (name) => suppliers.find(s => sameName(s.name, name))?.phone || '';

  const query = value.trim();
  const suggestions = query.length >= 2
    ? supplierList.filter(n => n.toLowerCase().includes(query.toLowerCase())).slice(0, 12)
    : [];
  const exactMatch = supplierList.some(n => sameName(n, query));
  const isNewName  = query.length >= 2 && !exactMatch;

  const select = (name) => { onChange(name); setOpen(false); };

  const handleNewSup = (e) => {
    e.preventDefault();
    e.stopPropagation(); // oyna tashqi forma ichida: usiz tashqi forma ham yuborilib ketadi
    if (!newSup.name) return;
    const phone = newSup.phone.trim() === '+998' ? '' : newSup.phone.trim();
    addSupplier({ ...newSup, phone });
    onChange(newSup.name);
    setNewSup({ name: '', phone: '+998 ', note: '' });
    setModal(false);
  };

  const openModal = () => {
    setNewSup({ name: value, phone: '+998 ', note: '' });
    setOpen(false);
    setModal(true);
  };

  const inputStyle = {
    padding: '3px 6px', fontFamily: 'inherit', fontSize: 12,
    border: '2px inset #ffffff', width, ...style,
  };

  return (
    <>
      <div className="cs" style={{ display: 'flex', alignItems: 'center', gap: 2, position: 'relative' }}>
        <div className="cs-i" style={{ position: 'relative' }}>
          <input
            value={value}
            onChange={e => { onChange(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 200)}
            placeholder={placeholder}
            style={inputStyle}
            required={required}
            autoComplete="off"
          />

          {open && (
            <div className="cs-l" style={{
              position: 'absolute', top: '100%', left: 0, zIndex: 500,
              background: '#fff', border: '1px solid #aaa', borderRadius: 3,
              minWidth: 230, maxHeight: 200, overflowY: 'auto',
              boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
            }}>
              {suggestions.length > 0 ? (
                suggestions.map(n => (
                  <div
                    key={n}
                    onMouseDown={() => select(n)}
                    style={{
                      padding: '6px 10px', cursor: 'pointer', borderBottom: '1px solid #f1f5f9',
                      display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                    }}
                    onMouseEnter={e => e.currentTarget.style.background = '#e0f2f1'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}
                  >
                    <b style={{ color: accentColor, fontSize: 13 }}>{n}</b>
                    {phoneOf(n) && <span style={{ color: '#555', fontSize: 10 }}>{phoneOf(n)}</span>}
                  </div>
                ))
              ) : (
                <div style={{ padding: '8px 10px', color: '#aaa', fontSize: 12, fontStyle: 'italic' }}>
                  {query.length < 2 ? 'Izlash uchun kamida 2 ta harf yozing…' : 'Topilmadi'}
                </div>
              )}

              <div
                onMouseDown={openModal}
                style={{
                  padding: '6px 10px', cursor: 'pointer',
                  background: '#e0f2f1', borderTop: '1px solid #b2dfdb',
                  color: accentColor, fontWeight: 'bold', fontSize: 12,
                  display: 'flex', alignItems: 'center', gap: 6,
                }}
                onMouseEnter={e => e.currentTarget.style.background = '#b2dfdb'}
                onMouseLeave={e => e.currentTarget.style.background = '#e0f2f1'}
              >
                <span style={{ fontSize: 16 }}>+</span>
                {isNewName ? <>"{query}" ni zavodlarga qo'shish</> : 'Yangi zavod'}
              </div>
            </div>
          )}

          {isNewName && !open && (
            <button
              type="button"
              onClick={openModal}
              style={{
                position: 'absolute', top: '100%', left: 0, marginTop: 2, zIndex: 400,
                padding: '4px 10px', fontSize: 12, fontWeight: 'bold', cursor: 'pointer',
                background: '#e0f2f1', color: accentColor, border: `1px solid ${accentColor}`,
                borderRadius: 4, whiteSpace: 'nowrap',
              }}
            >
              "{query}" ni saqlash
            </button>
          )}
        </div>

        <button
          type="button"
          className="cs-b"
          title="Yangi zavod qo'shish"
          onClick={openModal}
          style={{
            padding: '3px 7px', fontSize: 14, fontWeight: 'bold',
            background: accentColor, color: '#fff', border: 'none',
            cursor: 'pointer', borderRadius: 2, lineHeight: 1,
          }}
        >+</button>
      </div>

      {modal && (
        <Modal title="Yangi zavod" onClose={() => setModal(false)}>
          <form onSubmit={handleNewSup}>
            <div className="ld-p">
              <label className="c">Nomi<input value={newSup.name} onChange={e => setNewSup({ ...newSup, name: e.target.value })} required autoFocus /></label>
              <label>Telefon<input value={newSup.phone} inputMode="tel" onChange={e => setNewSup({ ...newSup, phone: e.target.value })} /></label>
              <label className="c">Izoh<input value={newSup.note} onChange={e => setNewSup({ ...newSup, note: e.target.value })} /></label>
            </div>
            <div className="pg-go"><button type="submit" className="btn">Saqlash</button><button type="button" className="btn q" onClick={() => setModal(false)}>Bekor qilish</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
