// EkoHisob AI agent — vositalar (tools): ta'riflar va bajarilishi.
//
// O'qish vositalari ma'lumot qaytaradi. Yozish vositalari ("propose_*") hech narsa YOZMAYDI —
// faqat tekshirilgan TAKLIF yaratadi; yozuvni inspektorning "Tasdiqlash" tugmasi bajaradi.
// Hamma tekshiruv (STIR majburiy, takror STIR, oy, summa) shu yerda KOD bilan; modelga ishonilmaydi.
//
// Modelga ketadigan ma'lumot minimal: telefon va manzil qidiruv natijasida YUBORILMAYDI.

import { addMonths } from '../lib/months'
import { currentMonthUz, isValidMonth } from '../lib/uzt'
import { cleanStir, isValidStir } from '../lib/soliqNormalize'
import { parsePaymentMethod } from '../lib/money'
import { EkoApi, EkoApiError } from './ekoApi'
import { isToolAllowed } from './policy'
import { ProposalDraft } from './proposals'
import { cleanLine, cleanPhone, fmtSom, matchByName, toIntAmount } from './text'
import type { AgentUser, ToolCall, ToolDef } from './types'

/** AI uchun bir to'lovning yuqori chegarasi (API'ning o'zida 500 mln; bu qo'shimcha, qattiqroq qatlam). */
export const AI_MAX_PAYMENT = 100_000_000
export const AI_MAX_MONTHLY_FEE = 50_000_000

export const TOOL_DEFS: ToolDef[] = [
  {
    name: 'search_entities',
    description:
      "Mijozlarni nomi yoki STIR bo'yicha qidiradi (faqat foydalanuvchining o'z hududida). "
      + "Har bir natijada id, nom, STIR, tuman, oylik tarif, joriy qarz va to'lanmagan oylar bor. "
      + "To'lov yozishdan oldin mijozning id'sini shu vosita bilan oling.",
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', description: 'Mijoz nomi (qismi) yoki 9 xonali STIR' } },
      required: ['query'],
    },
  },
  {
    name: 'list_debtors',
    description: "Eng katta qarzdorlar ro'yxati (qarz kamayish tartibida) va umumiy qarz. Tuman nomi ixtiyoriy.",
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: "Nechta qarzdor (1–15, standart 10)" },
        district: { type: 'string', description: 'Tuman nomi (ixtiyoriy)' },
      },
    },
  },
  {
    name: 'list_districts',
    description: "Foydalanuvchi ko'ra oladigan tumanlar ro'yxati.",
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'propose_create_entity',
    description:
      "Yangi yuridik mijoz qo'shishni TASDIQQA taklif qiladi (o'zi yozmaydi). STIR MAJBURIY — "
      + "foydalanuvchi aytmagan bo'lsa, vositani chaqirmang, STIR'ni so'rang. Takroriy STIR rad etiladi.",
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Tashkilot nomi' },
        stir: { type: 'string', description: '9 xonali STIR (INN)' },
        district: { type: 'string', description: "Tuman nomi (foydalanuvchida bitta tuman bo'lsa shart emas)" },
        address: { type: 'string', description: 'Manzil (ixtiyoriy)' },
        phone: { type: 'string', description: 'Telefon (ixtiyoriy)' },
        monthly_fee: { type: 'integer', description: "Oylik tarif, so'mda (masalan 200 ming = 200000)" },
      },
      required: ['name', 'stir'],
    },
  },
  {
    name: 'propose_record_payment',
    description:
      "Mijozning to'lovini qayd etishni TASDIQQA taklif qiladi (o'zi yozmaydi). entity_id — search_entities "
      + "natijasidagi id. Summa so'mda butun son, oy YYYY-MM.",
    inputSchema: {
      type: 'object',
      properties: {
        entity_id: { type: 'string', description: "search_entities natijasidagi mijoz id'si" },
        month: { type: 'string', description: 'Qaysi oy uchun, YYYY-MM (masalan 2026-11)' },
        amount: { type: 'integer', description: "Summa, so'mda butun son (200 ming = 200000)" },
        method: { type: 'string', enum: ['cash', 'card', 'transfer', 'online'], description: "To'lov usuli (standart cash)" },
      },
      required: ['entity_id', 'month', 'amount'],
    },
  },
]

export function toolsForRole(role: string): ToolDef[] {
  return TOOL_DEFS.filter(t => isToolAllowed(role, t.name))
}

