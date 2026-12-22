// Yangi / tozalangan tashkilot holati. Holatni {} qilish yetarli emas — frontend hydration
// `remote[key] !== undefined` sharti bilan ishlaydi, aniq bo'sh qiymat kerak.
export const EMPTY_STATE: Record<string, any> = {
  cash_rows: [], bank_rows: [], click_rows: [],
  income_rows: [], expense_rows: [],
  bank_income_rows: [], bank_expense_rows: [], bank_pending_rows: [],
  click_income_rows: [], click_expense_rows: [],
  cash_opening: { date: '', amount: 0 },
  bank_opening: { date: '', amount: 0 },
  click_opening: { date: '', amount: 0 },
  cement_opening: { date: '', tons: 0 },
  sales_rows: [], sold_rows: [], recv_rows: [], sklad_rows: [],
  debt_rows: [], advance_rows: [], supplier_payments: [], salary_payments: [],
  tg_orders: [], daily_work_rows: [], driver_trips: [], tickets: [], count_rows: [],
}
export const REF_STATE: Record<string, any> = { customers: [], suppliers: [], drivers: [] }

export const sanitizeSlug = (a: any): string =>
  String(a || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
