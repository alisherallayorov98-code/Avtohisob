// Staging tarmoq qorovuli: jarayon FAQAT kompyuterning o'ziga (loopback) ulana oladi.
//
// Nega: staging bazasi production nusxasi — unda haqiqiy mijozlarning Telegram chat id'lari va boshqa
// modullarning (GPS, Soliq, SMS...) ma'lumotlari bor. `EKO_STAGING=1` faqat EkoHisob kodini o'chiradi;
// butun backend uchun kafolat shu yerda: `net.Socket.prototype.connect` loopback'dan boshqa manzilga
// ulanishni boshlamasdan, xato bilan rad etadi. fetch (undici), http/https, tls va telegram kutubxonasi
// oxir-oqibat shu metoddan o'tadi. DNS so'rovi ham yuborilmaydi — tekshiruv ulanishdan OLDIN.
//
// Qamrab OLINMAYDI: UDP (dgram), bola jarayonlar, Prisma'ning native dvigateli (u faqat bazaga ulanadi,
// baza hosti esa `checkStagingDb` bilan mahalliy ekani tekshiriladi).

import type * as NetModule from 'net'
import { isLoopbackHost } from './stagingGuard'

export const NET_BLOCK_CODE = 'ESTAGING_NET_BLOCKED'

interface ConnectTarget {
  /** IPC (unix socket / Windows named pipe) — tashqi emas */
  ipc: boolean
  host: string
  port: number | undefined
}

/**
 * `socket.connect(...)` argumentlaridan manzilni oladi (Node'ning normalizeArgs qoidasi bo'yicha).
 * DIQQAT: `net.connect()` / `net.createConnection()` (undici, http.Agent ham shu yo'ldan) soketga allaqachon
 * normallashtirilgan massivni uzatadi — `socket.connect([options, cb])`. Uni ochmasak, tashqi manzil
 * "localhost" deb o'qilib o'tib ketardi.
 */
export function connectTarget(rawArgs: unknown[]): ConnectTarget {
  const args = Array.isArray(rawArgs[0]) ? (rawArgs[0] as unknown[]) : rawArgs
  const a0 = args[0]
  if (a0 !== null && typeof a0 === 'object') {
    const o = a0 as { host?: unknown; port?: unknown; path?: unknown }
    if (typeof o.path === 'string' && o.path) return { ipc: true, host: '', port: undefined }
    const port = Number(o.port)
    return {
      ipc: false,
      host: typeof o.host === 'string' && o.host ? o.host : 'localhost',
      port: Number.isFinite(port) ? port : undefined,
    }
  }
  // connect(path) — raqam bo'lmagan satr Node'da quvur/unix-soket nomi
  if (typeof a0 === 'string' && !/^\d+$/.test(a0.trim())) return { ipc: true, host: '', port: undefined }
  const port = Number(a0)
  return {
    ipc: false,
    host: typeof args[1] === 'string' && args[1] ? args[1] : 'localhost',
    port: Number.isFinite(port) ? port : undefined,
  }
}

/**
 * Loopback'dan boshqa har qanday TCP ulanishni bloklaydi. `uninstall()` qaytaradi (testlar uchun).
 * `onBlock` — har bloklangan urinishda (host, port); PII yo'q: faqat manzil.
 */
export function installLoopbackOnly(
  net: typeof NetModule,
  onBlock?: (host: string, port: number | undefined) => void,
): () => void {
  const proto = net.Socket.prototype
  const original = proto.connect

  const patched = function patchedConnect(this: NetModule.Socket, ...args: unknown[]): NetModule.Socket {
    const t = connectTarget(args)
    if (t.ipc || isLoopbackHost(t.host)) {
      return (original as (...a: unknown[]) => NetModule.Socket).apply(this, args)
    }
    try { onBlock?.(t.host, t.port) } catch { /* qorovul hisobot xatosi tufayli yiqilmasin */ }
    const err = Object.assign(
      new Error(`STAGING: tashqi ulanish bloklandi (${t.host}${t.port != null ? `:${t.port}` : ''})`),
      { code: NET_BLOCK_CODE },
    )
    // Node o'zining ulanish xatosini ham asinxron chiqaradi: avval 'error', keyin 'close'.
    process.nextTick(() => this.destroy(err))
    return this
  }

  proto.connect = patched as unknown as typeof proto.connect
  return () => { proto.connect = original }
}