export interface ToolContext {
  user: AgentUser
  api: EkoApi
  now: Date
}

export interface ToolOutcome {
  /** modelga qaytadigan matn (JSON) */
  content: string
  isError: boolean
  /** faqat propose_* muvaffaqiyatli bo'lsa */
  proposal?: ProposalDraft
}

const ok = (data: unknown): ToolOutcome => ({ content: JSON.stringify(data), isError: false })
const fail = (message: string): ToolOutcome => ({ content: JSON.stringify({ error: message }), isError: true })

function str(v: unknown): string { return typeof v === 'string' ? v : '' }

export async function runTool(ctx: ToolContext, call: ToolCall): Promise<ToolOutcome> {
  // Ruxsat — model ro'yxatda bo'lmagan vositani "o'ylab topib" chaqirsa ham o'tmaydi.
  if (!isToolAllowed(ctx.user.role, call.name)) {
    return fail(ctx.user.role === 'supervisor'
      ? "Boshliq (nazoratchi) faqat ko'radi — yozish mumkin emas."
      : `"${call.name}" degan vosita yo'q.`)
  }
  try {
    switch (call.name) {
      case 'search_entities': return await searchEntities(ctx, call.args)
      case 'list_debtors': return await listDebtors(ctx, call.args)
      case 'list_districts': return ok(await ctx.api.listDistricts())
      case 'propose_create_entity': return await proposeCreate(ctx, call.args)
      case 'propose_record_payment': return await proposePayment(ctx, call.args)
      default: return fail(`"${call.name}" degan vosita yo'q.`)
    }
  } catch (e) {
    if (e instanceof EkoApiError) {
      if (e.status === 404 || e.status === 403) return fail("Topilmadi yoki sizning hududingizda emas.")
      return fail(e.message)
    }
    return fail('Vosita bajarilmadi.')
  }
}

async function searchEntities(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const q = cleanLine(args.query, 100)
  if (!q || q.length < 2) return fail("Qidiruv so'zi kamida 2 belgi bo'lsin.")
  const list = await ctx.api.searchEntities(q, 8)
  return ok({
    count: list.length,
    entities: list.map(e => ({
      id: e.id, nom: e.name, stir: e.stir, tuman: e.districtName, holat: e.status,
      oylikTarif: e.monthlyFee, qarz: e.debtAmount, qarzOylari: e.unpaidMonths, avans: e.advance,
    })),
  })
}

async function listDebtors(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const n = toIntAmount(args.limit) ?? 10
  const limit = Math.min(Math.max(n, 1), 15)
  let districtId: string | undefined
  const dq = cleanLine(args.district, 100)
  if (dq) {
    const districts = await ctx.api.listDistricts()
    const m = matchByName(districts, dq)
    if (m.kind === 'one') districtId = m.item.id
    else return fail(
      m.kind === 'many'
        ? `Tuman aniq emas: ${m.items.map(i => i.name).join(', ')}`
        : `Bunday tuman topilmadi. Mavjud: ${districts.map(i => i.name).join(', ')}`,
    )
  }
  const r = await ctx.api.listDebtors(limit, districtId)
  return ok({
    oy: r.month, jamiQarzdorlar: r.totalDebtors, jamiQarz: r.totalDebtAmount,
    royxat: r.top.map(d => ({ id: d.id, nom: d.name, mahalla: d.mahallaName, qarz: d.debtAmount, qarzOylari: d.unpaidMonths })),
  })
}

