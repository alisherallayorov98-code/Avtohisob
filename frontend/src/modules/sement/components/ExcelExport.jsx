// ─────────────────────────────────────────────────────────────────────────────
// Excel'ga chiqarish tugmasi — har bir bo'limga qo'shiladigan klassik tugma.
// Props:
//   filename   — fayl nomi (sana avtomatik qo'shiladi)
//   sheetName  — varaq nomi (ixtiyoriy)
//   title      — Excel ichidagi sarlavha qatori (ixtiyoriy)
//   columns    — [{ key, header, value? }]  value(row) ixtiyoriy hisoblovchi
//   rows       — eksport qilinadigan massiv
//   label      — tugma matni (ixtiyoriy)
// ─────────────────────────────────────────────────────────────────────────────
import { exportToExcel } from '../lib/excelExport';

export default function ExcelExport({ filename, sheetName, title, columns, rows, label = "Excelga olish", style }) {
  const count = rows?.length || 0;
  return (
    <button
      type="button"
      onClick={() => exportToExcel({ filename, sheetName, title, columns, rows })}
      disabled={count === 0}
      title={count === 0 ? "Ma'lumot yo'q" : `${count} ta yozuvni Excel'ga chiqarish`}
      className="btn q"
      style={style}
    >
      {label}
    </button>
  );
}
