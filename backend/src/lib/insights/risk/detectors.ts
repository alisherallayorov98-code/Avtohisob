// Xavf aniqlovchilar. Har biri mustaqil: bittasi xato bersa qolganlari ishlayveradi.
// Qoida: sana hisoblab bo'lmasa — xavf AYTILMAYDI (taxminiy sana o'ylab topilmaydi), faqat sikl "live" bo'lib qoladi.
import type { FindingOut, IntervalSnap, MaintSnap, VehicleSnap } from '../types'
import { type Ctx, DAY_MS, fmtDate, fmtNum, fmtUzs, maintText, median, uzDay } from '../context'
import { effectiveServiceCurrentKm } from '../../serviceStatus'
import { KEYWORDS, isBattery, isBrakePads, isBrakeWork, isClutch, isTimingBelt, isEnginePart } from '../keywords'
import { detectFilterTypes } from '../../serviceStatus'
import { engineEv, maintEv, table, tireEv, vehicleEv } from '../evidence'
import type { DetectorResult, Risk } from './types'
import { daysTo, inDays, isMoving, kmRate, levelOf, modelName, whenText } from './rate'
import { lifespan } from './lifespan'

const OIL = { label: "Motor yog'i bo'limi", path: '/oil-change' }
const MAINT = { label: "Ta'mir kiritish", path: '/maintenance' }
const card = (v: VehicleSnap) => ({ label: 'Mashina kartochkasi', path: `/vehicles/${v.id}` })
const own = (v: VehicleSnap) => ({ vehicleId: v.id, plate: v.plate, branchId: v.branchId })
const empty = (): DetectorResult => ({ risks: [], live: [], stale: 0 })
const months = (days: number) => (days >= 60 ? `${Math.round(days / 30)} oy` : `${Math.round(days)} kun`)
const range = (a: number, b: number) => (months(a) === months(b) ? `${months(a)} atrofida` : `${months(a)}–${months(b)}da`)

/** Aynan shu qism (oxirgi marta qo'yilgani) omborda bormi */
function stockOf(c: Ctx, partId: string | null | undefined): Risk['stock'] {
  if (!partId) return undefined
  const rows = c.s.inventory.filter(i => i.partId === partId)
  if (!rows.length) return undefined
  const has = rows.filter(i => i.qty > 0)
  return has.length
    ? { ok: true, text: `Omborda bor: ${has[0].partName} — ${has.slice(0, 2).map(i => `${i.warehouseName} ${fmtNum(i.qty)} ta`).join(', ')}` }
    : { ok: false, text: `Omborda yo'q: ${rows[0].partName} — oldindan buyurtma bering` }
}

const lastPart = (ms: MaintSnap[], match: (name: string) => boolean) => {
  for (let i = ms.length - 1; i >= 0; i--) {
    const p = ms[i].parts.find(x => match(x.name))
    if (p) return p.sparePartId
  }
  return null
}

// ─── 1. Xavfsizlik: hozir yo'lga chiqmasligi kerak ───────────────────────────

