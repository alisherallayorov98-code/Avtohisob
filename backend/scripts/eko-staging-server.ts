// EkoHisob STAGING backend ishga tushirgichi.
//
//   cd backend && npx tsx scripts/eko-staging-server.ts
//
// Nega alohida ishga tushirgich: `src/server.ts` `dotenv.config({ override: true })` chaqiradi — `backend/.env` HAR DOIM
// ustun bo'ladi (dev bazasi va haqiqiy bot tokenlari staging'ni bosib ketardi). server.ts'ga tegmaymiz; o'rniga:
//  1. begona kalitlar tozalanadi va FAQAT `backend/.env.staging` yuklanadi;
//  2. baza qorovuldan o'tadi (EKO_STAGING=1, mahalliy host, nomida "staging");
//  3. jarayon FAQAT loopback'ga ulana oladi (SMS, Telegram, GPS, Soliq... tashqariga chiqmaydi);
//  4. dotenv.config no-op qilinadi, shundan keyin server.ts yuklanadi.

import * as net from 'net'
import dotenv from 'dotenv'
import { loadStagingEnv, assertStagingDb } from './eko-staging-guard'
import { installLoopbackOnly } from '../src/modules/ekohisob/lib/stagingNetGuard'

loadStagingEnv()
assertStagingDb()

const seen = new Set<string>()
installLoopbackOnly(net, (host, port) => {
  const key = `${host}${port != null ? `:${port}` : ''}`
  if (seen.has(key)) return
  seen.add(key)
  console.warn(`[staging] tashqi ulanish BLOKLANDI: ${key}`)
})

// server.ts: `dotenv.config({ override: true })` — backend/.env'ni yuklay olmasin.
;(dotenv as unknown as { config: () => { parsed: Record<string, string> } }).config = () => ({ parsed: {} })
console.log("[staging] tashqi tarmoq yopiq, backend/.env yuklanmaydi. Server ishga tushyapti...")

void import('../src/server')
