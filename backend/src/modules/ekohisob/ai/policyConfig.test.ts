// EkoHisob AI agent — ruxsat siyosati, sozlama, sof yordamchilar testlari.

import { loadAiConfig, providerFromModel } from './config'
import { allowedToolNames, canPropose, FORBIDDEN_CAPABILITIES, isToolAllowed, READ_TOOLS, WRITE_TOOLS } from './policy'
import { cleanPhone, fmtMonth, fmtSom, matchByName, normalizeName } from './text'
import { TOOL_DEFS, toolsForRole } from './tools'
import { wavFromPcm } from './tts'

describe('policy', () => {
  it("hech bir vosita nomida o'chirish/bekor/tarif so'zi yo'q", () => {
    for (const t of TOOL_DEFS) {
      for (const bad of FORBIDDEN_CAPABILITIES) expect(t.name).not.toContain(bad)
    }
    expect([...READ_TOOLS, ...WRITE_TOOLS].sort()).toEqual(TOOL_DEFS.map(t => t.name).sort())
  })

  it("boshliq (supervisor) faqat o'qish vositalarini oladi", () => {
    expect(canPropose('supervisor')).toBe(false)
    expect(allowedToolNames('supervisor').sort()).toEqual([...READ_TOOLS].sort())
    expect(toolsForRole('supervisor').map(t => t.name)).not.toContain('propose_record_payment')
    expect(isToolAllowed('supervisor', 'propose_create_entity')).toBe(false)
  })

  it("inspektor va admin yozishni taklif qila oladi; noma'lum rol — hech narsa", () => {
    expect(allowedToolNames('inspector')).toHaveLength(5)
    expect(allowedToolNames('admin')).toHaveLength(5)
    expect(allowedToolNames('hacker')).toEqual([])
  })
})

describe('config', () => {
  it('provayder model nomidan aniqlanadi', () => {
    expect(providerFromModel('claude-sonnet-5-5')).toBe('anthropic')
    expect(providerFromModel('gemini-2.5-flash')).toBe('gemini')
    expect(providerFromModel('gpt-5')).toBeNull()
  })

  it("kalit yoki bot tokeni bo'lmasa — xato (jim ishga tushmaydi)", () => {
    expect(loadAiConfig({} as any).ok).toBe(false)
    expect(loadAiConfig({ EKO_AI_BOT_TOKEN: 't', EKO_AI_MODEL: 'claude-sonnet-5-5' } as any)).toMatchObject({ ok: false })
    expect(loadAiConfig({ EKO_AI_BOT_TOKEN: 't', EKO_AI_MODEL: 'gemini-2.5-flash', ANTHROPIC_API_KEY: 'x' } as any)).toMatchObject({ ok: false })
  })

  it('bitta qator bilan model almashadi', () => {
    const base = { EKO_AI_BOT_TOKEN: 't', ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY: 'g' }
    const c1 = loadAiConfig({ ...base, EKO_AI_MODEL: 'claude-haiku-5-5' } as any)
    const c2 = loadAiConfig({ ...base, EKO_AI_MODEL: 'gemini-2.5-flash' } as any)
    expect(c1.ok && c1.config.provider).toBe('anthropic')
    expect(c2.ok && c2.config.provider).toBe('gemini')
    expect(c2.ok && c2.config.apiKey).toBe('g')
    expect(c1.ok && c1.config.ttsEnabled).toBe(false) // TTS standart o'chiq
  })

  it('TTS yoqilsa Gemini kaliti shart', () => {
    expect(loadAiConfig({ EKO_AI_BOT_TOKEN: 't', ANTHROPIC_API_KEY: 'a', EKO_AI_TTS: 'true' } as any).ok).toBe(false)
  })
})

describe('text', () => {
  it('pul va oy formati', () => {
    expect(fmtSom(1234567)).toBe("1 234 567 so'm")
    expect(fmtMonth('2026-11')).toBe('noyabr 2026')
  })

  it("tuman moslash: apostrof, 'tumani' qo'shimchasi, noaniqlik", () => {
    const d = [{ name: 'Chust tumani' }, { name: 'Pop tumani' }, { name: "Yangiyo'l tumani" }]
    expect(matchByName(d, 'chust')).toMatchObject({ kind: 'one' })
    expect(matchByName(d, 'Yangiyo‘l')).toMatchObject({ kind: 'one' })
    expect(matchByName(d, 'Namangan')).toMatchObject({ kind: 'none' })
    expect(matchByName([{ name: 'Chust 1' }, { name: 'Chust 2' }], 'chust')).toMatchObject({ kind: 'many' })
    expect(normalizeName("O'zbekiston  Tumani")).toBe("o'zbekiston")
  })

  it('telefon', () => {
    expect(cleanPhone('+998 90 123-45-67')).toBe('+998901234567')
    expect(cleanPhone('123')).toBeNull()
  })
})

describe('tts', () => {
  it("WAV sarlavhasi to'g'ri", () => {
    const wav = wavFromPcm(Buffer.alloc(100), 24000)
    expect(wav.length).toBe(144)
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF')
    expect(wav.readUInt32LE(24)).toBe(24000)
    expect(wav.readUInt32LE(40)).toBe(100)
  })
})