export function safety(c: Ctx): DetectorResult {
  const out = empty()
  for (const v of c.active) {
    const last = (c.inspByV.get(v.id) || [])[0]
    if (!last) continue
    const brakes = last.brakes === 'critical'
    if (!brakes && last.overall !== 'critical') continue
    const after = (c.maintByV.get(v.id) || []).filter(m => m.date >= last.date)
    if (brakes ? after.some(m => isBrakeWork(maintText(m))) : after.length) continue
    const key = `safety|${v.id}|${uzDay(last.date)}`
    out.live.push(key)
    if (c.daysSince(last.date) > 90) { out.stale++; continue }
    const moving = isMoving(c, v.id)
    out.risks.push({
      key, kind: 'safety', ...own(v), level: moving === false ? 'week' : 'stop', dueAt: null, daysLeft: null,
      title: brakes ? 'Tormoz kritik holatda, tuzatilgani yozilmagan' : "Texnik ko'rikda kritik holat, ta'mir yozilmagan",
      why: `${fmtDate(last.date)} ko'rigida ${brakes ? 'tormoz' : 'umumiy holat'} "kritik" deb belgilangan. Shundan keyin ${brakes ? "tormoz bo'yicha " : ''}ta'mir yozuvi yo'q.`
        + (moving ? " GPS bo'yicha mashina hozir ham yurmoqda." : moving === false ? ' Mashina hozir turibdi.' : ''),
      consequence: brakes ? "Tormoz ishlamay qolishi — YTH va odam hayotiga xavf." : "Yo'lda buzilib qolishi yoki YTH xavfi.",
      todo: "Tuzatilguncha yo'lga chiqarmang. Tuzatilgan bo'lsa — ta'mirni kiriting.",
      confidence: 'fact', basis: "Ko'rik natijasi tizimda yozilgan; ta'mirlangan-u kiritilmagan bo'lishi mumkin.",
      evidence: table(["Ko'rik sanasi", 'Umumiy', 'Tormoz'], (c.inspByV.get(v.id) || []).slice(0, 5).map(i => [fmtDate(i.date), i.overall, i.brakes]), `Ko'rikdan keyingi ta'mirlar: ${after.length} ta.`),
      action: MAINT, workshop: brakes ? 'Tormozni tuzatish' : "Ko'rikdagi kamchilikni tuzatish",
      hideWith: [`documents.${brakes ? 'brakes_not_fixed' : 'critical_inspection_no_repair'}|${v.id}|`],
    })
  }
  return out
}

// ─── 2. Hujjatlar ────────────────────────────────────────────────────────────

const DOCS = [
  { f: 'insuranceExpiry', slug: 'insurance', name: "Sug'urta", bad: "YTH bo'lsa zararni o'zingiz to'laysiz, yo'lda jarima." },
  { f: 'techInspectionExpiry', slug: 'techinsp', name: 'Texosmotr', bad: "Yo'lda jarima va mashinaning to'xtatilishi." },
] as const

export function documents(c: Ctx): DetectorResult {
  const out = empty()
  for (const v of c.active) for (const d of DOCS) {
    const exp = v[d.f]
    if (!exp) continue
    const key = `doc|${v.id}|${d.slug}|${uzDay(exp)}`
    out.live.push(key)
    const n = daysTo(c, exp)
    if (n < -60) { out.stale++; continue }
    const moving = isMoving(c, v.id)
    const level = n < 0 && moving !== false ? 'stop' as const : levelOf(n)
    out.risks.push({
      key, kind: 'document', ...own(v), level, dueAt: exp, daysLeft: n,
      title: n < 0 ? `${d.name} tugagan (${-n} kun oldin)` : `${d.name} ${whenText(n)} tugaydi`,
      why: `Tugash sanasi ${fmtDate(exp)}.${n < 0 && moving ? " GPS bo'yicha mashina yurmoqda." : n < 0 && moving === false ? ' Mashina hozir turibdi.' : ''}`,
      consequence: d.bad,
      todo: n < 0 ? 'Yangilanmaguncha chiqarmang. Yangilangan bo\'lsa — sanasini kiriting.' : `${fmtDate(exp)} gacha yangilang.`,
      confidence: 'fact', basis: 'Sana mashina kartochkasida yozilgan.',
      evidence: vehicleEv(v, [[`${d.name} tugash sanasi`, fmtDate(exp)], ['Bugun', fmtDate(c.now)]]),
      action: card(v), quick: { kind: 'vehicle_date', field: d.f, label: `Yangi ${d.name.toLowerCase()} tugash sanasi` },
      hideWith: [`documents.${d.slug}_${n < 0 ? 'expired' : 'soon'}|${v.id}|`],
    })
  }
  return out
}

// ─── 3. Moy va filtrlar: qaysi KUNI muddati keladi ───────────────────────────

const SERVICES: Record<string, { name: string; bad: string }> = {
  oil_change: { name: 'Motor moyi', bad: "Eskirgan moy dvigatelni yeydi — oxiri kapital ta'mir." },
  air_filter: { name: 'Havo filtri', bad: "Dvigatelga chang o'tadi, yoqilg'i sarfi oshadi." },
  fuel_filter: { name: "Yoqilg'i filtri", bad: "Forsunka va nasos ishdan chiqishi mumkin." },
  gearbox_oil: { name: 'Korobka moyi', bad: 'Korobka shesternalari yeyiladi.' },
}

