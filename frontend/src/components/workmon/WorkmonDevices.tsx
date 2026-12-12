// Kompyuterlar: xodim qo'shish → 6 belgili kod → xodim o'zi o'rnatib rozilik beradi.
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Download, Plus, KeyRound, Ban, Trash2, Copy, Pencil, Check, X } from 'lucide-react'
import api from '../../lib/api'
import { formatDateTime, cn } from '../../lib/utils'
import { errText, type Device } from './WorkmonParts'

const STATUS: Record<Device['status'], { label: string; cls: string }> = {
  pending: { label: 'Kod kutilmoqda', cls: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300' },
  active: { label: 'Ulangan', cls: 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300' },
  stopped: { label: "Xodim to'xtatgan", cls: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  revoked: { label: 'Uzilgan', cls: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' },
}

function CodeBox({ code, expires }: { code: string; expires: string | null }) {
  const copy = () => navigator.clipboard?.writeText(code).then(() => toast.success('Nusxalandi'), () => undefined)
  return (
    <div className="inline-flex items-center gap-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-900/20 px-3 py-1.5">
      <span className="font-mono text-lg font-bold tracking-[0.25em] text-blue-800 dark:text-blue-200">{code}</span>
      <button type="button" onClick={copy} className="text-blue-600 hover:text-blue-800" aria-label="Kodni nusxalash"><Copy className="w-4 h-4" /></button>
      {expires && <span className="text-[11px] text-blue-700/70 dark:text-blue-300/70">{formatDateTime(expires)} gacha</span>}
    </div>
  )
}

function DeviceRow({ d }: { d: Device }) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(d.employeeName)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['workmon-devices'] })
    qc.invalidateQueries({ queryKey: ['workmon-overview'] })
  }
  const act = useMutation({
    mutationFn: (a: { kind: 'code' | 'revoke' | 'delete' | 'rename' }) =>
      a.kind === 'delete' ? api.delete(`/workmon/devices/${d.id}`)
        : a.kind === 'rename' ? api.put(`/workmon/devices/${d.id}`, { employeeName: name })
        : api.post(`/workmon/devices/${d.id}/${a.kind}`),
    onSuccess: (_r, a) => {
      refresh()
      if (a.kind === 'rename') setEditing(false)
      toast.success(a.kind === 'code' ? 'Yangi kod tayyor' : a.kind === 'revoke' ? 'Kompyuter uzildi' : a.kind === 'delete' ? "O'chirildi" : 'Saqlandi')
    },
    onError: (e) => toast.error(errText(e)),
  })

  const ask = (kind: 'code' | 'revoke' | 'delete') => {
    const msg = kind === 'code'
      ? (d.status === 'active' ? "Yangi kod berilsa, hozirgi ulanish uziladi va dastur qayta kod so'raydi. Davom etilsinmi?" : null)
      : kind === 'revoke'
        ? `${d.employeeName} kompyuteri uzilsinmi? Dastur o'zi to'xtaydi va avtomatik ishga tushishdan chiqadi. Avvalgi yozuvlar saqlanadi.`
        : `${d.employeeName} va UNING BARCHA faollik yozuvlari butunlay o'chirilsinmi? Qaytarib bo'lmaydi.`
    if (msg && !window.confirm(msg)) return
    act.mutate({ kind })
  }

  const st = STATUS[d.status]
  return (
    <li className="py-3 flex flex-col md:flex-row md:items-center gap-2 md:gap-4">
      <div className="flex-1 min-w-0">
        {editing ? (
          <div className="flex items-center gap-1">
            <input value={name} onChange={e => setName(e.target.value)} maxLength={80} autoFocus
              className="px-2 py-1 text-sm rounded border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 w-56" />
            <button type="button" onClick={() => act.mutate({ kind: 'rename' })} className="p-1 text-green-600" aria-label="Saqlash"><Check className="w-4 h-4" /></button>
            <button type="button" onClick={() => { setEditing(false); setName(d.employeeName) }} className="p-1 text-gray-400" aria-label="Bekor"><X className="w-4 h-4" /></button>
          </div>
        ) : (
          <p className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
            {d.employeeName}
            <button type="button" onClick={() => setEditing(true)} className="text-gray-300 hover:text-gray-600" aria-label="Ismni o'zgartirish"><Pencil className="w-3.5 h-3.5" /></button>
            <span className={cn('text-[11px] px-1.5 py-0.5 rounded font-normal', st.cls)}>{st.label}</span>
          </p>
        )}
        <p className="text-xs text-gray-500 truncate">
          {d.hostname ? <>{d.hostname}{d.windowsUser ? ` · ${d.windowsUser}` : ''}</> : 'Kompyuter hali ulanmagan'}
          {d.lastSeenAt && <> · oxirgi aloqa {formatDateTime(d.lastSeenAt)}</>}
          {d.consentAt && <> · rozilik {formatDateTime(d.consentAt)}</>}
          {d.status === 'stopped' && d.stoppedAt && <> · to'xtatgan {formatDateTime(d.stoppedAt)}</>}
        </p>
      </div>
      {d.code && <CodeBox code={d.code} expires={d.codeExpiresAt} />}
      <div className="flex items-center gap-1 shrink-0">
        <button type="button" disabled={act.isPending} onClick={() => ask('code')}
          className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">
          <KeyRound className="w-3.5 h-3.5" />{d.code ? 'Kodni yangilash' : 'Yangi kod'}
        </button>
        {d.status === 'active' && (
          <button type="button" disabled={act.isPending} onClick={() => ask('revoke')}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded border border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700">
            <Ban className="w-3.5 h-3.5" />Uzish
          </button>
        )}
        <button type="button" disabled={act.isPending} onClick={() => ask('delete')}
          className="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20" aria-label="O'chirish">
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </li>
  )
}

export default function WorkmonDevices() {
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const { data: devices = [], isLoading } = useQuery<Device[]>({
    queryKey: ['workmon-devices'],
    queryFn: () => api.get('/workmon/devices').then(r => r.data.data),
  })
  const { data: settings } = useQuery<{ consentText: string }>({
    queryKey: ['workmon-settings'],
    queryFn: () => api.get('/workmon/settings').then(r => r.data.data),
  })
  const add = useMutation({
    mutationFn: () => api.post('/workmon/devices', { employeeName: name }),
    onSuccess: () => {
      setName('')
      qc.invalidateQueries({ queryKey: ['workmon-devices'] })
      toast.success("Qo'shildi — kodni xodimga bering")
    },
    onError: (e) => toast.error(errText(e)),
  })

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
        <h3 className="font-semibold text-gray-900 dark:text-white">Qanday ulanadi — 3 qadam</h3>
        <ol className="text-sm text-gray-600 dark:text-gray-300 space-y-1.5 list-decimal pl-5">
          <li>Pastda xodim ismini yozing — <b>6 belgili kod</b> chiqadi (24 soat amal qiladi).</li>
          <li>Xodimning ish kompyuterida dasturni yuklab, ishga tushiring (o'rnatish va administrator huquqi kerak emas).</li>
          <li>Xodim kodni kiritadi, nima yozilishini o'qib, <b>roziman</b> deb belgilaydi. Shundan keyin soat yonida belgi doim ko'rinib turadi, xodim xohlasa o'zi to'xtata oladi.</li>
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <a href="/downloads/AutoHisobMonitor.exe" download
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-sm hover:bg-blue-700">
            <Download className="w-4 h-4" />Dasturni yuklab olish (Windows)
          </a>
          <span className="text-xs text-gray-500">Windows 10/11. Antivirus "noma'lum dastur" deb so'rasa — "Baribir ishga tushirish".</span>
        </div>
        {settings?.consentText && (
          <details className="text-sm">
            <summary className="cursor-pointer text-gray-500 hover:text-gray-700">Xodim ko'radigan rozilik matni</summary>
            <p className="mt-2 p-3 rounded-lg bg-gray-50 dark:bg-gray-900/40 text-gray-700 dark:text-gray-300">{settings.consentText}</p>
          </details>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-4">
        <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (name.trim().length >= 2) add.mutate() }}>
          <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Xodim ismi, masalan: Aliyev Vali (buxgalter)"
            className="flex-1 min-w-[220px] px-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800" />
          <button type="submit" disabled={add.isPending || name.trim().length < 2}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-sm disabled:opacity-40">
            <Plus className="w-4 h-4" />Kod olish
          </button>
        </form>
        {isLoading ? (
          <div className="h-24 mt-3 rounded bg-gray-100 dark:bg-gray-700 animate-pulse" />
        ) : devices.length === 0 ? (
          <p className="text-sm text-gray-400 mt-4">Hali kompyuter qo'shilmagan.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-700 mt-2">
            {devices.map(d => <DeviceRow key={d.id} d={d} />)}
          </ul>
        )}
      </section>
    </div>
  )
}
