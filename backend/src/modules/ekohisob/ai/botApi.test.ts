// EkoHisob AI bot — tasdiqlash oqimi, HTTP API klienti va model adapterlari testlari.

import { MemoryAiLogRepo, PROPOSAL_TTL_MS } from './aiLog'
import { AiBotCore, MAX_TEXT_LEN, MSG, Resolved } from './botCore'
import { EkoApiError, HttpEkoApi } from './ekoApi'
import { FakeEkoApi } from './fakeApi'
import { AnthropicModel, toAnthropicMessages } from './model/anthropic'
import { GeminiModel, toGeminiContents } from './model/gemini'
import { callTool, say, ScriptedModel } from './model/scripted'
import { executeProposal } from './proposals'
import { runTool, TOOL_DEFS } from './tools'
import type { AgentUser } from './types'

const NOW = new Date('2026-12-21T07:00:00Z')
const inspector = (): AgentUser =>
  ({ id: 'u1', fullName: 'Aziz Inspektor', role: 'inspector', orgId: 'org1', districts: [{ id: 'd-chust', name: 'Chust tumani' }] })

function makeBot(opts: { user?: AgentUser; api?: FakeEkoApi; model?: ScriptedModel; now?: () => Date } = {}) {
  const api = opts.api ?? new FakeEkoApi(['d-chust'])
  const clock = opts.now ?? (() => NOW)
  const repo = new MemoryAiLogRepo(clock)
  const model = opts.model ?? new ScriptedModel([
    callTool('propose_record_payment', { entity_id: 'e-baraka', month: '2026-11', amount: 200000 }),
  ])
  const users: Record<string, AgentUser | undefined> = {
    '100': opts.user ?? inspector(),
    '200': { ...inspector(), id: 'u-other', fullName: 'Boshqa' },
  }
  const resolve = async (chatId: string): Promise<Resolved> => {
    const user = users[chatId]
    return user ? { ok: true, user, api } : { ok: false, reason: 'unlinked' }
  }
  const core = new AiBotCore({ repo, model, resolve, now: clock })
  return { core, repo, api, model }
}