/** Muddatgacha qolgan km. GPS mashinada langar bo'lmasa shkala mos kelmaydi — xizmatdan beri yurgan GPS km olinadi. */
export function serviceKmLeft(c: Ctx, v: VehicleSnap, it: IntervalSnap): number | null {
  if (it.nextDueKm == null) return null
  if (v.gpsUnitName && it.serviceOdometerKm == null && it.lastServiceKm != null) {
    const done = it.lastServiceDate ? c.kmBetween(v.id, it.lastServiceDate, c.now) : null
    return done == null ? null : it.nextDueKm - it.lastServiceKm - done
  }
  return it.nextDueKm - effectiveServiceCurrentKm(v.mileage, it.lastServiceKm, it.serviceOdometerKm)
}

export function services(c: Ctx): DetectorResult {
  const out = empty()
  for (const v of c.active) {
    const rate = kmRate(c, v)
    for (const it of c.intervalsByV.get(v.id)?.values() || []) {
      const s = SERVICES[it.serviceType]
      if (!s || (it.nextDueKm == null && !it.nextDueDate)) continue
      const key = `service|${v.id}|${it.serviceType}|${it.nextDueKm ?? ''}|${it.nextDueDate ? uzDay(it.nextDueDate) : ''}`
      out.live.push(key)
      const left = serviceKmLeft(c, v, it)
      const byDate = it.nextDueDate ? daysTo(c, it.nextDueDate) : null
      const byKm = left == null ? null : left <= 0 ? Math.min(-1, rate && rate.perDay > 1 ? Math.ceil(left / rate.perDay) : -1)
        : rate && rate.perDay > 1 ? Math.floor(left / rate.perDay) : null
      if ((left != null && it.intervalKm > 0 && left <= -it.intervalKm) || (byDate != null && byDate < -90)) { out.stale++; continue }
      const opts = [byKm, byDate].filter((x): x is number => x != null)
      if (!opts.length) continue
      const n = Math.min(...opts)
      const kmFirst = byKm != null && byKm === n
      const parts = it.serviceType === 'air_filter' || it.serviceType === 'fuel_filter'
        ? stockOf(c, lastPart(c.maintByV.get(v.id) || [], x => detectFilterTypes(x).includes(it.serviceType as any))) : undefined
      out.risks.push({
        key, kind: 'service', ...own(v), level: levelOf(n), dueAt: inDays(c, n), daysLeft: n,
        title: n < 0
          ? `${s.name} muddati o'tgan${left != null && left < 0 ? ` (${fmtNum(-left)} km)` : ` (${-n} kun)`}`
          : `${s.name} muddati ${whenText(n)} keladi`,
        why: [
          left != null && (left > 0 ? `${fmtNum(left)} km qoldi` : `${fmtNum(-left)} km oshib ketdi`),
          rate && kmFirst && left != null && left > 0 && `mashina kuniga ~${fmtNum(rate.perDay)} km yuradi (${rate.source})`,
          !kmFirst && it.nextDueDate && `vaqt bo'yicha muddat ${fmtDate(it.nextDueDate)}`,
        ].filter(Boolean).join(', ') + '.',
        consequence: s.bad,
        todo: `${n < 0 ? 'Hoziroq' : `${fmtDate(inDays(c, n))} gacha`} almashtiring. Almashtirilgan bo'lsa — kiriting.`,
        confidence: kmFirst && n >= 0 ? 'strong' : 'fact',
        basis: kmFirst && n >= 0 ? "Qolgan km aniq, sana esa hozirgi yurish sur'atidan hisoblangan — sur'at o'zgarsa siljiydi." : 'Interval va oxirgi almashtirish tizimda yozilgan.',
        evidence: vehicleEv(v, [
          ['Oxirgi almashtirish', `${fmtDate(it.lastServiceDate)}${it.lastServiceKm != null ? `, ${fmtNum(it.lastServiceKm)} km` : ''}`],
          ['Interval', `${fmtNum(it.intervalKm)} km / ${it.intervalDays} kun`],
          ['Qolgan km', left == null ? null : fmtNum(left)],
          ["Kunlik yurish", rate ? `${fmtNum(rate.perDay)} km (${rate.source})` : null],
          ["Vaqt bo'yicha muddat", fmtDate(it.nextDueDate)],
        ]),
        action: OIL, workshop: s.name, stock: parts,
        ...(it.serviceType !== 'gearbox_oil' && { quick: { kind: 'oil_change' as const, serviceType: it.serviceType as 'oil_change', prefill: {} } }),
        hideWith: it.serviceType !== 'oil_change' ? undefined
          : n < 0 ? [`service.oil_overdue_${left != null && left < 0 ? 'km' : 'days'}|${v.id}|`] : [`service.oil_due_soon|${v.id}|`],
      })
    }
  }
  return out
}

