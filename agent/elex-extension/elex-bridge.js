// ELEX sahifasi ↔ kengaytma foni (background) o'rtasidagi ko'prik + sahifadagi kichik xabar.
(function () {
  // Faktura EMASligi aniq bo'lgan hujjatlar (TTN, shartnoma...). Internet/sessiya xatosi bu yerga yozilmaydi — qayta so'raladi.
  // Eski 'nonFacturaIds' ro'yxatiga xato sabab fakturalar ham tushib qolgan edi, shuning uchun yangi kalit.
  var SEEN_KEY = 'nonFacturaIds2'
  var running = false
  var manual = false

  function toPage(type, data) { window.postMessage(Object.assign({ __ahElexIn: true, type: type }, data || {}), '*') }
  function bg(msg) { return new Promise(function (resolve) { chrome.runtime.sendMessage(msg, function (r) { resolve(r || { ok: false, error: chrome.runtime.lastError && chrome.runtime.lastError.message }) }) }) }

  function toast(text, tone) {
    var el = document.getElementById('__ah_elex_toast')
    if (!el) {
      el = document.createElement('div'); el.id = '__ah_elex_toast'
      el.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:2147483647;max-width:340px;padding:12px 16px;border-radius:14px;font:500 13px/1.4 Segoe UI,system-ui,sans-serif;color:#fff;box-shadow:0 12px 32px -8px rgba(15,23,42,.45);transition:opacity .3s,transform .3s;opacity:0;transform:translateY(8px)'
      ;(document.body || document.documentElement).appendChild(el)
    }
    el.style.background = tone === 'err' ? '#e11d48' : tone === 'ok' ? 'linear-gradient(135deg,#4f46e5,#7c3aed)' : '#334155'
    el.textContent = 'AutoHisob · ' + text
    requestAnimationFrame(function () { el.style.opacity = '1'; el.style.transform = 'none' })
    clearTimeout(el.__t); el.__t = setTimeout(function () { el.style.opacity = '0'; el.style.transform = 'translateY(8px)' }, tone === 'err' ? 8000 : 5000)
  }

  function saveStatus(s) { chrome.storage.local.set({ lastRun: Object.assign({ at: new Date().toISOString() }, s) }) }

  async function onGrid(data) {
    if (data.error) {
      if (manual) toast(data.error === 'no-grid' ? "Avval «Чиқувчи» sahifasini oching" : 'ELEX ro\'yxatini olib bo\'lmadi: ' + data.error, 'err')
      manual = false; running = false; return
    }
    if (running && data.auto) return
    var rows = data.rows || []
    if (!rows.length) { if (manual) toast('Yangi hujjat topilmadi'); manual = false; return }
    running = true
    var st = await chrome.storage.local.get({ [SEEN_KEY]: [], code: '' })
    if (!st.code) { if (manual) toast('Ulash kodi kiritilmagan — kengaytma belgisini bosing', 'err'); running = false; manual = false; return }
    var seen = new Set(st[SEEN_KEY])
    var withRoaming = rows.filter(function (r) { return r.roamingId && !seen.has(r.documentId) })
    var known = await bg({ type: 'known', roamingIds: withRoaming.map(function (r) { return r.roamingId }) })
    if (!known.ok) { toast(known.error || 'AutoHisob bilan aloqa yo\'q', 'err'); saveStatus({ error: known.error }); running = false; manual = false; return }
    var knownSet = new Set(known.data.known)
    var todo = withRoaming.filter(function (r) { return !knownSet.has(r.roamingId) }).map(function (r) { return r.documentId })
    if (!todo.length) { if (manual) toast('Hammasi AutoHisob\'da bor ✓', 'ok'); saveStatus({ found: rows.length, added: 0 }); running = false; manual = false; return }
    toast(todo.length + ' ta yangi hujjat olinmoqda…')
    toPage('fetchDocs', { ids: todo.slice(0, 100) })
  }

  async function onDocs(data) {
    if (data.error === 'band') return // oldingi olish hali tugamagan
    if (data.error === 'no-session') { toast('ELEX sahifasini yangilang (F5) va qayta urinib ko\'ring', 'err'); running = false; manual = false; return }
    var st = await chrome.storage.local.get({ [SEEN_KEY]: [] })
    await chrome.storage.local.set({ [SEEN_KEY]: st[SEEN_KEY].concat(data.skipped || []).slice(-5000) })
    var docs = data.docs || []
    if (data.failed) toast(data.failed + ' ta hujjat olinmadi (internet yoki sessiya) — keyingi safar o\'zi qayta olinadi', 'err')
    if (!docs.length && data.failed) { saveStatus({ error: data.failed + ' ta hujjat olinmadi' }); running = false; manual = false; return }
    if (!docs.length) { if (manual) toast('Yangi hisob-faktura yo\'q'); running = false; manual = false; return }
    var total = { added: 0, updated: 0, skipped: 0, notOurs: 0, invalid: 0 }
    for (var i = 0; i < docs.length; i += 25) {
      var r = await bg({ type: 'ingest', documents: docs.slice(i, i + 25) })
      if (!r.ok) { toast('Yuborishda xato: ' + (r.error || ''), 'err'); saveStatus({ error: r.error }); running = false; manual = false; return }
      Object.keys(total).forEach(function (k) { total[k] += r.data[k] || 0 })
    }
    saveStatus({ found: docs.length, added: total.added, updated: total.updated })
    toast(total.added ? total.added + ' ta yangi faktura Buxgalteriyaga tushdi ✓' : 'Fakturalar yangilandi ✓', 'ok')
    running = false; manual = false
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window || !e.data || !e.data.__ahElexOut) return
    if (e.data.type === 'grid') onGrid(e.data.data)
    else if (e.data.type === 'docs') onDocs(e.data.data)
  })

  // Sahifa ochiq tursa — har 10 daqiqada oxirgi hujjatlar o'zi tekshiriladi
  setInterval(function () { if (!running && !document.hidden) toPage('syncNow') }, 10 * 60 * 1000)

  chrome.runtime.onMessage.addListener(function (msg, _s, reply) {
    if (msg && msg.type === 'syncNow') { manual = true; toast('ELEX\'dan oxirgi 100 ta hujjat tekshirilmoqda…'); toPage('syncNow'); reply({ ok: true }) }
  })
})()
