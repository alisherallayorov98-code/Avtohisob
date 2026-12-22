// Mijozni yozib tanlash (haydovchi va xodim ham topiladi). Bazada yo'q nomni shu yerdan qo'shsa bo'ladi.
import { useState } from 'react';
import Modal from './Modal';
import Pick from './Pick';
import { useData } from '../context/DataContext';
import { nameKey, sameName } from '../lib/customerRef';

const fmt = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');

export default function CustomerSelect({ value = '', onChange, placeholder = 'Mijoz', style, width = 160, required = false, inputId }) {
  const { customers, addCustomer, drivers = [], workers = [], advanceBalanceOf } = useData();
  const [form, setForm] = useState(null); // yangi mijoz oynasi
  const q = nameKey(value), phone = value.replace(/[\s+()-]/g, '');
  const has = (...v) => v.some(x => nameKey(x).includes(q)) || (/^\d{3,}$/.test(phone) && v.some(x => String(x || '').replace(/[\s+()-]/g, '').includes(phone)));
  const items = q.length < 2 ? [] : [
    ...customers.filter(c => has(c.name, c.phone)).slice(0, 8).map(c => {
      // Avansi ko'rinib turadi: bo'lmasa xodim avansi bor mijozga naqd yoki qarzga yozib yuboradi
      const adv = advanceBalanceOf ? advanceBalanceOf(c.name) : 0;
      return { key: 'c' + c.id, name: c.name, sub: c.phone || '', tag: adv > 0 ? `avansi ${fmt(adv)}` : '' };
    }),
    ...drivers.filter(d => has(d.name, d.carNumber, d.vehicleNo, d.phone)).slice(0, 4).map(d => ({ key: 'd' + d.id, name: d.name, sub: `haydovchi ${d.carNumber || d.vehicleNo || ''}`.trim() })),
    ...workers.filter(w => has(w.name, w.phone)).slice(0, 4).map(w => ({ key: 'w' + w.id, name: w.name, sub: 'xodim' })),
  ];
  const isNew = q.length >= 2 && ![...customers, ...drivers, ...workers].some(x => sameName(x.name, value));

  const save = (e) => {
    e.preventDefault();
    e.stopPropagation(); // oyna tashqi forma ichida: usiz tashqi forma (sotuv, kirim) ham yuborilib ketadi
    if (!form.name.trim()) return;
    // Bir xil nomli mijoz bo'lsa addCustomer yangisini ochmaydi, borini qaytaradi
    const c = addCustomer({ ...form, phone: form.phone.trim() === '+998' ? '' : form.phone.trim() });
    if (!c) return;
    if (c.name !== form.name.trim()) alert(`"${form.name.trim()}" bazada "${c.name}" nomi bilan bor. O'sha tanlandi.`);
    onChange(c.name);
    setForm(null);
  };
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }));

  return (
    <>
      <Pick value={value} onChange={onChange} items={items} placeholder={placeholder} required={required} width={width} style={style} inputId={inputId}
        hint={q.length < 2 ? 'Ismning 2 ta harfini yozing.' : "Bunday mijoz yo'q."} isNew={isNew}
        addLabel={isNew ? `"${value.trim()}" ni yangi mijoz qilib qo'shish` : "Yangi mijoz qo'shish"} saveLabel={`"${value.trim()}" ni saqlash`}
        onAdd={() => setForm({ name: isNew ? value.trim() : '', phone: '+998 ', address: '', note: '' })} />
      {form && (
        <Modal title="Yangi mijoz" onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <div className="ld-p">
              <label className="c">Ismi<input value={form.name} onChange={set('name')} required autoFocus /></label>
              <label>Telefon<input value={form.phone} inputMode="tel" onChange={set('phone')} /></label>
              <label className="c">Manzil<input value={form.address} onChange={set('address')} /></label>
              <label className="c">Izoh<input value={form.note} onChange={set('note')} /></label>
            </div>
            <div className="pg-go"><button type="submit" className="btn">Saqlash</button><button type="button" className="btn q" onClick={() => setForm(null)}>Bekor qilish</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
