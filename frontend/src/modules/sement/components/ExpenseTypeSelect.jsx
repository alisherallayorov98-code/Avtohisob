// ─────────────────────────────────────────────────────────────────────────────
// ExpenseTypeSelect — "Xarajat turi" avtoto'ldirish maydoni.
//
// MAQSAD: har bir mayda xarajatni alohida "mijoz" sifatida saqlash o'rniga,
// bitta guruh mijoz (masalan "Ishxona xarajatlari") tanlanganda, uning ostidan
// xarajat TURINI yozish (masalan "571 moshin moykasi", "ovqatlanish", "taksi").
//
// TAKLIFLAR: alohida ro'yxat SAQLANMAYDI — takliflar shu guruh bo'yicha ilgari
// kiritilgan yozuvlardan avtomatik yig'iladi. Ya'ni turni bir marta yozsangiz,
// keyingi safar ro'yxatda chiqadi ("bir marta kiritib qo'yadi"). Qat'iy nomlar
// yo'q — foydalanuvchi o'zi xohlagancha nomlaydi.
//
// Bu maydon faqat MATN — hech qanday pul/hisobga ta'sir qilmaydi, faqat
// xarajatni turkumlab, keyin hisobot chiqarish uchun.
// ─────────────────────────────────────────────────────────────────────────────
import { useState, useMemo } from 'react';
import { useData } from '../context/DataContext';

export default function ExpenseTypeSelect({
  group,                    // tanlangan guruh mijoz nomi (shu bo'yicha filtrlanadi)
  value = '',
  onChange,
  placeholder = 'moyka, taksi, remont',
}) {
  const { cashRows = [], bankRows = [], clickRows = [] } = useData();
  const [open, setOpen] = useState(false);

  // Shu guruh bo'yicha ilgari ishlatilgan xarajat turlarini yig'amiz.
  // Har bir tur uchun necha marta ishlatilganini ham hisoblab, ko'p
  // ishlatilganini yuqoriga chiqaramiz.
  const knownTypes = useMemo(() => {
    const g = String(group || '').trim().toLowerCase();
    const freq = {};
    [...cashRows, ...bankRows, ...clickRows].forEach(r => {
      if (!r.expenseType) return;
      if (g && String(r.customer || '').trim().toLowerCase() !== g) return;
      const t = String(r.expenseType).trim();
      if (!t) return;
      freq[t] = (freq[t] || 0) + 1;
    });
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  }, [cashRows, bankRows, clickRows, group]);

  const query = value.trim().toLowerCase();
  const matches = query
    ? knownTypes.filter(t => t.name.toLowerCase().includes(query))
    : knownTypes;
  const exact = knownTypes.some(t => t.name.toLowerCase() === query);

  return (
    <div className="ks-x">
      <input
        value={value}
        onChange={e => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 200)}
        placeholder={placeholder}
        autoComplete="off"
      />
      {open && (matches.length > 0 || (query && !exact)) && (
        <div>
          {matches.map(t => (
            <button type="button" key={t.name} onMouseDown={e => { e.preventDefault(); onChange(t.name); setOpen(false); }}>{t.name} <i>{t.count} marta</i></button>
          ))}
          {/* Yangi tur — shunchaki yozib qoldiring, alohida saqlash shart emas */}
          {query && !exact && <p>"{value.trim()}" yangi tur, o'zi saqlanadi</p>}
        </div>
      )}
    </div>
  );
}
