import * as net from 'net'
import * as http from 'http'
import dns = require('dns')
import { installLoopbackOnly, connectTarget, NET_BLOCK_CODE } from './stagingNetGuard'

// DIQQAT: bu testlar tashqariga HECH QANDAY ulanish ochmaydi — tashqi manzillarga urinish qorovul tomonidan
// ulanishdan OLDIN rad etiladi (DNS ham so'ralmaydi — `dns.lookup` kuzatuvchisi buni tekshiradi).

const ORIGINAL_CONNECT = net.Socket.prototype.connect

/** 'error' hodisasini kutadi (yoki tugamasa null). */
function nextError(socket: net.Socket): Promise<NodeJS.ErrnoException | null> {
  return new Promise(resolve => {
    socket.once('error', e => resolve(e as NodeJS.ErrnoException))
    socket.once('connect', () => resolve(null))
  })
}

describe('connectTarget', () => {
  it('connect(port, host)', () => {
    expect(connectTarget([443, 'example.invalid'])).toEqual({ ipc: false, host: 'example.invalid', port: 443 })
  })

  it('connect(port) — host yo\'q: localhost', () => {
    expect(connectTarget([5432])).toEqual({ ipc: false, host: 'localhost', port: 5432 })
    expect(connectTarget(['5432'])).toEqual({ ipc: false, host: 'localhost', port: 5432 })
  })

  it('net.connect() soketga uzatadigan normallashtirilgan massiv: [options, cb]', () => {
    expect(connectTarget([[{ port: 443, host: 'example.invalid' }, null]])).toEqual({ ipc: false, host: 'example.invalid', port: 443 })
    expect(connectTarget([[{ path: '/tmp/x.sock' }, null]]).ipc).toBe(true)
  })

  it('connect({ host, port })', () => {
    expect(connectTarget([{ host: 'api.telegram.invalid', port: 443 }])).toEqual({ ipc: false, host: 'api.telegram.invalid', port: 443 })
    expect(connectTarget([{ port: '3001' }])).toEqual({ ipc: false, host: 'localhost', port: 3001 })
    expect(connectTarget([{ host: '', port: 80 }]).host).toBe('localhost')
  })

  it('IPC (unix soket / Windows quvuri) tashqi emas', () => {
    expect(connectTarget(['/tmp/x.sock']).ipc).toBe(true)
    expect(connectTarget(['\\\\.\\pipe\\x']).ipc).toBe(true)
    expect(connectTarget([{ path: '/tmp/x.sock' }]).ipc).toBe(true)
  })
})

