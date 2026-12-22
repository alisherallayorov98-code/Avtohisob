// Zavodni yozib yoki ro'yxatdan tanlash. Zavodlar kam, shuning uchun ro'yxat yozmasdan ham ochiladi.
import { useState } from 'react';
import Modal from './Modal';
import Pick from './Pick';
import { useData } from '../context/DataContext';
import { nameKey, sameName } from '../lib/customerRef';

export default function SupplierSelect({ value = '', onChange, placeholder = 'Zavod', style, width = 160, required = false }) {
  const { suppliers, supplierList, addSupplier } = useData();
  const [form, setForm] = useState(null); // yangi zavod oynasi
  const q = nameKey(value);
  const exact = supplierList.some(n => sameName(n, value));
  // To'liq tanlangan nomda hammasi ko'rinadi: boshqasiga almashtirish oson bo'lsin
  const items = supplierList.filter(n => !q || exact || nameKey(n).includes(q)).slice(0, 12)
    .map(n => ({ key: n, name: n, sub: suppliers.find(s => sameName(s.name, n))?.phone || '' }));

  const save = (e) => {
    e.preventDefault();
    e.stopPropagation(); // oyna tashqi forma ichida: usiz tashqi forma ham yuborilib ketadi
    const name = form.name.trim();
    if (!name) return;
    const old = supplierList.find(n => sameName(n, name)); // bor zavod ikkinchi marta ochilmaydi
    addSupplier({ name: old || name, phone: form.phone.trim() === '+998' ? '' : form.phone.trim(), note: form.note });
    onChange(old || name);
    setForm(null);
  };
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <Pick value={value} onChange={onChange} items={items} placeholder={placeholder} required={required} width={width} style={style}
        hint={q ? "Bunday zavod yo'q." : "Hali zavod yo'q."} isNew={q.length >= 2 && !exact}
        addLabel={q.length >= 2 && !exact ? `"${value.trim()}" zavodini qo'shish` : "Yangi zavod qo'shish"} saveLabel={`"${value.trim()}" ni saqlash`}
        onAdd={() => setForm({ name: exact ? '' : value.trim(), phone: '+998 ', note: '' })} />
      {form && (
        <Modal title="Yangi zavod" onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <div className="ld-p">
              <label className="c">Nomi<input value={form.name} onChange={set('name')} required autoFocus /></label>
              <label>Telefon<input value={form.phone} inputMode="tel" onChange={set('phone')} /></label>
              <label className="c">Izoh<input value={form.note} onChange={set('note')} /></label>
            </div>
            <div className="pg-go"><button type="submit" className="btn">Saqlash</button><button type="button" className="btn q" onClick={() => setForm(null)}>Bekor qilish</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
