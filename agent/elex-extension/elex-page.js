// ELEX sahifasi ichida ishlaydi (MAIN world).
// 1) ELEX'ning o'z gRPC so'rovlaridan sarlavhalarni (sessiya tokeni) XOTIRADA ushlaydi — hech qayerga yubormaydi.
// 2) «Чиқувчи» ro'yxati (GetDocumentsGrid) javobidan hujjat ID va Roaming ID'larni oladi.
// 3) AutoHisob'da yo'qlarini GetDocument bilan o'zi so'rab, faktura JSON'ini bridge orqali yuboradi.
(function () {
  if (window.__ahElex) return
  window.__ahElex = true

  var SVC = '/documents_service.v1.DocumentsGrpcService/'
  var state = { headers: null, gridUrl: null, gridBody: null, tin: null, busy: false }

  // ── protobuf (minimal) ──
  function readVarint(b, p) {
    var r = 0, mul = 1, x
    for (var i = 0; i < 10; i++) { x = b[p.i++]; r += (x & 0x7f) * mul; mul *= 128; if (!(x & 0x80)) return r }
    throw new Error('varint')
  }
  /** Xabar → [{f, wt, value(raw bytes yoki son)}] */
  function parseFields(b) {
    var p = { i: 0 }, out = []
    while (p.i < b.length) {
      var key = readVarint(b, p), f = Math.floor(key / 8), wt = key % 8, v
      if (wt === 0) v = readVarint(b, p)
      else if (wt === 2) { var len = readVarint(b, p); v = b.subarray(p.i, p.i + len); p.i += len }
      else if (wt === 1) { v = b.subarray(p.i, p.i + 8); p.i += 8 }
      else if (wt === 5) { v = b.subarray(p.i, p.i + 4); p.i += 4 }
      else throw new Error('wt ' + wt)
      out.push({ f: f, wt: wt, v: v })
    }
    return out
  }
  function encVarint(n) { var a = []; while (n > 127) { a.push((n % 128) | 128); n = Math.floor(n / 128) } a.push(n); return a }
  function encode(fields) {
    var out = []
    fields.forEach(function (x) {
      out = out.concat(encVarint(x.f * 8 + x.wt))
      if (x.wt === 0) out = out.concat(encVarint(x.v))
      else if (x.wt === 2) { var bytes = typeof x.v === 'string' ? Array.from(new TextEncoder().encode(x.v)) : Array.from(x.v); out = out.concat(encVarint(bytes.length)).concat(bytes) }
      else out = out.concat(Array.from(x.v))
    })
    return new Uint8Array(out)
  }
  var dec = new TextDecoder()
  var txt = function (u8) { return dec.decode(u8) }
  function frame(msg) { var b = new Uint8Array(5 + msg.length); var n = msg.length; b[1] = (n >>> 24) & 255; b[2] = (n >>> 16) & 255; b[3] = (n >>> 8) & 255; b[4] = n & 255; b.set(msg, 5); return b }
  function unframe(buf) {
    var b = new Uint8Array(buf), i = 0
    while (i + 5 <= b.length) {
      var flag = b[i], len = ((b[i + 1] << 24) >>> 0) + (b[i + 2] << 16) + (b[i + 3] << 8) + b[i + 4]
      var body = b.subarray(i + 5, i + 5 + len); i += 5 + len
      if (!(flag & 0x80)) return body
    }
    return null
  }
  function toU8(body) {
    if (!body) return null
    if (body instanceof Uint8Array) return body
    if (body instanceof ArrayBuffer) return new Uint8Array(body)
    if (ArrayBuffer.isView(body)) return new Uint8Array(body.buffer, body.byteOffset, body.byteLength)
    return null
  }
  function headersObj(h) {
    var o = {}
    try {
      if (!h) return o
      if (h instanceof Headers) h.forEach(function (v, k) { o[k] = v })
      else if (Array.isArray(h)) h.forEach(function (p) { o[p[0]] = p[1] })
      else Object.keys(h).forEach(function (k) { o[k] = h[k] })
    } catch (e) {}
    return o
  }

  /** Ro'yxat javobi → [{documentId, roamingId}] */
  function gridRows(msg) {
    var rows = []
    parseFields(msg).forEach(function (x) {
      if (x.f !== 2 || x.wt !== 2) return
      var row = { documentId: null, roamingId: null }
      try {
        parseFields(x.v).forEach(function (y) {
          if (y.wt !== 2) return
          var s = txt(y.v)
          if (y.f === 1 && /^[0-9a-f-]{36}$/i.test(s)) row.documentId = s
          if (y.f === 7 && /^[0-9a-f]{24}$/i.test(s)) row.roamingId = s.toLowerCase()
        })
      } catch (e) {}
      if (row.documentId) rows.push(row)
    })
    return rows
  }

  function post(type, data) { window.postMessage({ __ahElexOut: true, type: type, data: data }, '*') }

  var origFetch = window.fetch
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || ''
    var isSvc = url.indexOf(SVC) >= 0
    if (isSvc && init && !init.__ah) {
      var h = headersObj(init.headers)
      if (h.authorization || h.Authorization) state.headers = h
      if (/GetDocumentsGrid$/.test(url)) {
        var raw = toU8(init.body)
        if (raw) {
          state.gridUrl = url
          state.gridBody = raw.slice()
          try {
            var f1 = parseFields(unframe(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))).find(function (x) { return x.f === 1 && x.wt === 2 })
            if (f1) state.tin = txt(f1.v)
          } catch (e) {}
        }
      }
    }
    var pr = origFetch.apply(this, arguments)
    if (isSvc && /GetDocumentsGrid$/.test(url) && !(init && init.__ah)) {
      pr.then(function (res) {
        res.clone().arrayBuffer().then(function (buf) {
          try { var m = unframe(buf); if (m) post('grid', { rows: gridRows(m), auto: true }) } catch (e) {}
        }).catch(function () {})
      }).catch(function () {})
    }
    return pr
  }

  function grpc(method, msg) {
    var base = state.gridUrl ? state.gridUrl.replace(/GetDocumentsGrid$/, '') : location.origin + SVC
    var init = { method: 'POST', headers: Object.assign({}, state.headers), body: frame(msg), __ah: true }
    return origFetch(base + method, init).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status)
      var st = r.headers.get('grpc-status'); if (st && st !== '0') throw new Error('gRPC ' + st + ' ' + (r.headers.get('grpc-message') || ''))
      return r.arrayBuffer()
    }).then(function (buf) { var m = unframe(buf); if (!m) throw new Error("bo'sh javob"); return m })
  }

  /** Bitta hujjat → Roaming faktura JSON (f7) */
  function fetchFactura(documentId) {
    var msg = encode([{ f: 1, wt: 2, v: documentId }].concat(state.tin ? [{ f: 2, wt: 2, v: state.tin }] : []))
    return grpc('GetDocument', msg).then(function (m) {
      var f7 = parseFields(m).find(function (x) { return x.f === 7 && x.wt === 2 })
      if (!f7) return null
      return JSON.parse(txt(f7.v)) // o'qilmasa — xato: keyingi safar qayta so'raladi
    })
  }

  // Bridge buyruqlari: yangi hujjatlarni olish yoki "Hozir olish" (oxirgi 100 ta)
  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || !e.data.__ahElexIn) return
    var cmd = e.data
    if (cmd.type === 'fetchDocs') {
      if (state.busy || !state.headers) { post('docs', { error: state.headers ? 'band' : 'no-session', docs: [], skipped: [] }); return }
      state.busy = true
      var ids = cmd.ids || [], docs = [], skipped = [], failed = 0, i = 0
      var next = function () {
        if (i >= ids.length) { state.busy = false; post('docs', { docs: docs, skipped: skipped, failed: failed }); return }
        var id = ids[i++]
        fetchFactura(id).then(function (f) {
          if (f && (f.facturaDoc || f.FacturaDoc)) docs.push({ documentId: id, factura: f })
          else skipped.push(id)
        }).catch(function () { failed++ }).then(function () { setTimeout(next, 150) })
      }
      next()
    } else if (cmd.type === 'syncNow') {
      if (!state.headers || !state.gridBody) { post('grid', { rows: [], error: 'no-grid' }); return }
      try {
        var raw = state.gridBody
        var fields = parseFields(unframe(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)))
        // sahifa hajmi (f3) → 100, qidiruv (f10) olib tashlanadi
        fields = fields.filter(function (x) { return x.f !== 10 }).map(function (x) { return x.f === 3 && x.wt === 0 ? { f: 3, wt: 0, v: 100 } : x })
        grpc('GetDocumentsGrid', encode(fields)).then(function (m) { post('grid', { rows: gridRows(m), auto: false }) })
          .catch(function (err) { post('grid', { rows: [], error: String(err && err.message || err) }) })
      } catch (err) { post('grid', { rows: [], error: 'parse' }) }
    }
  })
})()