// ─── 4. Qism yeyilishi: shu modelning o'z tarixidan ──────────────────────────

const WEAR = [
  { id: 'brakePads', name: 'Tormoz kolodkasi', match: isBrakePads, kw: KEYWORDS.brakePads, bad: "Kolodka tugasa disk/baraban yeyiladi va tormoz yo'li uzayadi — YTH xavfi." },
  { id: 'clutch', name: 'Stseplenie', match: isClutch, kw: KEYWORDS.clutch, bad: "Mashina yo'lda yurolmay qoladi, evakuator kerak bo'ladi." },
  { id: 'timing', name: 'GRM remeni', match: isTimingBelt, kw: KEYWORDS.timing, bad: "Remen uzilsa klapanlar egiladi — dvigatel ta'miri." },
  { id: 'battery', name: 'Akkumulyator', match: isBattery, kw: KEYWORDS.battery, bad: "Ertalab mashina o't olmay qoladi." },
]

export function wear(c: Ctx): DetectorResult {
  const out = empty()
  for (const g of WEAR) {
    // Almashtirish sanalari: qism NOMI bo'yicha (izohdagi so'z emas); 14 kun ichidagi yozuvlar — bitta ish
    const byV = new Map<string, MaintSnap[]>()
    for (const v of c.vehicles) {
      const ms: MaintSnap[] = []
      for (const m of c.maintByV.get(v.id) || []) {
        if (!m.parts.some(p => g.match(p.name))) continue
        if (ms.length && m.date.getTime() - ms[ms.length - 1].date.getTime() < 14 * DAY_MS) ms[ms.length - 1] = m
        else ms.push(m)
      }
      if (ms.length) byV.set(v.id, ms)
    }
    const pools = new Map<string, { done: number[]; running: number[] }>()
    const modelOf = (v: VehicleSnap) => `${v.brand}|${v.model}`.toLowerCase().trim()
    for (const v of c.vehicles) {
      const ms = byV.get(v.id)
      if (!ms) continue
      const p = pools.get(modelOf(v)) || { done: [], running: [] }
      for (let i = 1; i < ms.length; i++) p.done.push((ms[i].date.getTime() - ms[i - 1].date.getTime()) / DAY_MS)
      if (v.status === 'active') p.running.push(c.daysSince(ms[ms.length - 1].date))
      pools.set(modelOf(v), p)
    }
    for (const v of c.active) {
      const ms = byV.get(v.id)
      if (!ms) continue
      const last = ms[ms.length - 1]
      const key = `wear|${v.id}|${g.id}|${uzDay(last.date)}`
      out.live.push(key)
      const pool = pools.get(modelOf(v))!
      const life = lifespan(pool.done, pool.running)
      if (!life || isMoving(c, v.id) === false) continue
      const age = c.daysSince(last.date)
      if (age > life.median * 2) { out.stale++; continue }
      const n = Math.round(life.median - age)
      // Erta chegaraga hali 2 haftadan ko'p bor — bezovta qilinmaydi
      const near = age >= life.early - 14
      // Bu statistik taxmin, muddat emas: "shu hafta"ga ko'tarilmaydi, o'tib ketgan sana ham aytilmaydi
      const level = near ? 'month' as const : 'later' as const
      out.risks.push({
        key, kind: 'wear', ...own(v), level, dueAt: n > 0 ? inDays(c, n) : null, daysLeft: n > 0 ? n : null,
        title: `${g.name} tekshiriladigan vaqt keldi`,
        why: `Sizdagi ${modelName(v)} mashinalarida ${g.name.toLowerCase()} odatda ${range(life.early, life.median)} almashtirilgan. Bunda ${months(age)} bo'ldi (oxirgisi ${fmtDate(last.date)}).`,
        consequence: g.bad, todo: "Usta ko'rib chiqsin. Yaxshi bo'lsa — \"Kuzatilmasin\" deng.",
        confidence: 'guess',
        basis: `O'z tarixingizdagi ${life.events} ta almashtirish asosida; ularning ${life.hitPct}% i shu muddat atrofida bo'lgan. Bu — tekshirish uchun eslatma, qism yomon degani emas.`,
        evidence: maintEv(ms, `Shu mashinadagi almashtirishlar. Model bo'yicha ${life.events} ta oraliq hisobga olingan.`, g.kw),
        action: { label: "Ta'mirlar", path: '/maintenance' }, workshop: `${g.name} — ko'rik`,
        stock: stockOf(c, lastPart(ms, g.match)),
      })
    }
  }
  return out
}