describe('bot: tasdiqlash oqimi', () => {
  it("xabar → kartochka + proposalId; tasdiqlashdan OLDIN hech narsa yozilmaydi", async () => {
    const { core, api, repo } = makeBot()
    const out = await core.handleText('100', "Baraka do'koni 200 ming noyabr")
    expect(out).toHaveLength(1)
    expect(out[0].proposalId).toBeTruthy()
    expect(out[0].html).toContain('Baraka')
    expect(out[0].html).toContain("200 000 so'm")
    expect(api.payments).toHaveLength(0)
    // jurnal: asl matn bilan
    expect(repo.messages[0].text).toBe("Baraka do'koni 200 ming noyabr")
    const p = [...repo.proposals.values()][0]
    expect(p).toMatchObject({ status: 'pending', originalText: "Baraka do'koni 200 ming noyabr", userId: 'u1', orgId: 'org1' })
  })

  it("Tasdiqlash → bitta to'lov, idempotency kaliti = taklif id; ikkinchi bosish yozmaydi", async () => {
    const { core, api, repo } = makeBot()
    const [card] = await core.handleText('100', 'Baraka 200 ming noyabr')
    const id = card.proposalId!
    const ok1 = await core.handleCallback('100', `ai:ok:${id}`)
    expect(ok1.html).toContain('Kiritildi')
    expect(api.payments).toHaveLength(1)
    expect(api.payments[0]).toMatchObject({ entityId: 'e-baraka', month: '2026-11', amount: 200000, idempotencyKey: `ai-${id}` })
    const ok2 = await core.handleCallback('100', `ai:ok:${id}`)
    expect(ok2.html).toContain('eskirgan yoki allaqachon')
    expect(api.payments).toHaveLength(1)
    expect(repo.proposals.get(id)).toMatchObject({ status: 'executed' })
  })

  it('parallel ikki marta bosish ham bir marta yozadi', async () => {
    const { core, api } = makeBot()
    const [card] = await core.handleText('100', 'x')
    await Promise.all([1, 2, 3].map(() => core.handleCallback('100', `ai:ok:${card.proposalId}`)))
    expect(api.payments).toHaveLength(1)
  })

  it("Bekor → hech narsa yozilmaydi, keyin tasdiqlab bo'lmaydi", async () => {
    const { core, api, repo } = makeBot()
    const [card] = await core.handleText('100', 'x')
    const r = await core.handleCallback('100', `ai:no:${card.proposalId}`)
    expect(r.html).toContain('Bekor')
    const late = await core.handleCallback('100', `ai:ok:${card.proposalId}`)
    expect(late.html).toContain('eskirgan yoki allaqachon')
    expect(api.payments).toHaveLength(0)
    expect(repo.proposals.get(card.proposalId!)?.status).toBe('cancelled')
  })

  it("boshqa xodimning taklifini tasdiqlab bo'lmaydi", async () => {
    const { core, api } = makeBot()
    const [card] = await core.handleText('100', 'x')
    const r = await core.handleCallback('200', `ai:ok:${card.proposalId}`)
    expect(r.html).toContain('eskirgan yoki allaqachon')
    expect(api.payments).toHaveLength(0)
  })

  it('15 daqiqadan keyin taklif eskiradi', async () => {
    let t = NOW.getTime()
    const { core, api, repo } = makeBot({ now: () => new Date(t) })
    const [card] = await core.handleText('100', 'x')
    t += PROPOSAL_TTL_MS + 1000
    const r = await core.handleCallback('100', `ai:ok:${card.proposalId}`)
    expect(r.html).toContain('eskirgan')
    expect(api.payments).toHaveLength(0)
    expect(repo.proposals.get(card.proposalId!)?.status).toBe('expired')
  })

  it("tugma ma'lumoti soxta bo'lsa (id emas) hech narsa bo'lmaydi", async () => {
    const { core, api } = makeBot()
    for (const data of ['ai:ok:', 'ai:ok:../../x', 'ai:ok:{"amount":1}', 'payment:ok:1', 'ai:ok:not-a-real-id-1234']) {
      const r = await core.handleCallback('100', data)
      expect(r.html).toContain('eskirgan')
    }
    expect(api.payments).toHaveLength(0)
  })

  it("API xato bersa (takroriy to'lov) — tushunarli matn, jurnalda 'failed'", async () => {
    const { core, api, repo } = makeBot()
    api.failNextPaymentWith = new EkoApiError(409, 'dup', 'DUPLICATE_PAYMENT')
    const [card] = await core.handleText('100', 'x')
    const r = await core.handleCallback('100', `ai:ok:${card.proposalId}`)
    expect(r.html).toContain('Kiritilmadi')
    expect(r.html).toContain('3 daqiqa')
    expect(repo.proposals.get(card.proposalId!)?.status).toBe('failed')
  })

  it("mijoz qo'shish: tasdiqdan keyin API yaratadi; ko'rinmagan takror STIR → API 409 → kiritilmadi", async () => {
    const model = new ScriptedModel([callTool('propose_create_entity', { name: 'Bahor MChJ', stir: '555666777', monthly_fee: 150000 })])
    const { core, api } = makeBot({ model })
    const [card] = await core.handleText('100', 'yangi mijoz')
    expect(api.created).toHaveLength(0)
    const r = await core.handleCallback('100', `ai:ok:${card.proposalId}`)
    expect(r.html).toContain("Mijoz qo'shildi")
    expect(api.created).toHaveLength(1)
    expect(api.created[0]).toMatchObject({ stir: '555666777', districtId: 'd-chust', monthlyFee: 150000 })

    // poyga: taklif bosqichida ko'rinmagan takror (boshqa tumanda) — API to'xtatadi
    const hidden = new FakeEkoApi(['d-chust'])
    hidden.entities.push({ ...hidden.entities[0], id: 'e-hidden', stir: '999888777', districtId: 'd-pop' })
    hidden.searchEntities = async () => []
    const m2 = new ScriptedModel([callTool('propose_create_entity', { name: 'Y MChJ', stir: '999888777' })])
    const b2 = makeBot({ model: m2, api: hidden })
    const [c2] = await b2.core.handleText('100', 'x')
    const r2 = await b2.core.handleCallback('100', `ai:ok:${c2.proposalId}`)
    expect(r2.html).toContain('allaqachon kiritilgan')
    expect(hidden.created).toHaveLength(0)
  })

  it('boshliq: tasdiq tugmasi ham ishlamaydi (rol qayta tekshiriladi)', async () => {
    const user = inspector()
    const { core, api } = makeBot({ user })
    const [card] = await core.handleText('100', 'x')
    ;(user as any).role = 'supervisor' // taklif yaratilgandan keyin rol o'zgardi
    const r = await core.handleCallback('100', `ai:ok:${card.proposalId}`)
    expect(r.html).toContain('faqat ko')
    expect(api.payments).toHaveLength(0)
  })

  it("ro'yxatda yo'q (ulanmagan) foydalanuvchi — rad; model chaqirilmaydi", async () => {
    const { core, model } = makeBot()
    const r = await core.handleText('999', 'salom')
    expect(r[0].html).toContain("ro'yxatda yo'qsiz")
    expect(model.calls).toHaveLength(0)
  })

  it("uzun xabar rad etiladi; soatlik limit oshsa to'xtaydi", async () => {
    const { core, model } = makeBot({ model: new ScriptedModel([say('ok')]) })
    expect((await core.handleText('100', 'a'.repeat(MAX_TEXT_LEN + 1)))[0].html).toContain('uzun')
    expect(model.calls).toHaveLength(0)
    let last = ''
    for (let i = 0; i < 45; i++) last = (await core.handleText('100', `salom ${i}`))[0].html
    expect(last).toContain(MSG.rate.slice(0, 15))
  })

  it("model ishlamasa foydalanuvchi muloyim xabar oladi, jurnalda xato qayd etiladi", async () => {
    const boom = { name: 'boom', chat: async () => { throw new Error('503') } }
    const repo = new MemoryAiLogRepo()
    const core = new AiBotCore({
      repo, model: boom as any,
      resolve: async () => ({ ok: true, user: inspector(), api: new FakeEkoApi(['d-chust']) }),
    })
    const r = await core.handleText('100', 'salom')
    expect(r[0].html).toContain('hozir ishlamayapti')
    expect(repo.messages[0].reply).toContain('[XATO]')
  })

  it("HTML in'ektsiya: mijoz nomi kartochkada escape qilinadi", async () => {
    const api = new FakeEkoApi(['d-chust'])
    api.entities[0].name = '<b>Evil</b> & Co'
    const { core } = makeBot({ api })
    const [card] = await core.handleText('100', 'x')
    expect(card.html).toContain('&lt;b&gt;Evil&lt;/b&gt; &amp; Co')
  })

  it("suhbat tarixi keyingi savolga uzatiladi, /yangi tozalaydi", async () => {
    const model = new ScriptedModel([say('Birinchi'), say('Ikkinchi'), say('Uchinchi')])
    const { core } = makeBot({ model })
    await core.handleText('100', 'bir')
    await core.handleText('100', 'ikki')
    expect(model.calls[1].turns.map(t => t.kind)).toEqual(['user', 'assistant', 'user'])
    core.resetHistory('100')
    await core.handleText('100', 'uch')
    expect(model.calls[2].turns).toHaveLength(1)
  })
})

