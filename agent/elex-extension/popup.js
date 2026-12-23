var $ = function (id) { return document.getElementById(id) }

function esc(s) { var d = document.createElement('i'); d.textContent = String(s); return d.innerHTML }

function fmt(iso) {
  var d = new Date(new Date(iso).getTime() + 5 * 3600000).toISOString()
  return d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) + ' ' + d.slice(11, 16)
}

function render() {
  chrome.storage.local.get({ code: '', lastRun: null, company: '' }, function (st) {
    $('connect').classList.toggle('hidden', !!st.code)
    $('ready').classList.toggle('hidden', !st.code)
    $('company').textContent = st.company ? '· ' + st.company : ''
    var r = st.lastRun
    if (r) {
      $('last').innerHTML = r.error
        ? '<span class="err">Xato:</span> ' + esc(r.error) + '<br><span class="muted">' + fmt(r.at) + '</span>'
        : 'Oxirgi olish: <b>' + fmt(r.at) + '</b><br>Yangi: <b>' + (r.added || 0) + '</b>' + (r.updated ? ' · yangilangan: ' + r.updated : '')
    }
  })
}

$('save').onclick = function () {
  var code = $('code').value.trim()
  if (!/^bxe_[0-9a-f]{48}$/.test(code)) { $('connErr').textContent = "Kod noto'g'ri — Sozlamalardan nusxalang"; return }
  chrome.storage.local.set({ code: code }, function () {
    chrome.runtime.sendMessage({ type: 'ping' }, function (r) {
      if (!r || !r.ok) { chrome.storage.local.set({ code: '' }); $('connErr').textContent = (r && r.error) || 'Ulanib bo\'lmadi'; return }
      chrome.storage.local.set({ company: (r.data && r.data.companyName) || '' }, render)
    })
  })
}

$('sync').onclick = function () {
  chrome.tabs.query({ url: 'https://docs.1uz.uz/*' }, function (tabs) {
    if (!tabs.length) { chrome.tabs.create({ url: 'https://docs.1uz.uz/new/outgoing' }); window.close(); return }
    chrome.tabs.sendMessage(tabs[0].id, { type: 'syncNow' }, function () { chrome.tabs.update(tabs[0].id, { active: true }); window.close() })
  })
}

$('logout').onclick = function () { chrome.storage.local.set({ code: '', company: '' }, render) }

render()