async function proposeCreate(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const name = cleanLine(args.name, 200)
  if (!name || name.length < 2) return fail('Tashkilot nomi kerak.')

  const stir = cleanStir(args.stir)
  if (!stir) return fail("STIR majburiy. Foydalanuvchidan 9 xonali STIR'ni so'rang.")
  if (!isValidStir(stir)) return fail("STIR 9 ta raqamdan iborat bo'lishi kerak. To'g'ri STIR'ni so'rang.")

  // Takror STIR — taklif bosqichidayoq. (Boshqa tumandagi takrorni ijro paytida API o'zi 409 bilan to'xtatadi.)
  const found = await ctx.api.searchEntities(stir, 5)
  const dup = found.find(e => e.stir === stir)
  if (dup) return fail(`Bu STIR bilan mijoz allaqachon bor: "${dup.name}" (id ${dup.id}). Yangi ochilmaydi.`)

  const districts = await ctx.api.listDistricts()
  if (districts.length === 0) return fail("Sizga tuman biriktirilmagan — mijoz qo'sha olmaysiz.")
  let district = districts.length === 1 ? districts[0] : null
  const dq = cleanLine(args.district, 100)
  if (dq) {
    const m = matchByName(districts, dq)
    if (m.kind === 'one') district = m.item
    else return fail(m.kind === 'many'
      ? `Tuman aniq emas: ${m.items.map(i => i.name).join(', ')}. Qaysi biri?`
      : `Bunday tuman yo'q. Mavjud tumanlar: ${districts.map(i => i.name).join(', ')}`)
  }
  if (!district) return fail(`Tumanni so'rang. Mavjud tumanlar: ${districts.map(i => i.name).join(', ')}`)

  let monthlyFee = 0
  if (args.monthly_fee !== undefined && args.monthly_fee !== null && args.monthly_fee !== '') {
    const f = toIntAmount(args.monthly_fee)
    if (f === null || f > AI_MAX_MONTHLY_FEE) return fail(`Oylik tarif noto'g'ri (0 dan ${fmtSom(AI_MAX_MONTHLY_FEE)} gacha butun son).`)
    monthlyFee = f
  }

  let phone: string | undefined
  if (args.phone !== undefined && args.phone !== null && args.phone !== '') {
    const p = cleanPhone(args.phone)
    if (!p) return fail("Telefon raqami noto'g'ri. To'g'risini so'rang yoki qoldiring.")
    phone = p
  }
  const address = cleanLine(args.address, 300) ?? undefined

  const draft: ProposalDraft = {
    action: 'create_entity',
    args: {
      name, stir, districtId: district.id,
      ...(address ? { address } : {}),
      ...(phone ? { phone } : {}),
      ...(monthlyFee > 0 ? { monthlyFee, billingMode: 'monthly_fixed' as const } : {}),
      entityType: 'legal',
    },
    display: { districtName: district.name },
  }
  return { content: JSON.stringify({ ok: true, holat: 'tasdiq kutilmoqda' }), isError: false, proposal: draft }
}

async function proposePayment(ctx: ToolContext, args: Record<string, unknown>): Promise<ToolOutcome> {
  const entityId = str(args.entity_id).trim()
  if (!entityId || entityId.length > 60) return fail("Mijoz id'si kerak — avval search_entities bilan toping.")

  const month = str(args.month).trim()
  if (!isValidMonth(month)) return fail('Oy formati YYYY-MM bo\'lishi kerak (masalan 2026-11).')
  const cur = currentMonthUz(ctx.now)
  if (month > addMonths(cur, 1)) return fail("Kelajakdagi oyga to'lov yozib bo'lmaydi.")

  const amount = toIntAmount(args.amount)
  if (amount === null || amount <= 0) return fail("Summa musbat butun son bo'lsin (so'mda).")
  if (amount > AI_MAX_PAYMENT) return fail(`Summa juda katta (${fmtSom(amount)}). Raqamni tekshiring — nol ko'p bo'lib ketmaganmi?`)

  const method = parsePaymentMethod(args.method)
  if (method === null) return fail("To'lov usuli: cash | card | transfer | online.")

  // Mijoz API orqali olinadi: org va tuman cheklovi shu yerda ham ishlaydi
  const e = await ctx.api.getEntity(entityId)
  if (e.status !== 'active') return fail(`Mijoz faol emas (holat: ${e.status}) — to'lov qabul qilinmaydi.`)

  const warnings: string[] = []
  if (month > cur) warnings.push("Kelgusi oy uchun oldindan to'lov.")
  if (e.debtAmount <= 0 && month <= cur) warnings.push("Mijozda qarz ko'rinmayapti — summa avans bo'lib qolishi mumkin.")
  if (e.monthlyFee > 0 && amount > e.monthlyFee * 12) warnings.push("Summa oylik tarifdan 12 baravardan ko'p — tekshiring.")

  const draft: ProposalDraft = {
    action: 'record_payment',
    args: { entityId: e.id, month, amount, method },
    display: { entityName: e.name, stir: e.stir, monthlyFee: e.monthlyFee, debtAmount: e.debtAmount, warnings },
  }
  return { content: JSON.stringify({ ok: true, holat: 'tasdiq kutilmoqda' }), isError: false, proposal: draft }
}
