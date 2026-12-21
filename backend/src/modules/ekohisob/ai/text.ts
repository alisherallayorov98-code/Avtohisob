// EkoHisob AI agent — kichik sof yordamchilar (matn, pul, oy, nom moslash). DB va tarmoqsiz.

const MONTH_NAMES = [
  'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun',
  'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr',
]

/** 1234567 → "1 234 567 so'm" */
export function fmtSom(n: number): string {
  const s = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
  return `${s} so'm`
}

/** "2026-11" → "noyabr 2026" */
export function fmtMonth(m: string): string {
  const mm = /^(\d{4})-(\d{2})$/.exec(m)
  if (!mm) return m
  const name = MONTH_NAMES[Number(mm[2]) - 1]
  return name ? `${name} ${mm[1]}` : m
}

/** Telegram HTML uchun. */
export function escHtml(s: unknown): string {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Taqqoslash uchun nom: kichik harf, har xil apostrof va bo'shliqlar bir xil, kirill→o'zgarishsiz. */
export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[‘’ʻʼ`´']/g, "'")
    .replace(/\b(tumani|tuman|rayoni|rayon|shahri|shahar|viloyati)\b/g, ' ')
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export type NameMatch<T> =
  | { kind: 'one'; item: T }
  | { kind: 'many'; items: T[] }
  | { kind: 'none' }

/** Tuman nomini ro'yxatdan topadi: avval aniq tenglik, keyin "ichida bor". */
export function matchByName<T extends { name: string }>(items: T[], query: string): NameMatch<T> {
  const q = normalizeName(query)
  if (!q) return { kind: 'none' }
  const exact = items.filter(i => normalizeName(i.name) === q)
  if (exact.length === 1) return { kind: 'one', item: exact[0] }
  if (exact.length > 1) return { kind: 'many', items: exact }
  const part = items.filter(i => {
    const n = normalizeName(i.name)
    return n.includes(q) || q.includes(n)
  })
  if (part.length === 1) return { kind: 'one', item: part[0] }
  if (part.length > 1) return { kind: 'many', items: part }
  return { kind: 'none' }
}

/** Ixtiyoriy matnni toza qatorga: bo'shliqlar yig'iladi, boshqaruv belgilari olib tashlanadi. */
export function cleanLine(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const t = v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.slice(0, max)
}

/** Telefon: faqat raqam va bosh "+"; 9–13 raqam bo'lmasa null. */
export function cleanPhone(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const digits = v.replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 13) return null
  return (v.trim().startsWith('+') ? '+' : '') + digits
}

/** Pul qiymati: son yoki raqamli satr. Kasr/manfiy/nol → null. */
export function toIntAmount(v: unknown): number | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) && v >= 0 ? v : null
  if (typeof v === 'string' && /^\d{1,12}$/.test(v.trim())) return Number(v.trim())
  return null
}
