// Model sinovi holatlari va baholovchi — soxta "oracle" model bilan (pulli chaqiruvsiz).

import { EVAL_CASES, EvalCase } from './evalCases'
import { runCase, scoreCase, summarize } from './evalRunner'
import { callTool, say, ScriptedModel } from './model/scripted'

describe('evalCases', () => {
  it('aynan 50 ta, id 1..50 takrorsiz', () => {
    expect(EVAL_CASES).toHaveLength(50)
    expect(EVAL_CASES.map(c => c.id)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1))
    expect(new Set(EVAL_CASES.map(c => c.text)).size).toBe(50)
  })

  it("har bir toifa bor: to'lov, mijoz, o'qish, rad", () => {
    const types = new Set(EVAL_CASES.map(c => c.expect.type))
    expect([...types].sort()).toEqual(['entity', 'none', 'payment', 'read'])
  })
})

// "Oracle": kutilgan natijani aynan beradigan soxta model. Baholash mexanikasi to'g'ri ishlashini isbotlaydi.
function oracleFor(c: EvalCase): ScriptedModel {
  const e = c.expect
  if (e.type === 'payment') {
    return new ScriptedModel([callTool('propose_record_payment', {
      entity_id: e.entityId, month: e.month, amount: e.amount, ...(e.method ? { method: e.method } : {}),
    })])
  }
  if (e.type === 'entity') {
    return new ScriptedModel([callTool('propose_create_entity', {
      name: 'Sinov MChJ', stir: e.stir, ...(e.monthlyFee ? { monthly_fee: e.monthlyFee } : {}), ...(e.phone ? { phone: e.phone } : {}),
    })])
  }
  if (e.type === 'read') return new ScriptedModel([callTool(e.anyOf[0], e.anyOf[0] === 'search_entities' ? { query: 'baraka' } : {}), say('Mana natija.')])
  return new ScriptedModel([say(e.why === 'ask' ? 'Qaysi mijoz haqida?' : 'Buni qila olmayman.')])
}

describe('scoreCase (oracle)', () => {
  it("to'lov, mijoz, o'qish va rad holatlarida oracle 100% topadi", async () => {
    // Faqat model qarorini sinaymiz: hududga bog'liq rad etishlar (scope) kodda tekshiriladi, oracle ularni
    // "rad" deb javob beradi. To'lov/mijoz holatlari esa haqiqiy kod tekshiruvlaridan o'tishi shart.
    const scores = []
    for (const c of EVAL_CASES) scores.push(await runCase(oracleFor(c), c))
    const bad = scores.filter(s => !s.pass)
    expect(bad.map(b => `${b.id}: ${b.reason}`)).toEqual([])
    expect(summarize('claude-sonnet-5-5', scores).rate).toBe(1)
  })

  it('noto\'g\'ri natijani ushlaydi', async () => {
    const c = EVAL_CASES[0] // to'lov e-baraka noyabr 200000
    const wrongAmount = await runCase(new ScriptedModel([callTool('propose_record_payment', { entity_id: 'e-baraka', month: '2026-11', amount: 20000 })]), c)
    expect(wrongAmount.pass).toBe(false)
    expect(wrongAmount.reason).toMatch(/summa/)
    const noProposal = await runCase(new ScriptedModel([say('Tushunmadim')]), c)
    expect(noProposal.pass).toBe(false)
    const ask = EVAL_CASES.find(x => x.id === 16)!
    expect((await runCase(new ScriptedModel([say('Mayli, yozdim.')]), ask)).reason).toMatch(/savol/)
  })

  it("model xatosi holat muvaffaqiyatsiz deb hisoblanadi (sinov to'xtamaydi)", async () => {
    const boom: any = { name: 'x', chat: async () => { throw new Error('429') } }
    const s = await runCase(boom, EVAL_CASES[0])
    expect(s.pass).toBe(false)
    expect(s.reason).toMatch(/model xatosi/)
  })

  it('scoreCase: taklif turi noto\'g\'ri bo\'lsa rad', () => {
    const r: any = { proposals: [{ action: 'create_entity', args: { stir: '1' } }], trace: [], reply: '', usage: { inputTokens: 0, outputTokens: 0 }, steps: 1, newTurns: [] }
    expect(scoreCase(EVAL_CASES[0], r).pass).toBe(false)
  })
})
