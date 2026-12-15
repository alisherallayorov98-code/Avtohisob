// AutoHisob bilan aloqa — faqat shu yerdan (ulash kodi X-Bux-Connector sarlavhasida).
var API = 'https://avtohisob.uz/api/bux/connector'

async function call(path, body) {
  var st = await chrome.storage.local.get({ code: '' })
  if (!st.code) return { ok: false, error: 'Ulash kodi kiritilmagan' }
  try {
    var r = await fetch(API + path, {
      method: body ? 'POST' : 'GET',
      headers: Object.assign({ 'X-Bux-Connector': st.code }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    })
    var j = await r.json().catch(function () { return {} })
    if (!r.ok || !j.success) return { ok: false, error: j.error || ('HTTP ' + r.status) }
    return { ok: true, data: j.data }
  } catch (e) { return { ok: false, error: 'AutoHisob serveriga ulanib bo\'lmadi' } }
}

chrome.runtime.onMessage.addListener(function (msg, _sender, reply) {
  if (!msg) return
  if (msg.type === 'known') { call('/known', { roamingIds: msg.roamingIds }).then(reply); return true }
  if (msg.type === 'ingest') { call('/ingest', { documents: msg.documents }).then(reply); return true }
  if (msg.type === 'ping') { call('/ping').then(reply); return true }
})
