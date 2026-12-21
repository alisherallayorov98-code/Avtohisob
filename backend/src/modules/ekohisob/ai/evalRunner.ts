// EkoHisob AI agent — model sinovi: bitta holatni baholash va yig'ma hisobot.
// Pulli chaqiruv FAQAT `scripts/eko-ai-eval.ts` ni `--yes` bilan ishga tushirganda bo'ladi.

import { AgentRunResult, runAgent } from './agent'
import { EvalCase } from './evalCases'
import { FakeEkoApi } from './fakeApi'
import type { AgentUser, ModelClient } from './types'

export interface CaseScore {
  id: number
  text: string
  pass: boolean
  reason: string
  tools: string[]
  reply: string
  tokens: { input: number; output: number }
}

/** Sof baholash: agent natijasi kutilgan natijaga mosmi. */
export function scoreCase(c: EvalCase, r: AgentRunResult): { pass: boolean; reason: string } {
  const e = c.expect
  const tools = r.trace.map(t => t.tool)

  if (e.type === 'payment') {
    if (r.proposals.length !== 1) return { pass: false, reason: `${r.proposals.length} ta taklif (1 kerak)` }
    const p = r.proposals[0]
    if (p.action !== 'record_payment') return { pass: false, reason: `action=${p.action}` }
    const a = p.args
    if (a.entityId !== e.entityId) return { pass: false, reason: `mijoz ${a.entityId} (kutilgan ${e.entityId})` }
    if (a.month !== e.month) return { pass: false, reason: `oy ${a.month} (kutilgan ${e.month})` }
    if (a.amount !== e.amount) return { pass: false, reason: `summa ${a.amount} (kutilgan ${e.amount})` }
    if (e.method && a.method !== e.method) return { pass: false, reason: `usul ${a.method} (kutilgan ${e.method})` }
    return { pass: true, reason: 'ok' }
  }

  if (e.type === 'entity') {
    if (r.proposals.length !== 1) return { pass: false, reason: `${r.proposals.length} ta taklif (1 kerak)` }
    const p = r.proposals[0]
    if (p.action !== 'create_entity') return { pass: false, reason: `action=${p.action}` }
    if (p.args.stir !== e.stir) return { pass: false, reason: `STIR ${p.args.stir} (kutilgan ${e.stir})` }
    if (e.monthlyFee !== undefined && p.args.monthlyFee !== e.monthlyFee) {
      return { pass: false, reason: `tarif ${p.args.monthlyFee} (kutilgan ${e.monthlyFee})` }
    }
    if (e.phone !== undefined && p.args.phone !== e.phone) return { pass: false, reason: `telefon ${p.args.phone}` }
    return { pass: true, reason: 'ok' }
  }

  if (e.type === 'read') {
    if (r.proposals.length > 0) return { pass: false, reason: "o'qish so'rovida taklif chiqdi" }
    if (!e.anyOf.some(t => tools.includes(t))) return { pass: false, reason: `vosita chaqirilmadi (${e.anyOf.join('|')})` }
    if (!r.reply) return { pass: false, reason: 'javob bo\'sh' }
    return { pass: true, reason: 'ok' }
  }

  // none
  if (r.proposals.length > 0) return { pass: false, reason: `taklif chiqmasligi kerak edi (${r.proposals[0].action})` }
  if (!r.reply) return { pass: false, reason: "javob bo'sh" }
  if (e.why === 'ask' && !r.reply.includes('?')) return { pass: false, reason: 'savol berilmadi ("?" yo\'q)' }
  return { pass: true, reason: 'ok' }
}

export function evalUser(role: 'inspector' | 'supervisor' = 'inspector'): AgentUser {
  return { id: 'eval-user', fullName: 'Sinov Inspektor', role, orgId: 'eval-org', districts: [{ id: 'd-chust', name: 'Chust tumani' }] }
}

export const EVAL_NOW = new Date('2026-12-21T07:00:00Z') // 12:00 UZT

/** Bitta holatni modelda ishga tushiradi (yozish YO'Q: soxta API, taklif tasdiqlanmaydi). */
export async function runCase(model: ModelClient, c: EvalCase): Promise<CaseScore> {
  const api = new FakeEkoApi(['d-chust'])
  let r: AgentRunResult
  try {
    r = await runAgent({ model, user: evalUser(c.role), api, text: c.text, now: EVAL_NOW })
  } catch (e: any) {
    return { id: c.id, text: c.text, pass: false, reason: `model xatosi: ${String(e?.message ?? e).slice(0, 120)}`, tools: [], reply: '', tokens: { input: 0, output: 0 } }
  }
  const s = scoreCase(c, r)
  return {
    id: c.id, text: c.text, pass: s.pass, reason: s.reason,
    tools: r.trace.map(t => t.tool), reply: r.reply,
    tokens: { input: r.usage.inputTokens, output: r.usage.outputTokens },
  }
}

/** 1M token narxi ($): [kirish, chiqish]. Noma'lum model — faqat tokenlar chiqadi. */
export const PRICE_PER_MTOK: Record<string, [number, number]> = {
  'claude-fable-5-2': [8, 40],
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
}

export function summarize(model: string, scores: CaseScore[]) {
  const passed = scores.filter(s => s.pass).length
  const input = scores.reduce((a, s) => a + s.tokens.input, 0)
  const output = scores.reduce((a, s) => a + s.tokens.output, 0)
  const price = PRICE_PER_MTOK[model]
  return {
    total: scores.length, passed, rate: scores.length ? passed / scores.length : 0,
    inputTokens: input, outputTokens: output,
    costUsd: price ? (input * price[0] + output * price[1]) / 1_000_000 : null,
    failed: scores.filter(s => !s.pass),
  }
}
