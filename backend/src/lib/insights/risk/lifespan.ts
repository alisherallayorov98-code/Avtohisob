// Qism umri — tashkilotning O'Z tarixidan (Kaplan–Meier). Hali ishlayotgan qismlar ham hisobga olinadi:
// faqat almashtirilganlarni olsak, umr sun'iy qisqa chiqib, robot erta "bong" urardi.

export interface Lifespan {
  /** Shundan boshlab almashtirish ehtimoli sezilarli (har 4 tadan 1 tasi almashgan) */
  early: number
  /** O'rtacha (yarmi almashgan) */
  median: number
  events: number
  /** O'tgan almashtirishlarning necha foizi o'rtacha umr atrofida (0,5–1,5 baravar) bo'lgan */
  hitPct: number
}

export const MIN_EVENTS = 5
export const MIN_HIT_PCT = 60

export function lifespan(done: number[], running: number[]): Lifespan | null {
  const ev = done.filter(x => x > 0)
  if (ev.length < MIN_EVENTS) return null
  const all = [...ev.map(t => ({ t, e: 1 })), ...running.filter(x => x > 0).map(t => ({ t, e: 0 }))]
    .sort((a, b) => a.t - b.t || b.e - a.e)
  let s = 1, early: number | null = null, median: number | null = null
  all.forEach((x, i) => {
    if (!x.e) return
    s *= 1 - 1 / (all.length - i)
    if (early == null && s <= 0.75) early = x.t
    if (median == null && s <= 0.5) median = x.t
  })
  // Yarmi hali almashmagan — umrini bilmaymiz, taxmin qilmaymiz
  if (early == null || median == null) return null
  const m: number = median
  const hitPct = Math.round((ev.filter(x => x >= m * 0.5 && x <= m * 1.5).length / ev.length) * 100)
  return hitPct >= MIN_HIT_PCT ? { early, median, events: ev.length, hitPct } : null
}
