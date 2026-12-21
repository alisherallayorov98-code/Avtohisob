// EkoHisob AI bot — ixtiyoriy ovozli javob (TTS). Standart O'CHIQ (EKO_AI_TTS=false).
// Gemini TTS ishlatiladi; javob matni tashqi xizmatga yuboriladi (qonun bo'yicha ehtiyot bo'ling).

/** 16-bit mono PCM → WAV (sarlavha qo'shiladi). Sof funksiya. */
export function wavFromPcm(pcm: Buffer, sampleRate = 24000): Buffer {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([h, pcm])
}

export async function synthesizeSpeech(apiKey: string, model: string, text: string): Promise<Buffer | null> {
  const t = text.trim().slice(0, 600)
  if (!t) return null
  const { GoogleGenAI } = await import('@google/genai') // lazy: faqat TTS yoqilganda yuklanadi
  const ai = new GoogleGenAI({ apiKey })
  const res: any = await ai.models.generateContent({
    model,
    contents: [{ role: 'user', parts: [{ text: t }] }],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
    },
  })
  const b64: string | undefined = res.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data)?.inlineData?.data
  if (!b64) return null
  return wavFromPcm(Buffer.from(b64, 'base64'))
}