// ─── 5. Shina ────────────────────────────────────────────────────────────────

export function tires(c: Ctx): DetectorResult {
  const out = empty()
  for (const v of c.active) {
    const groups = new Map<string, typeof c.s.tires>()
    for (const t of c.tiresByV.get(v.id) || []) {
      if (t.status !== 'installed' || t.installedMileageKm == null || !(t.standardMileageKm > 0)) continue
      const k = `${t.installedMileageKm}|${t.standardMileageKm}`
      groups.set(k, [...(groups.get(k) || []), t])
    }
    if (!groups.size) continue
    const rate = kmRate(c, v)
    for (const [k, ts] of groups) {
      const key = `tire|${v.id}|${k}`
      out.live.push(key)
      const used = v.mileage - ts[0].installedMileageKm!
      const norm = ts[0].standardMileageKm
      if (used < 0 || used > 500_000 || !rate || rate.perDay <= 1) continue
      if (used > norm * 1.5) { out.stale++; continue }
      const n = Math.floor((norm - used) / rate.perDay)
      if (n > 60) continue
      out.risks.push({
        // Norma oshgani hali yorilish degani emas — "shu hafta"ga ko'tarilmaydi
        key, kind: 'tire', ...own(v), level: n > 30 ? 'later' : 'month', dueAt: inDays(c, Math.max(0, n)), daysLeft: Math.max(0, n),
        title: n <= 0 ? `${ts.length} ta shina normasini o'tagan` : `${ts.length} ta shina normasi ${whenText(n)} tugaydi`,
        why: `${fmtNum(used)} km yurgan, norma ${fmtNum(norm)} km, kuniga ~${fmtNum(rate.perDay)} km.`,
        consequence: "Yeyilgan shina yo'lda yorilishi, ho'l yo'lda sirpanishi mumkin.",
        todo: `Protektorni o'lchang${n > 0 ? ', yangi komplektni rejalang' : ''}.`,
        confidence: 'strong', basis: "Yurgan km GPS/odometrdan, norma shina kartochkasidan. Haqiqiy holatni faqat o'lchov ko'rsatadi.",
        evidence: tireEv(ts, c.plate, `Joriy probeg ${fmtNum(v.mileage)} km.`),
        action: { label: 'Shinalar', path: '/tires' }, workshop: "Shina ko'rigi",
        hideWith: ts.map(t => `tires.over_norm|${v.id}|${t.id}`),
      })
    }
  }
  return out
}

// ─── 6. Dvigatel: bir nechta mustaqil erta belgi birga kelsa ─────────────────

