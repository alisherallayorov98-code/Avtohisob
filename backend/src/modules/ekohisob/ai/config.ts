// EkoHisob AI agent — sozlamalar (.env). Hammasi standart holatda O'CHIQ.
//
//   EKO_AI_ENABLED=false          asosiy kalit; "true" bo'lmasa bot umuman ishga tushmaydi
//   EKO_AI_BOT_TOKEN=             ALOHIDA Telegram bot (mavjud botlar bilan aralashmaydi)
//   EKO_AI_MODEL=claude-sonnet-5-5   BITTA qator: "claude-..." → Claude, "gemini-..." → Gemini
//   ANTHROPIC_API_KEY= / GEMINI_API_KEY=   kalitlar faqat serverning .env fayli
//   EKO_AI_TTS=false              ovozli javob (ixtiyoriy)

export const DEFAULT_AI_MODEL = 'claude-sonnet-5-5'
export const DEFAULT_TTS_MODEL = 'gemini-2.5-flash-preview-tts'

export type AiProvider = 'anthropic' | 'gemini'

export interface EkoAiConfig {
  enabled: boolean
  botToken: string
  model: string
  provider: AiProvider
  apiKey: string
  /** ichki API manzili (agent mavjud EkoHisob API'ni shu orqali chaqiradi) */
  apiBaseUrl: string
  ttsEnabled: boolean
  ttsModel: string
  /** faqat Claude: ixtiyoriy "low|medium|high" — bo'sh bo'lsa yuborilmaydi */
  effort: string
}

/** Model nomidan provayderni aniqlaydi. Noma'lum nom → null (xato bilan to'xtaymiz, taxmin qilmaymiz). */
export function providerFromModel(model: string): AiProvider | null {
  const m = model.trim().toLowerCase()
  if (m.startsWith('claude')) return 'anthropic'
  if (m.startsWith('gemini')) return 'gemini'
  return null
}

export function isAiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.EKO_AI_ENABLED ?? '').trim().toLowerCase() === 'true'
}

export type ConfigResult = { ok: true; config: EkoAiConfig } | { ok: false; error: string }

export function loadAiConfig(env: NodeJS.ProcessEnv = process.env): ConfigResult {
  const model = (env.EKO_AI_MODEL || DEFAULT_AI_MODEL).trim()
  const provider = providerFromModel(model)
  if (!provider) return { ok: false, error: `EKO_AI_MODEL noma'lum ("${model}") — "claude-..." yoki "gemini-..." bo'lishi kerak` }

  const botToken = (env.EKO_AI_BOT_TOKEN || '').trim()
  if (!botToken) return { ok: false, error: 'EKO_AI_BOT_TOKEN belgilanmagan' }

  const apiKey = ((provider === 'anthropic' ? env.ANTHROPIC_API_KEY : env.GEMINI_API_KEY) || '').trim()
  if (!apiKey) return { ok: false, error: `${provider === 'anthropic' ? 'ANTHROPIC_API_KEY' : 'GEMINI_API_KEY'} belgilanmagan` }

  const port = env.PORT || '3001'
  const ttsEnabled = String(env.EKO_AI_TTS ?? '').trim().toLowerCase() === 'true'
  if (ttsEnabled && !(env.GEMINI_API_KEY || '').trim()) {
    return { ok: false, error: 'EKO_AI_TTS=true uchun GEMINI_API_KEY kerak' }
  }
  return {
    ok: true,
    config: {
      enabled: true,
      botToken,
      model,
      provider,
      apiKey,
      apiBaseUrl: (env.EKO_AI_API_URL || `http://127.0.0.1:${port}/api/ekohisob`).replace(/\/+$/, ''),
      ttsEnabled,
      ttsModel: (env.EKO_AI_TTS_MODEL || DEFAULT_TTS_MODEL).trim(),
      effort: (env.EKO_AI_EFFORT || '').trim(),
    },
  }
}
