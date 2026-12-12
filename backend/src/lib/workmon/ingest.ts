// Agentdan kelgan daqiqalarni tozalash — server tomoni himoya (agentga ishonilmaydi).

import { normalizeApp, normalizeDomain } from './classify'
import { WorkSchedule, isWorkTime } from './schedule'

export interface RawMinute { t?: unknown; a?: unknown; app?: unknown; domain?: unknown; title?: unknown }
export interface CleanMinute { minute: Date; activeSec: number; app: string; domain: string | null; title: string | null }

export const MAX_BATCH = 720 // 12 soatlik oflayn navbat

/**
 * - vaqt daqiqa boshiga yaxlitlanadi; 7 kundan eski yoki kelajakdagi (2 daq dan ortiq) — tashlanadi
 * - ish vaqtidan tashqari — tashlanadi (shaxsiy vaqt yozilmaydi)
 * - activeSec 0..60; matnlar qisqartiriladi; sarlavha faqat trackTitles yoqilgan bo'lsa
 * - bir daqiqa takrorlansa — oxirgisi olinadi
 */
export function cleanBatch(raw: unknown, s: WorkSchedule, now: Date): CleanMinute[] {
  if (!Array.isArray(raw)) return []
  const out = new Map<number, CleanMinute>()
  for (const r of raw.slice(0, MAX_BATCH) as RawMinute[]) {
    if (!r || typeof r !== 'object') continue
    const t = new Date(String(r.t ?? ''))
    if (!Number.isFinite(t.getTime())) continue
    const minute = new Date(Math.floor(t.getTime() / 60000) * 60000)
    if (minute.getTime() > now.getTime() + 2 * 60000) continue
    if (minute.getTime() < now.getTime() - 7 * 86400000) continue
    if (!isWorkTime(minute, s)) continue
    const a = Math.round(Number(r.a))
    const title = s.trackTitles && typeof r.title === 'string' ? r.title.trim().slice(0, 150) || null : null
    out.set(minute.getTime(), {
      minute,
      activeSec: Number.isFinite(a) ? Math.max(0, Math.min(60, a)) : 0,
      app: normalizeApp(typeof r.app === 'string' ? r.app : ''),
      domain: normalizeDomain(typeof r.domain === 'string' ? r.domain : null),
      title,
    })
  }
  return [...out.values()].sort((x, y) => x.minute.getTime() - y.minute.getTime())
}

/** Ulanish kodi: 6 belgi, chalkash belgilarsiz (0/O, 1/I yo'q). */
export function generateCode(rand: () => number = Math.random): string {
  const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let s = ''
  for (let i = 0; i < 6; i++) s += ALPH[Math.floor(rand() * ALPH.length)]
  return s
}
