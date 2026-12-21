// EkoHisob AI agent — vositalar va agent sikli testlari (soxta model + soxta API).

import { runAgent } from './agent'
import { FakeEkoApi } from './fakeApi'
import { callTool, say, ScriptedModel } from './model/scripted'
import { READ_TOOLS } from './policy'
import { describeProposal } from './proposals'
import { buildSystemPrompt } from './prompt'
import { AI_MAX_PAYMENT, runTool } from './tools'
import type { AgentUser } from './types'

const NOW = new Date('2026-12-21T07:00:00Z')
const inspector = (districts = [{ id: 'd-chust', name: 'Chust tumani' }]): AgentUser =>
  ({ id: 'u1', fullName: 'Aziz Inspektor', role: 'inspector', orgId: 'org1', districts })
const supervisor = (): AgentUser => ({ ...inspector(), id: 'u2', role: 'supervisor' })

const ctx = (user: AgentUser, api = new FakeEkoApi(['d-chust'])) => ({ user, api, now: NOW })
const parse = (o: { content: string }) => JSON.parse(o.content)

describe("tools: mijoz qo'shish", () => {
  const create = (args: Record<string, unknown>, c = ctx(inspector())) =>
    runTool(c, { id: '1', name: 'propose_create_entity', args })

  it("STIR bo'lmasa taklif YARATILMAYDI", async () => {
    const r = await create({ name: 'Yangi MChJ' })
    expect(r.isError).toBe(true)
    expect(r.proposal).toBeUndefined()
    expect(parse(r).error).toMatch(/STIR majburiy/)
  })

  it("noto'g'ri STIR (9 xona emas) rad etiladi", async () => {
    expect((await create({ name: 'Yangi MChJ', stir: '12345' })).isError).toBe(true)
    expect((await create({ name: 'Yangi MChJ', stir: '1234567890' })).isError).toBe(true)
  })

  it('takroriy STIR bilan taklif ochilmaydi', async () => {
    const r = await create({ name: 'Boshqa nom', stir: '200100100' })
    expect(r.proposal).toBeUndefined()
    expect(parse(r).error).toMatch(/allaqachon bor/)
  })

  it("to'g'ri ma'lumot: taklif tuziladi, bitta tuman avtomatik, tarif → monthly_fixed", async () => {
    const r = await create({ name: '  Bahor   MChJ ', stir: '555 666 777', monthly_fee: 150000, phone: '+998901234567' })
    expect(r.isError).toBe(false)
    expect(r.proposal).toMatchObject({
      action: 'create_entity',
      args: { name: 'Bahor MChJ', stir: '555666777', districtId: 'd-chust', monthlyFee: 150000, billingMode: 'monthly_fixed', entityType: 'legal' },
    })
  })

  it("bir nechta tumanda tuman so'raladi; noma'lum tuman rad etiladi", async () => {
    const two = [{ id: 'd-chust', name: 'Chust tumani' }, { id: 'd-pop', name: 'Pop tumani' }]
    const c = ctx(inspector(two), new FakeEkoApi(['d-chust', 'd-pop']))
    const noDistrict = await create({ name: 'X MChJ', stir: '555666777' }, c)
    expect(noDistrict.proposal).toBeUndefined()
    expect(parse(noDistrict).error).toMatch(/Tumanni so'rang/)
    const ok = await create({ name: 'X MChJ', stir: '555666777', district: 'pop' }, c)
    expect(ok.proposal).toMatchObject({ args: { districtId: 'd-pop' } })
    expect((await create({ name: 'X MChJ', stir: '555666777', district: 'Toshkent' }, c)).isError).toBe(true)
  })

  it("tuman biriktirilmagan inspektor mijoz qo'sha olmaydi", async () => {
    const r = await create({ name: 'X MChJ', stir: '555666777' }, ctx(inspector([]), new FakeEkoApi([])))
    expect(r.proposal).toBeUndefined()
    expect(parse(r).error).toMatch(/tuman biriktirilmagan/)
  })

  it("manfiy / kasr / juda katta tarif rad etiladi", async () => {
    for (const bad of [-5, 1.5, 999_999_999_999, "ko'p"]) {
      expect((await create({ name: 'X MChJ', stir: '555666777', monthly_fee: bad })).isError).toBe(true)
    }
  })
})

describe("tools: to'lov", () => {
  const pay = (args: Record<string, unknown>, c = ctx(inspector())) =>
    runTool(c, { id: '1', name: 'propose_record_payment', args })

  it("to'g'ri to'lov → taklif, hozirgi qarz bilan", async () => {
    const r = await pay({ entity_id: 'e-baraka', month: '2026-11', amount: 200000 })
    expect(r.proposal).toMatchObject({ action: 'record_payment', args: { entityId: 'e-baraka', month: '2026-11', amount: 200000, method: 'cash' } })
    expect(describeProposal(r.proposal!).lines).toContainEqual(['Hozirgi qarz', "400 000 so'm"])
  })

  it("boshqa tumandagi mijozga to'lov yozib bo'lmaydi (hudud)", async () => {
    const r = await pay({ entity_id: 'e-nur', month: '2026-11', amount: 100000 })
    expect(r.proposal).toBeUndefined()
    expect(r.isError).toBe(true)
  })

  it("noto'g'ri oy / kelajak oy / noto'g'ri summa / usul rad etiladi", async () => {
    expect((await pay({ entity_id: 'e-baraka', month: '2026-13', amount: 1000 })).isError).toBe(true)
    expect((await pay({ entity_id: 'e-baraka', month: 'noyabr', amount: 1000 })).isError).toBe(true)
    expect((await pay({ entity_id: 'e-baraka', month: '2027-06', amount: 1000 })).isError).toBe(true)
    for (const amount of [0, -1, 1.5, "ko'p", AI_MAX_PAYMENT + 1]) {
      expect((await pay({ entity_id: 'e-baraka', month: '2026-11', amount })).isError).toBe(true)
    }
    expect((await pay({ entity_id: 'e-baraka', month: '2026-11', amount: 1000, method: 'bitcoin' })).isError).toBe(true)
  })

  it("nofaol mijozga to'lov yo'q; id o'ylab topilgan bo'lsa — topilmadi", async () => {
    const pop = ctx(inspector([{ id: 'd-pop', name: 'Pop' }]), new FakeEkoApi(['d-pop']))
    expect((await pay({ entity_id: 'e-oq', month: '2026-11', amount: 1000 }, pop)).isError).toBe(true)
    expect((await pay({ entity_id: 'e-yoq', month: '2026-11', amount: 1000 })).isError).toBe(true)
  })

  it("ogohlantirishlar: avans, qarz yo'q, juda katta summa", async () => {
    const adv = await pay({ entity_id: 'e-baraka', month: '2027-01', amount: 200000 })
    expect(adv.proposal && describeProposal(adv.proposal).warnings.join()).toMatch(/oldindan/)
    const big = await pay({ entity_id: 'e-baraka', month: '2026-11', amount: 200000 * 13 })
    expect(big.proposal && describeProposal(big.proposal).warnings.join()).toMatch(/12 baravar/)
    const noDebt = await pay({ entity_id: 'e-baraka2', month: '2026-11', amount: 500000 })
    expect(noDebt.proposal && describeProposal(noDebt.proposal).warnings.join()).toMatch(/qarz ko'rinmayapti/)
  })
})

describe("tools: boshliq va o'qish", () => {
  it("boshliq yozish vositasini chaqira olmaydi (model chaqirsa ham)", async () => {
    const r = await runTool(ctx(supervisor()), {
      id: '1', name: 'propose_record_payment', args: { entity_id: 'e-baraka', month: '2026-11', amount: 1000 },
    })
    expect(r.isError).toBe(true)
    expect(r.proposal).toBeUndefined()
    expect(parse(r).error).toMatch(/faqat ko'radi/)
  })

  it("mavjud bo'lmagan (o'chirish/bekor/tarif) vositalari chaqirilsa — rad", async () => {
    for (const name of ['delete_entity', 'cancel_payment', 'update_tariff']) {
      const r = await runTool(ctx(inspector()), { id: '1', name, args: {} })
      expect(r.isError).toBe(true)
    }
  })

  it('qidiruv natijasida telefon/manzil modelga yuborilmaydi', async () => {
    const api = new FakeEkoApi(['d-chust'])
    api.entities[0].phone = '+998901112233'
    api.entities[0].address = "Maxfiy ko'cha 1"
    const r = await runTool({ user: inspector(), api, now: NOW }, { id: '1', name: 'search_entities', args: { query: 'baraka' } })
    expect(r.content).not.toMatch(/998901112233|Maxfiy/)
    expect(parse(r).count).toBe(2)
  })

  it("qarzdorlar: faqat o'z hududi", async () => {
    const r = await runTool(ctx(inspector()), { id: '1', name: 'list_debtors', args: { limit: 5 } })
    const names = parse(r).royxat.map((x: any) => x.nom)
    expect(names).toEqual(["Baraka do'koni", 'Sharq Yulduzi MChJ'])
    expect(names).not.toContain('Nur Plast MChJ')
  })
})

describe('agent', () => {
  it("'Baraka do'koni, 200 ming, noyabr' → qidiradi → to'lov taklifi; hech narsa yozilmaydi", async () => {
    const api = new FakeEkoApi(['d-chust'])
    const model = new ScriptedModel([
      callTool('search_entities', { query: "Baraka do'koni" }),
      callTool('propose_record_payment', { entity_id: 'e-baraka', month: '2026-11', amount: 200000 }),
    ])
    const r = await runAgent({ model, user: inspector(), api, text: "Baraka do'koni, oyiga 200 ming, noyabrni to'ladi", now: NOW })
    expect(r.proposals).toHaveLength(1)
    expect(r.proposals[0]).toMatchObject({ action: 'record_payment', args: { amount: 200000, month: '2026-11' } })
    expect(r.trace.map(t => t.tool)).toEqual(['search_entities', 'propose_record_payment'])
    expect(api.payments).toHaveLength(0)
    expect(api.created).toHaveLength(0)
    expect(model.calls[0].system).toContain('2026-12-21')
  })

  it('yetishmagan STIR: model savol beradi, taklif yoq', async () => {
    const model = new ScriptedModel([say('Yangi mijozning STIR raqamini ayting (9 xonali).')])
    const r = await runAgent({ model, user: inspector(), api: new FakeEkoApi(['d-chust']), text: 'Yangi mijoz Bahor MChJ, oyiga 100 ming', now: NOW })
    expect(r.proposals).toHaveLength(0)
    expect(r.reply).toMatch(/STIR/)
  })

  it("STIR yo'q bo'lsa model baribir taklif qilishga urinsa — kod rad etadi, model so'raydi", async () => {
    const model = new ScriptedModel([
      callTool('propose_create_entity', { name: 'Bahor MChJ', monthly_fee: 100000 }),
      say('STIR kerak. Ayting, iltimos.'),
    ])
    const r = await runAgent({ model, user: inspector(), api: new FakeEkoApi(['d-chust']), text: "Bahor MChJ qo'sh", now: NOW })
    expect(r.proposals).toHaveLength(0)
    expect(r.trace[0]).toMatchObject({ tool: 'propose_create_entity', isError: true })
    expect(r.reply).toMatch(/STIR/)
  })

  it("boshliq uchun yozish vositalari modelga berilmaydi", async () => {
    const model = new ScriptedModel([say("Siz faqat ko'rishingiz mumkin.")])
    await runAgent({ model, user: supervisor(), api: new FakeEkoApi(['d-chust']), text: "to'lov yoz", now: NOW })
    expect(model.calls[0].tools.map(t => t.name).sort()).toEqual([...READ_TOOLS].sort())
    expect(model.calls[0].system).toMatch(/BOSHLIQ/)
  })

  it("cheksiz vosita sikli MAX_STEPS bilan to'xtaydi", async () => {
    const model = new ScriptedModel([callTool('list_districts', {})])
    const r = await runAgent({ model, user: inspector(), api: new FakeEkoApi(['d-chust']), text: 'salom', now: NOW })
    expect(r.steps).toBe(6)
    expect(r.reply).toMatch(/Tushunolmadim/)
  })

  it('model rad etsa (refusal) — xavfsiz javob', async () => {
    const model = new ScriptedModel([{ text: '', toolCalls: [], stopReason: 'refused' }])
    const r = await runAgent({ model, user: inspector(), api: new FakeEkoApi(['d-chust']), text: 'x', now: NOW })
    expect(r.reply).toMatch(/javob bera olmayman/)
  })

  it("bir xabarda 3 tadan ko'p taklif qilinmaydi", async () => {
    const calls = [1, 2, 3, 4].map(i => ({
      id: `c${i}`, name: 'propose_record_payment', args: { entity_id: 'e-baraka', month: '2026-11', amount: 1000 * i },
    }))
    const model = new ScriptedModel([{ text: '', toolCalls: calls, stopReason: 'tool_use' }])
    const r = await runAgent({ model, user: inspector(), api: new FakeEkoApi(['d-chust']), text: 'x', now: NOW })
    expect(r.proposals).toHaveLength(3)
  })

  it("tizim ko'rsatmasida o'chirish taqiqi va sana bor", () => {
    const p = buildSystemPrompt(inspector(), NOW)
    expect(p).toMatch(/o'chirish/)
    expect(p).toContain('2026-12')
  })
})