describe('installLoopbackOnly', () => {
  let uninstall: (() => void) | null = null
  let server: net.Server | null = null

  afterEach(async () => {
    uninstall?.()
    uninstall = null
    await new Promise<void>(res => (server ? server.close(() => res()) : res()))
    server = null
  })

  it('o\'rnatilganda prototip almashadi, uninstall asl holatini qaytaradi', () => {
    uninstall = installLoopbackOnly(net)
    expect(net.Socket.prototype.connect).not.toBe(ORIGINAL_CONNECT)
    uninstall()
    uninstall = null
    expect(net.Socket.prototype.connect).toBe(ORIGINAL_CONNECT)
  })

  it('tashqi domen: ulanish boshlanmaydi, DNS so\'ralmaydi, xato kodi ESTAGING_NET_BLOCKED', async () => {
    const blocked: Array<[string, number | undefined]> = []
    uninstall = installLoopbackOnly(net, (h, p) => blocked.push([h, p]))
    const lookup = jest.spyOn(dns, 'lookup')

    const s = net.connect(443, 'example.invalid')
    const err = await nextError(s)

    expect(err).not.toBeNull()
    expect(err!.code).toBe(NET_BLOCK_CODE)
    expect(err!.message).toContain('example.invalid:443')
    expect(blocked).toEqual([['example.invalid', 443]])
    expect(lookup).not.toHaveBeenCalled()
    expect(s.destroyed).toBe(true)
  })

  it('tashqi IP (literal): ham bloklanadi', async () => {
    uninstall = installLoopbackOnly(net)
    for (const host of ['192.0.2.1', '198.51.100.7', '203.0.113.9', '10.255.255.1']) {
      const err = await nextError(net.connect({ host, port: 5432 }))
      expect(err?.code).toBe(NET_BLOCK_CODE)
    }
  })

  it('onBlock xato tashlasa ham qorovul ishlaydi', async () => {
    uninstall = installLoopbackOnly(net, () => { throw new Error('hisobot buzildi') })
    const err = await nextError(net.connect(443, 'example.invalid'))
    expect(err?.code).toBe(NET_BLOCK_CODE)
  })

  it('loopback: 127.0.0.1 ga ulanish o\'tadi (ma\'lumot almashadi)', async () => {
    uninstall = installLoopbackOnly(net)
    server = net.createServer(sock => sock.end('salom'))
    await new Promise<void>(res => server!.listen(0, '127.0.0.1', res))
    const { port } = server.address() as net.AddressInfo

    const data = await new Promise<string>((resolve, reject) => {
      const c = net.connect(port, '127.0.0.1')
      let buf = ''
      c.on('data', d => { buf += d.toString() })
      c.on('end', () => resolve(buf))
      c.on('error', reject)
    })
    expect(data).toBe('salom')
  })

  it('loopback: "localhost" nomi ham o\'tadi (DNS shu yerda so\'raladi — nazorat)', async () => {
    uninstall = installLoopbackOnly(net)
    server = net.createServer(sock => { sock.on('error', () => {}); sock.end('ok') })
    await new Promise<void>(res => server!.listen(0, '127.0.0.1', res))
    const { port } = server.address() as net.AddressInfo
    const lookup = jest.spyOn(dns, 'lookup')

    const c = net.connect({ host: 'localhost', port, family: 4 })
    const err = await nextError(c)
    c.destroy()
    expect(err).toBeNull()
    expect(lookup).toHaveBeenCalled()
  })

  it('HTTP so\'rovi ham shu yo\'ldan o\'tadi: tashqi — bloklanadi, mahalliy — o\'tadi', async () => {
    uninstall = installLoopbackOnly(net)

    const outer = await new Promise<NodeJS.ErrnoException>(resolve => {
      http.get('http://example.invalid/', { agent: false }).on('error', e => resolve(e as NodeJS.ErrnoException))
    })
    expect(outer.code).toBe(NET_BLOCK_CODE)

    const web = http.createServer((_req, res) => res.end('mahalliy'))
    await new Promise<void>(res => web.listen(0, '127.0.0.1', res))
    const { port } = web.address() as net.AddressInfo
    const body = await new Promise<string>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port, agent: false }, r => {
        let b = ''
        r.on('data', d => { b += d })
        r.on('end', () => resolve(b))
      }).on('error', reject)
    })
    await new Promise<void>(res => web.close(() => res()))
    expect(body).toBe('mahalliy')
  })

  it('fetch (undici) ham bloklanadi: "fetch failed", sababi ESTAGING_NET_BLOCKED', async () => {
    if (typeof fetch !== 'function') return
    uninstall = installLoopbackOnly(net)
    let caught: any = null
    try { await fetch('https://api.telegram.invalid/') } catch (e) { caught = e }
    expect(caught).not.toBeNull()
    const code = caught?.cause?.code ?? caught?.code
    expect(code).toBe(NET_BLOCK_CODE)
  })

  it('IPC (nomsiz quvur) bloklanmaydi: xato — ENOENT, qorovuniki emas', async () => {
    uninstall = installLoopbackOnly(net)
    const p = process.platform === 'win32' ? '\\\\.\\pipe\\eko-staging-yoq-quvur' : '/tmp/eko-staging-yoq.sock'
    const err = await nextError(net.connect(p))
    expect(err).not.toBeNull()
    expect(err!.code).not.toBe(NET_BLOCK_CODE)
  })
})