describe('HttpEkoApi', () => {
  const mk = (handler: (url: string, init: any) => { status: number; body: any }) => {
    const calls: { url: string; init: any }[] = []
    const api = new HttpEkoApi('http://x/api/ekohisob', 'TOKEN', async (url, init) => {
      calls.push({ url, init })
      const r = handler(url, init)
      return { status: r.status, json: async () => r.body }
    })
    return { api, calls }
  }

  it("foydalanuvchi tokeni va Idempotency-Key bilan /payments ga yuboradi", async () => {
    const { api, calls } = mk(() => ({
      status: 201,
      body: { success: true, data: { receiptNumber: 'EKO-1', remaining: 5, advance: 0, allocations: [{ month: '2026-11', amount: 10 }] } },
    }))
    const out = await api.recordPayment({ entityId: 'e1', month: '2026-11', amount: 10, idempotencyKey: 'ai-abc12345' })
    expect(calls[0].url).toBe('http://x/api/ekohisob/payments')
    expect(calls[0].init.headers.Authorization).toBe('Bearer TOKEN')
    expect(calls[0].init.headers['Idempotency-Key']).toBe('ai-abc12345')
    expect(JSON.parse(calls[0].init.body)).toMatchObject({ entityId: 'e1', amount: 10, method: 'cash' })
    expect(out.receiptNumber).toBe('EKO-1')
  })

  it("API xatosi EkoApiError bo'lib chiqadi (kod bilan)", async () => {
    const { api } = mk(() => ({ status: 409, body: { success: false, error: 'dup', code: 'DUPLICATE_STIR' } }))
    await expect(api.createEntity({ name: 'a', stir: '123456789', districtId: 'd' }))
      .rejects.toMatchObject({ status: 409, code: 'DUPLICATE_STIR' })
  })

  it("qarzdorlar mahalla guruhlaridan tekislanadi va tartiblanadi; qidiruv URL-kodlanadi", async () => {
    const { api, calls } = mk(url => url.includes('/dashboard/daily')
      ? {
        status: 200,
        body: {
          success: true, meta: { truncated: false },
          data: {
            month: '2026-12', totalDebtors: 3, totalDebtAmount: 600,
            groups: [
              { mahallName: 'A', entities: [{ id: '1', name: 'x', debtAmount: 100, unpaidMonths: [] }] },
              { mahallName: 'B', entities: [{ id: '2', name: 'y', debtAmount: 500, unpaidMonths: ['2026-12'] }] },
            ],
          },
        },
      }
      : { status: 200, body: { success: true, data: [] } })
    const d = await api.listDebtors(5)
    expect(d.top.map(x => x.id)).toEqual(['2', '1'])
    await api.searchEntities("Baraka do'koni & ko")
    expect(calls[1].url).toContain("search=Baraka%20do'koni%20%26%20ko")
  })

  it('tarmoq xatosi NETWORK kodi bilan', async () => {
    const api = new HttpEkoApi('http://x', 't', async () => { throw new Error('ECONNREFUSED') })
    await expect(api.listDistricts()).rejects.toMatchObject({ code: 'NETWORK' })
  })
})