/** Topilmalar oilalarga bo'linadi: bir oiladagi ikki belgi BITTA dalil (sarf normadan ham, o'rtachadan ham yuqori) */
const ENGINE_SIGNS: Array<{ family: string; label: string; rules: string[] }> = [
  { family: 'oil', label: "Moy muddati o'tgan", rules: ['service.oil_overdue_km', 'service.oil_overdue_days', 'engine.no_oil_after_overhaul'] },
  { family: 'burn', label: "Moy tez-tez qo'shilyapti", rules: ['engine.oil_topups'] },
  { family: 'fuel', label: "Yoqilg'i sarfi oshgan", rules: ['fuel.over_norm', 'fuel.above_own_avg'] },
  { family: 'overdue', label: "Dvigatel xizmati muddati o'tgan", rules: ['engine.next_service_passed'] },
  { family: 'repeat', label: "Dvigatel qayta ta'mirlangan", rules: ['engine.repeat_engine_repair', 'engine.repeated_overhaul'] },
]
const COOLANT = /(antifri|tosol|антифриз|тосол)/i

export function engine(c: Ctx, findings: FindingOut[]): DetectorResult {
  const out = empty()
  const byV = new Map<string, FindingOut[]>()
  for (const f of findings) if (f.vehicleId && !f.lowAccuracy) byV.set(f.vehicleId, [...(byV.get(f.vehicleId) || []), f])
  // Bunday ta'mir sizda qancha turgan — o'z yozuvlaringizdan
  const costs = c.s.engine.filter(e => ['overhaul', 'major_repair'].includes(e.type) && e.cost > 0).map(e => e.cost)
  for (const v of c.active) {
    const fs = byV.get(v.id) || []
    const signs: Array<{ label: string; text: string }> = []
    for (const s of ENGINE_SIGNS) {
      const hit = fs.find(f => [f.ruleKey, ...(f.mergedFrom || [])].some(k => s.rules.includes(k)))
      if (hit) signs.push({ label: s.label, text: hit.detail })
    }
    const cool = (c.maintByV.get(v.id) || []).filter(m => m.date >= c.ago(60) && COOLANT.test(maintText(m)))
    if (new Set(cool.map(m => uzDay(m.date))).size >= 2) signs.push({ label: 'Antifriz kamayyapti', text: `60 kunda ${cool.length} marta quyilgan: ${cool.map(m => fmtDate(m.date)).join(', ')}.` })
    if (signs.length < 2) continue
    const key = `engine|${v.id}`
    out.live.push(key)
    out.risks.push({
      key, kind: 'engine', ...own(v), level: signs.length >= 3 ? 'week' : 'month', dueAt: null, daysLeft: null,
      title: `Dvigatelda ${signs.length} ta erta belgi birga chiqdi`,
      why: `${signs.map(s => s.label).join(' + ')}. Bittasi tasodif bo'lishi mumkin, birga kelishi — tekshirishga sabab.`,
      consequence: `Katta dvigatel ta'miri${costs.length >= 3 ? `. Sizda bunday ta'mir o'rtacha ${fmtUzs(median(costs))} turgan` : ''}.`,
      todo: "Ustaga ko'rsating: moy sathi va rangi, kompressiya, tutun, oqish.",
      confidence: signs.length >= 3 ? 'strong' : 'guess',
      basis: "Mustaqil belgilar birga kelgani uchun ko'tarildi. Aniq tashxisni faqat usta qo'yadi.",
      evidence: table(['Belgi', 'Dalil'], signs.map(s => [s.label, s.text])),
      action: { label: 'Dvigatel yozuvlari', path: '/engine-monitor' }, workshop: "Dvigatel ko'rigi",
    })
  }
  return out
}

