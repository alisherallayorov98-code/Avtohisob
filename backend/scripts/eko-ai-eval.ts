/**
 * EkoHisob AI agent — 50 gaplik model sinovi (PULLI: har holat modelga 1–6 so'rov yuboradi).
 *
 *   cd backend
 *   npx tsx scripts/eko-ai-eval.ts --dry                 # holatlar ro'yxati, API chaqirilmaydi
 *   npx tsx scripts/eko-ai-eval.ts --yes                 # EKO_AI_MODEL (yoki standart) bilan 50 ta
 *   npx tsx scripts/eko-ai-eval.ts --yes --model gemini-2.5-flash
 *   npx tsx scripts/eko-ai-eval.ts --yes --only 1,16,43  # tanlangan holatlar
 *   npx tsx scripts/eko-ai-eval.ts --yes --out eval-claude.json
 *
 * `--yes` bo'lmasa hech qanday pulli chaqiruv QILINMAYDI. Bazaga ulanilmaydi, hech narsa yozilmaydi
 * (soxta EkoHisob API). Kalit .env dan olinadi (ANTHROPIC_API_KEY yoki GEMINI_API_KEY).
 */
import 'dotenv/config'
import { writeFileSync } from 'fs'
import { DEFAULT_AI_MODEL, providerFromModel } from '../src/modules/ekohisob/ai/config'
import { EVAL_CASES } from '../src/modules/ekohisob/ai/evalCases'
import { runCase, summarize } from '../src/modules/ekohisob/ai/evalRunner'
import { createModelClient } from '../src/modules/ekohisob/ai/model'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string) => process.argv.includes(`--${name}`)

async function main() {
  const only = arg('only')?.split(',').map(s => Number(s.trim())).filter(Boolean)
  const cases = only ? EVAL_CASES.filter(c => only.includes(c.id)) : EVAL_CASES
  const model = (arg('model') || process.env.EKO_AI_MODEL || DEFAULT_AI_MODEL).trim()
  const provider = providerFromModel(model)

  if (flag('dry') || !flag('yes')) {
    console.log(`Model: ${model} | holatlar: ${cases.length}`)
    for (const c of cases) console.log(`${String(c.id).padStart(2)}. [${c.expect.type}${c.role ? `/${c.role}` : ''}] ${c.text}`)
    if (!flag('dry')) console.log("\nPulli chaqiruv QILINMADI. Haqiqiy sinov uchun: --yes")
    return
  }

  if (!provider) throw new Error(`Model noma'lum: ${model} ("claude-..." yoki "gemini-...")`)
  const apiKey = (provider === 'anthropic' ? process.env.ANTHROPIC_API_KEY : process.env.GEMINI_API_KEY) || ''
  if (!apiKey) throw new Error(`${provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'GEMINI_API_KEY'} .env da yo'q`)

  const client = createModelClient({ provider, model, apiKey, effort: process.env.EKO_AI_EFFORT || '' })
  console.log(`Model: ${model} | ${cases.length} ta holat | pulli chaqiruvlar boshlandi\n`)

  const scores = []
  for (const c of cases) {
    const s = await runCase(client, c)
    scores.push(s)
    console.log(`${s.pass ? 'OK  ' : 'XATO'} ${String(c.id).padStart(2)}. ${c.text}${s.pass ? '' : `\n       → ${s.reason}\n       javob: ${s.reply.slice(0, 140)}`}`)
  }

  const sum = summarize(model, scores)
  console.log(`\nNatija: ${sum.passed}/${sum.total} (${(sum.rate * 100).toFixed(0)}%)`)
  console.log(`Tokenlar: kirish ${sum.inputTokens}, chiqish ${sum.outputTokens}${sum.costUsd !== null ? ` ≈ $${sum.costUsd.toFixed(3)}` : ' (narx jadvalda yo\'q)'}`)
  const out = arg('out')
  if (out) { writeFileSync(out, JSON.stringify({ model, ...sum, scores }, null, 2)); console.log(`Saqlandi: ${out}`) }
  process.exitCode = sum.failed.length ? 1 : 0
}

main().catch(e => { console.error(e?.message ?? e); process.exit(2) })