describe('model adapterlari (soxta SDK)', () => {
  const turns: any[] = [
    { kind: 'user', text: 'salom' },
    { kind: 'assistant', text: '', toolCalls: [{ id: 'c1', name: 'search_entities', args: { query: 'a' } }] },
    {
      kind: 'toolResults',
      results: [
        { id: 'c1', name: 'search_entities', content: '{"count":0}' },
        { id: 'c2', name: 'x', content: 'xato', isError: true },
      ],
    },
  ]

  it('Claude: tool_use / tool_result shakli', () => {
    const m = toAnthropicMessages(turns)
    expect(m[1]).toEqual({ role: 'assistant', content: [{ type: 'tool_use', id: 'c1', name: 'search_entities', input: { query: 'a' } }] })
    expect(m[2].content[0]).toEqual({ type: 'tool_result', tool_use_id: 'c1', content: '{"count":0}' })
    expect(m[2].content[1]).toMatchObject({ is_error: true })
  })

  it('Claude: raw bloklar (fikrlash imzosi) aynan qaytariladi', () => {
    const raw = [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'tool_use', id: 'c1', name: 'n', input: {} }]
    expect(toAnthropicMessages([{ kind: 'assistant', text: '', toolCalls: [], raw }])[0].content).toBe(raw)
  })

  it('Gemini: functionCall / functionResponse shakli', () => {
    const c = toGeminiContents(turns)
    expect(c[1].parts[0].functionCall).toMatchObject({ name: 'search_entities', args: { query: 'a' } })
    expect(c[2].parts[0].functionResponse).toMatchObject({ name: 'search_entities', response: { output: '{"count":0}' } })
    expect(c[2].parts[1].functionResponse.response).toEqual({ error: 'xato' })
  })

  it("AnthropicModel: javobni neytral shaklga o'giradi", async () => {
    const calls: any[] = []
    const fake: any = {
      messages: {
        create: async (p: any) => {
          calls.push(p)
          return {
            content: [{ type: 'text', text: 'Mayli' }, { type: 'tool_use', id: 't1', name: 'list_districts', input: {} }],
            stop_reason: 'tool_use', usage: { input_tokens: 10, output_tokens: 5 },
          }
        },
      },
    }
    const m = new AnthropicModel('k', 'claude-sonnet-5-5', 'low', fake)
    const r = await m.chat({ system: 'S', turns: [{ kind: 'user', text: 'q' }], tools: TOOL_DEFS })
    expect(r).toMatchObject({
      text: 'Mayli', toolCalls: [{ id: 't1', name: 'list_districts', args: {} }],
      stopReason: 'tool_use', usage: { inputTokens: 10, outputTokens: 5 },
    })
    expect(calls[0]).toMatchObject({ model: 'claude-sonnet-5-5', system: 'S', output_config: { effort: 'low' } })
    expect(calls[0].tools[0]).toHaveProperty('input_schema')
    expect(calls[0].tool_choice).toBeUndefined() // majburiy vosita tanlovi ishlatilmaydi
  })

  it('AnthropicModel: refusal → refused', async () => {
    const fake: any = { messages: { create: async () => ({ content: [], stop_reason: 'refusal', usage: {} }) } }
    const r = await new AnthropicModel('k', 'claude-sonnet-5-5', '', fake).chat({ system: '', turns: [], tools: [] })
    expect(r.stopReason).toBe('refused')
  })

  it("GeminiModel: javobni neytral shaklga o'giradi", async () => {
    let seen: any
    const fake: any = {
      models: {
        generateContent: async (p: any) => {
          seen = p
          return {
            candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ functionCall: { name: 'list_districts', args: {} } }] } }],
            usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3 },
          }
        },
      },
    }
    const r = await new GeminiModel('k', 'gemini-2.5-flash', fake).chat({ system: 'S', turns: [{ kind: 'user', text: 'q' }], tools: TOOL_DEFS })
    expect(r.toolCalls).toEqual([{ id: 'call_1', name: 'list_districts', args: {} }])
    expect(r.stopReason).toBe('tool_use')
    expect(seen.config.systemInstruction).toBe('S')
    expect(seen.config.tools[0].functionDeclarations).toHaveLength(TOOL_DEFS.length)
  })
})

describe('executeProposal', () => {
  it("to'lov natijasi: kvitansiya va qolgan qarz", async () => {
    const api = new FakeEkoApi(['d-chust'])
    const r = await runTool(
      { user: inspector(), api, now: NOW },
      { id: '1', name: 'propose_record_payment', args: { entity_id: 'e-baraka', month: '2026-11', amount: 200000 } },
    )
    const out = await executeProposal(api, 'pid-123456', r.proposal!)
    expect(out.lines.join('\n')).toContain('Kvitansiya: EKO-2026-00001')
    expect(out.lines.join('\n')).toContain("200 000 so'm")
  })
})