/** Dvigatel yozuvidagi keyingi xizmat km'i */
export function engineService(c: Ctx): DetectorResult {
  const out = empty()
  for (const v of c.active) {
    const recs = c.engineByV.get(v.id) || []
    const last = recs[recs.length - 1]
    if (!last?.nextServiceMileage) continue
    const key = `engserv|${v.id}|${last.id}`
    out.live.push(key)
    const rate = kmRate(c, v)
    const left = last.nextServiceMileage - c.humanKm(v.id)
    if (left <= 0) continue // o'tib ketgani — "Savollar"da va dvigatel belgilarida
    if (!rate || rate.perDay <= 1) continue
    const n = Math.floor(left / rate.perDay)
    if (n > 60) continue
    out.risks.push({
      key, kind: 'service', ...own(v), level: levelOf(n), dueAt: inDays(c, n), daysLeft: n,
      title: `Dvigatel xizmati ${whenText(n)} keladi`,
      why: `Keyingi xizmat ${fmtNum(last.nextServiceMileage)} km da, ~${fmtNum(left)} km qoldi, kuniga ~${fmtNum(rate.perDay)} km.`,
      consequence: "Ta'mirdan keyingi nazorat o'tkazib yuborilsa, dvigatel qayta buzilishi mumkin.", todo: "Ko'rikni rejalang.",
      confidence: 'strong', basis: "Oxirgi yozilgan probeg asosida — probeg eski bo'lsa sana oldinroq kelishi mumkin.",
      evidence: engineEv(recs), action: { label: 'Dvigatel yozuvlari', path: '/engine-monitor' }, workshop: 'Dvigatel xizmati',
    })
  }
  return out
}

// ─── 7. Ombor: qism qaysi kuni tugaydi ───────────────────────────────────────

export function stock(c: Ctx): DetectorResult {
  const out = empty()
  const uses = new Map<string, MaintSnap[]>()
  const qtys = new Map<string, number>()
  for (const m of c.s.maintenance) {
    if (m.date < c.ago(90) || m.date > c.now) continue
    for (const p of m.parts) {
      if (!p.sparePartId || !p.warehouseId) continue
      const k = `${p.sparePartId}|${p.warehouseId}`
      uses.set(k, [...(uses.get(k) || []), m]); qtys.set(k, (qtys.get(k) || 0) + p.qty)
    }
  }
  for (const i of c.s.inventory) {
    const k = `${i.partId}|${i.warehouseId}`
    const key = `stock|${k}|${i.lastArrival ? uzDay(i.lastArrival) : ''}`
    out.live.push(key)
    const ms = uses.get(k) || []
    const days = new Set(ms.map(m => uzDay(m.date))).size
    // Kam ishlatiladigan qismning "sur'ati" yo'q — prognoz qilinmaydi
    if (days < 3) continue
    const perDay = qtys.get(k)! / 90
    const n = i.qty <= 0 ? 0 : Math.floor(i.qty / perDay)
    if (n > 30) continue
    out.risks.push({
      key, kind: 'stock', vehicleId: null, plate: null, branchId: null, level: levelOf(n), dueAt: inDays(c, n), daysLeft: n,
      title: i.qty <= 0 ? `${i.partName} tugagan (${i.warehouseName})` : `${i.partName} ${whenText(n)} tugaydi (${i.warehouseName})`,
      why: `Qoldiq ${fmtNum(i.qty)} ta, oxirgi 90 kunda ${fmtNum(qtys.get(k)!)} ta ishlatilgan (oyiga ~${fmtNum(perDay * 30, 1)} ta).`,
      consequence: 'Kerak kuni qism topilmasa mashina turib qoladi.',
      todo: `Buyurtma bering: bir oyga ~${fmtNum(Math.max(1, Math.ceil(perDay * 30)))} ta.`,
      confidence: 'strong', basis: "Oxirgi 90 kunlik sarf sur'ati davom etsa — shu sana.",
      evidence: maintEv(ms, 'Shu qism ishlatilgan ta\'mirlar (90 kun).'),
      action: { label: 'Ombor', path: '/inventory' }, hideWith: [`warehouse.low_stock||${k}`],
    })
  }
  return out
}

// ─── 8. Kafolat va GPS ulanishi ──────────────────────────────────────────────

