// Buxgalteriya / ETTN — manzilning "Ko'cha" va "Uy" qismlari (pure).
//
// Elektron TTY'da (Didox/ELEX) yuklash va tushirish manzili 4 ta majburiy maydon: viloyat, tuman, ko'cha, uy.
// ELEX import shablonida ko'cha+uy bitta ustun ("Кўча, уй") — ELEX uni VERGUL bo'yicha ikkiga bo'ladi.
// Shuning uchun ustunga doim aniq bitta vergul bilan yoziladi: "<ko'cha>, <uy>" (ichki vergullar olib tashlanadi).
// Eski erkin matnli manzil (Soliq: "Xorazm viloyati, Xiva shahar, Mustaqillik ko'chasi, 12-uy") shu yerda ajratiladi.

export interface StreetHouse { street: string; house: string }

/** Viloyat / tuman / shahar / mamlakat bo'lagi (ko'cha emas) */
const ADMIN_WORD = /(^|[\s.])(viloyati|viloyat|вилояти|вилоят|область|обл\.?|tumani|tuman|туман|тумани|район|shahri|shahar|şahar|şehir|шаҳри|шахри|шаҳар|шахар|город|respublikasi|республикаси|республика|o['‘’`ʻ]?zbekiston|ўзбекистон|узбекистан|uzbekistan)($|[\s.,])/i
const ADMIN_ABBR = /^[^\d]{2,40}\s(sh|t|tum|vil|ш|т|тум|вил|г|р-н)\.?$/i
const POSTCODE = /^\d{6}$/
const NUM = String.raw`\d+[a-zа-яёўқғҳ]?(?:\s?[/-]\s?\d+[a-zа-яёўқғҳ]?)?`
const HOUSE_WORD = String.raw`(?:uy|уй|дом|д\.|house)`
const APT = new RegExp(String.raw`^(?:(?:kv|кв|xonadon|хонадон|квартира)\.?\s*(\d+)|(\d+)\s*-?\s*(?:kv|кв|xonadon|хонадон|квартира)\.?)$`, 'i')
/** "uy 12", "д. 12", "дом №12" */
const HOUSE_PREFIX = new RegExp(String.raw`^(.*?)\s*${HOUSE_WORD}\s*[:№#]?\s*(${NUM})\.?$`, 'i')
/** "12", "12-uy", "12 уй", "12А", "5/2" — butun bo'lak */
const HOUSE_ONLY = new RegExp(String.raw`^№?\s*(${NUM})\s*(?:-?\s*${HOUSE_WORD})?\.?$`, 'i')
/** "Rustaveli ko'chasi 12", "Mustaqillik 5-uy" — bo'lak oxirida */
const HOUSE_TAIL = new RegExp(String.raw`^(.*[^\d\s/-])\s+№?\s*(${NUM})\s*(?:-?\s*${HOUSE_WORD})?\.?$`, 'i')

const clean = (s: string) => String(s || '').replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.:\-–]+|[\s.:\-–]+$/g, '').trim()

function isAdmin(seg: string): boolean {
  if (POSTCODE.test(seg)) return true
  if (/\d/.test(seg)) return false // raqamli bo'lak — ko'cha/uy
  return ADMIN_WORD.test(seg) || ADMIN_ABBR.test(seg)
}

/** Erkin matndan ko'cha va uy; topilmagan qism bo'sh qoladi (foydalanuvchi to'ldiradi) */
export function splitStreetHouse(text: unknown): StreetHouse {
  const segs = String(text || '').split(/[,;\n]+/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).filter(s => !isAdmin(s))
  let apt = ''
  if (segs.length > 1) { const m = segs[segs.length - 1].match(APT); if (m) { apt = m[1] || m[2]; segs.pop() } }
  for (let i = segs.length - 1; i >= 0; i--) {
    const s = segs[i]
    let street = '', house = ''
    let m = s.match(HOUSE_ONLY)
    if (m) house = m[1]
    else if ((m = s.match(HOUSE_PREFIX))) { street = m[1]; house = m[2] }
    else if ((m = s.match(HOUSE_TAIL))) { street = m[1]; house = m[2] }
    if (!house) continue
    const st = clean([...segs.slice(0, i), street, ...segs.slice(i + 1)].join(' '))
    if (!st) continue // faqat raqam — ko'chasiz uy emas
    return { street: st, house: clean(house.replace(/\s+/g, '')) + (apt ? ` kv. ${apt}` : '') }
  }
  return { street: clean(segs.join(' ')), house: '' }
}

/** Aniq kiritilgan street/house ustun; bo'lmasa addressText'dan ajratiladi */
export function resolveStreetHouse(a: { street?: unknown; house?: unknown; addressText?: unknown } | null | undefined): StreetHouse {
  const street = clean(String(a?.street ?? '')), house = clean(String(a?.house ?? ''))
  if (street || house) return { street, house }
  return splitStreetHouse(a?.addressText)
}

/** ELEX "Кўча, уй" ustuni — aniq bitta vergul */
export function formatStreetHouse(sh: StreetHouse): string {
  const street = clean(sh.street), house = clean(sh.house)
  return house ? `${street}, ${house}` : street
}
