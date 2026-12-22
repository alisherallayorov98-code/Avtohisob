// Sozlamalar → Excel'dan olish: mijozlar, qarzlar, avanslar.
import { useData } from '../../context/DataContext';
import { cleanImportRows } from '../../lib/importRows';
import { splitRepeated } from '../../lib/importRepeat';
import DateFixTool from '../DateFixTool';
import ExcelImport from '../ExcelImport';

const NAME = { key: 'customer', header: 'Mijoz', required: true, type: 'text' };
const NOTE = { key: 'note', header: 'Izoh', aliases: ['note', 'комментарий'], type: 'text' };
const DATE = { key: 'date', header: 'Sana', aliases: ['date', 'дата'], type: 'date' };

export default function ImportTab() {
  const { importCustomers, importDebts, importAdvances, debtRows, advanceRows } = useData();

  const run = (rows, existing, importFn, word) => {
    const { clean, skipped } = cleanImportRows(rows);
    const { fresh, repeated } = splitRepeated(clean, existing);
    if (repeated.length && fresh.length && !window.confirm(`${repeated.length} ta ${word} avval yozilgan: mijozi, summasi va sanasi bir xil.\n\nUlar qayta yozilmaydi, faqat yangi ${fresh.length} tasi yoziladi. Davom etasizmi?`)) return { cancelled: true };
    const res = fresh.length ? importFn(fresh) || {} : { added: 0 };
    return { added: res.added ?? fresh.length, skipped, repeated: repeated.length, extra: res.newCustomers ? `${res.newCustomers} ta yangi mijoz ham ochildi.` : '' };
  };

  return (
    <>
      <p className="rb-say">Eski dasturdagi mijoz, qarz va avanslarni <b>Excel fayldan</b> olib kiring.</p>
      <p className="pg-t">Avval namuna faylni oling, ichini to'ldiring va shu yerga qayta yuklang. Birinchi qatordagi sarlavhalarni o'zgartirmang.</p>
      <ExcelImport title="Mijozlar" sheetName="Mijozlar" templateName="mijozlar-shablon.xlsx"
        hint="Shu ismli mijoz bor bo'lsa, qayta qo'shilmaydi."
        columns={[
          { key: 'name', header: 'Ism', aliases: ['nomi', 'mijoz', 'name', 'фио', 'наименование'], required: true, type: 'text' },
          { key: 'phone', header: 'Telefon', aliases: ['tel', 'phone', 'телефон'], type: 'text' },
          { key: 'address', header: 'Manzil', aliases: ['address', 'adres', 'адрес'] },
          { key: 'note', header: 'Izoh', aliases: ['note', 'eslatma', 'комментарий'] },
        ]}
        onImport={rows => importCustomers((rows || []).map(r => ({ name: r.name, phone: r.phone, address: r.address, note: r.note })))} />
      <ExcelImport title="Qarzlar" sheetName="Qarzlar" templateName="qarzlar-shablon.xlsx" sum="amount"
        hint="Kim sizga qancha qarz. Mijoz ro'yxatda bo'lmasa, o'zi ochiladi. Sana bo'sh bo'lsa, bugungi kun qo'yiladi."
        columns={[{ ...NAME, aliases: ['ism', 'name', 'контрагент'] }, { key: 'amount', header: 'Qarz summasi', aliases: ['summa', 'qarz', 'amount', 'сумма', 'долг'], required: true }, NOTE, DATE]}
        onImport={rows => run(rows, debtRows, importDebts, 'qarz')} />
      <ExcelImport title="Avanslar" sheetName="Avanslar" templateName="avanslar-shablon.xlsx" sum="amount"
        hint="Mijoz oldindan bergan, hali sement olmagan puli. Bu pul kassaga qayta qo'shilmaydi."
        columns={[{ ...NAME, aliases: ['ism', 'name', 'контрагент'] }, { key: 'amount', header: 'Avans summasi', aliases: ['summa', 'avans', 'amount', 'сумма', 'аванс', 'предоплата'], required: true }, NOTE, DATE]}
        onImport={rows => run(rows, advanceRows, importAdvances, 'avans')} />
      <DateFixTool />
    </>
  );
}