export function warranties(c: Ctx): DetectorResult {
  const out = empty()
  for (const w of c.s.warranties) {
    if (w.status === 'claimed') continue
    const key = `warranty|${w.id}`
    out.live.push(key)
    const v = w.vehicleId ? c.vehicle.get(w.vehicleId) : undefined
    const n = daysTo(c, w.endDate)
    if (!v || v.status !== 'active' || n < 0 || n > 30) continue
    out.risks.push({
      key, kind: 'warranty', ...own(v), level: 'month', dueAt: w.endDate, daysLeft: n,
      title: `"${w.partName}" kafolati ${whenText(n)} tugaydi`,
      why: `Kafolat ${fmtDate(w.endDate)} gacha.`, consequence: "Keyin buzilsa ta'mir o'z hisobingizdan bo'ladi.",
      todo: "Hozir tekshirtiring — nuqson bo'lsa kafolat bo'yicha almashtiriladi.",
      confidence: 'fact', basis: 'Kafolat sanasi tizimda yozilgan.',
      evidence: table(['Qism', 'Boshlanish', 'Tugash'], [[w.partName, fmtDate(w.startDate), fmtDate(w.endDate)]]),
      action: { label: 'Kafolatlar', path: '/warranties' }, workshop: `${w.partName} — kafolat ko'rigi`,
      hideWith: [`documents.warranty_soon|${v.id}|${w.id}`],
    })
  }
  return out
}

export function gps(c: Ctx): DetectorResult {
  const out = empty()
  const t = c.s.org.gpsTokenExpiresAt
  if (!c.s.org.gpsConnected || !t) return out
  const key = `gps|${uzDay(t)}`
  out.live.push(key)
  const n = daysTo(c, t)
  if (n > 30 || n < -60) return out
  out.risks.push({
    key, kind: 'gps', vehicleId: null, plate: null, branchId: null, level: levelOf(n), dueAt: t, daysLeft: n,
    title: n < 0 ? 'GPS ulanishi muddati tugagan' : `GPS ulanishi ${whenText(n)} uziladi`,
    why: `Wialon kaliti ${fmtDate(t)} gacha amal qiladi.`, consequence: "Km, sarf va barcha prognozlar to'xtaydi.",
    todo: 'Kalitni yangilang.', confidence: 'fact', basis: 'Kalit muddati GPS tizimidan olingan.',
    evidence: table(['Kalit muddati'], [[fmtDate(t)]]), action: { label: "GPS bo'limi", path: '/gps' },
    hideWith: ['gps.connection_error||token'],
  })
  return out
}

/**
 * Jurnal uchun: sikl HAQIQATAN yangilanganmi va qachon (moy almashtirilgan sana, yangi hujjat...).
 * null — yozuv o'chirilgan yoki interval tahrirlangan, ya'ni bajarilgani noma'lum (yutuq deb sanalmaydi).
 */
export function renewedAt(c: Ctx, row: { key: string; kind: string; vehicleId: string | null; dueAt: Date | null; firstSeenAt: Date }): Date | null {
  const since = new Date(row.firstSeenAt.getTime() - 14 * DAY_MS)
  const after = (d: Date | null | undefined) => (d && d >= since ? d : null)
  const v = row.vehicleId ? c.vehicle.get(row.vehicleId) : undefined
  if (row.kind === 'stock' || row.kind === 'gps') return c.now
  if (!v) return null
  const [prefix, , part] = row.key.split('|')
  if (prefix === 'service') return after(c.intervalsByV.get(v.id)?.get(part)?.lastServiceDate)
  if (prefix === 'engserv') return after((c.engineByV.get(v.id) || []).slice(-1)[0]?.date)
  if (prefix === 'doc') {
    const exp = part === 'insurance' ? v.insuranceExpiry : v.techInspectionExpiry
    return exp && row.dueAt && exp > row.dueAt ? c.now : null
  }
  if (prefix === 'wear') {
    const g = WEAR.find(x => x.id === part)
    return after((c.maintByV.get(v.id) || []).filter(m => g && m.parts.some(p => g.match(p.name))).slice(-1)[0]?.date)
  }
  if (prefix === 'safety') return after((c.maintByV.get(v.id) || []).slice(-1)[0]?.date) || after((c.inspByV.get(v.id) || [])[0]?.date)
  return c.now
}

/** Jurnal uchun: shu sanadan keyin katta dvigatel voqeasi bo'lganmi */
export function engineEventAfter(c: Ctx, vid: string, from: Date): boolean {
  return (c.engineByV.get(vid) || []).some(e => e.date >= from && ['overhaul', 'major_repair'].includes(e.type))
    || (c.maintByV.get(vid) || []).some(m => m.date >= from && m.parts.some(p => isEnginePart(p.name)))
}
