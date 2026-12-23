// Joriy korxona. Har brauzer oynasi (tab) o'z korxonasida ishlaydi: tanlov sessionStorage'da, yangi oyna uchun
// oxirgi tanlov localStorage'da. Ikki oynada ikki korxona ochiq bo'lsa ham yozuv boshqa korxonaga tushmaydi.
const KEY = 'bux_company'
const MAIN = 'main'

function initial(): string {
  const v = sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || MAIN
  sessionStorage.setItem(KEY, v)
  return v
}
let current = initial()

/** null — asosiy korxona */
export const currentCompanyId = (): string | null => (current === MAIN ? null : current)

/** Korxonani almashtirish — sahifa to'liq qayta ochiladi: oldingi korxona ma'lumoti ekranda ham, xotirada ham qolmaydi */
export function switchCompany(id: string | null, path = '/bux') {
  current = id || MAIN
  sessionStorage.setItem(KEY, current)
  localStorage.setItem(KEY, current)
  window.location.assign(path)
}

/** Kirish / chiqishda — asosiy korxonadan boshlanadi */
export function resetCompany() {
  current = MAIN
  sessionStorage.removeItem(KEY)
  localStorage.removeItem(KEY)
}
