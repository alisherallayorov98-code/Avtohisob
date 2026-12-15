// Buxgalteriya / ETTN — manzil matnidan viloyat va tumanni (SOATO) taxmin qilish (pure).
// Faktura manzili ko'pincha faqat mahalla/ko'cha — topilmasa default viloyat qaytadi, tuman bo'sh.

import soato from './soato.json'

type Soato = { name: string; code: string; districts?: { name: string; code: string }[] }[]
const SOATO = soato as Soato

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ғ: "g'", д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', қ: 'q', л: 'l', м: 'm',
  н: 'n', о: 'o', ў: "o'", п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ҳ: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh',
  ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
}

/** Kirill → lotin, kichik harf, apostrof turlari bir xil, faqat harf/raqam/bo'shliq */
export function normalizeUz(s: string): string {
  return String(s || '').toLowerCase()
    .split('').map(ch => (ch in CYR ? CYR[ch] : ch)).join('')
    // Soliq API turkcha lotin harflari bilan yozadi ("Xiva şahar"): ş/ç → sh/ch, qolgan diakritika olib tashlanadi
    .replace(/ş/g, 'sh').replace(/ç/g, 'ch').replace(/ı/g, 'i')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[`ʻʼ‘’´]/g, "'")
    .replace(/o'|g'/g, m => m[0]) // o'/g' → o/g (yozuvdagi farqlar ko'p)
    .replace(/'/g, '')
    .replace(/q/g, 'k') // kirilchada қ/к aralash yoziladi
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const SUFFIX = /\b(viloyati|tumani|shahri|shahar|respublikasi|tuman|viloyat)\b/g
export const stem = (name: string) => normalizeUz(name).replace(SUFFIX, '').replace(/\s+/g, ' ').trim()

export interface GuessedRegion { oblastCode: string; rayonCode: string; matched: 'district' | 'region' | 'default' }

// Ko'cha/mahalla ko'pincha joy nomi bilan atalgan ("A.Navoiy ko'chasi", "Zarafshon MFY") —
// shuning uchun nom faqat aniq qo'shimcha bilan kelsa hisoblanadi: "... tumani", "... shahri", "... viloyati".
const has = (text: string, s: string, suffixes: string[]) => suffixes.some(x => text.includes(' ' + s + ' ' + x + ' '))
const REGION_SUFFIX = ['viloyati', 'viloyat', 'vil', 'v', 'respublikasi', 'shahri', 'sh']

/**
 * Tuman topilsa — tuman + uning viloyati; faqat viloyat topilsa — viloyat; aks holda default viloyat, tuman bo'sh.
 * Bir xil nomli tumanlar bo'lsa, matndagi viloyat yoki default viloyatdagisi afzal.
 */
export function guessRegion(addressText: string | null | undefined, defaultOblast = '1726'): GuessedRegion {
  const text = ' ' + normalizeUz(addressText || '') + ' '
  if (text.trim()) {
    const regionHit = SOATO.find(r => { const s = stem(r.name); return s.length >= 4 && has(text, s, REGION_SUFFIX) })
    const hits: { oblast: string; rayon: string; len: number; isCity: boolean }[] = []
    for (const r of SOATO) {
      for (const d of r.districts || []) {
        const s = stem(d.name)
        const isCity = /shahri/i.test(d.name)
        if (s.length < 4) continue
        if (!has(text, s, isCity ? ['shahri', 'shahar', 'sh'] : ['tumani', 'tuman', 't'])) continue
        hits.push({ oblast: r.code, rayon: d.code, len: s.length, isCity })
      }
    }
    if (hits.length) {
      const prefer = regionHit?.code || defaultOblast
      hits.sort((a, b) => (Number(b.oblast === prefer) - Number(a.oblast === prefer)) || (b.len - a.len))
      return { oblastCode: hits[0].oblast, rayonCode: hits[0].rayon, matched: 'district' }
    }
    if (regionHit) return { oblastCode: regionHit.code, rayonCode: '', matched: 'region' }
  }
  return { oblastCode: defaultOblast, rayonCode: '', matched: 'default' }
}
