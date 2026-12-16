import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Settings, Building2, MapPin, KeyRound, Ruler, HardDriveDownload, CheckCircle2, XCircle, Upload, Save, Loader2, PlugZap, Copy, Download, Unplug } from 'lucide-react'
import buxApi, { errMsg } from '../lib/buxApi'
import { Card, PageHeader, Button, Input, Field, Modal, Spinner } from '../ui/kit'
import AddressPicker, { Address } from '../ui/AddressPicker'
import { fmtDateTime } from '../lib/format'

interface S { companyName: string | null; companyTin: string | null; loadingOblast: string; loadingRayon: string; loadingAddress: string | null; deliveryCostPerKm: number; ttnBackdateDays: number; soliqApiUrl: string | null; hasSoliqKey: boolean; soliqUsable: boolean; soliqSource?: 'org' | 'env' | 'none'; loading?: { street: string; house: string }; loadingResponsiblePinfl?: string | null; unitCodeRows?: { ikpu: string; name: string; code: string; saved: boolean }[] }

function Section({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <Card className="p-6">
      <div className="grid lg:grid-cols-[260px_1fr] gap-6">
        <div>
          <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100 flex items-center justify-center mb-3">{icon}</div>
          <p className="font-semibold text-slate-900">{title}</p>
          <p className="text-sm text-slate-500 mt-1 leading-relaxed">{text}</p>
        </div>
        <div>{children}</div>
      </div>
    </Card>
  )
}

export default function SettingsPage() {
  const qc = useQueryClient()
  const { data, isLoading } = useQuery<S>({ queryKey: ['bux', 'settings'], queryFn: async () => (await buxApi.get('/settings')).data.data })
  const [f, setF] = useState({ companyName: '', companyTin: '', deliveryCostPerKm: '1', ttnBackdateDays: '5', soliqApiUrl: '', soliqApiKey: '', loadingResponsiblePinfl: '' })
  const [codes, setCodes] = useState<{ ikpu: string; name: string; code: string }[]>([])
  const [loading, setLoading] = useState<Address>({ oblastCode: '1726', rayonCode: '', addressText: '' })
  const [saving, setSaving] = useState(false)
  const [testTin, setTestTin] = useState('')
  const [testRes, setTestRes] = useState<any>(null)
  const [testing, setTesting] = useState(false)

  useEffect(() => {
    if (!data) return
    setF({ companyName: data.companyName || '', companyTin: data.companyTin || '', deliveryCostPerKm: String(data.deliveryCostPerKm ?? 1), ttnBackdateDays: String(data.ttnBackdateDays ?? 5), soliqApiUrl: data.soliqApiUrl || '', soliqApiKey: '', loadingResponsiblePinfl: data.loadingResponsiblePinfl || '' })
    setCodes((data.unitCodeRows || []).map(r => ({ ikpu: r.ikpu, name: r.name, code: r.code })))
    setLoading({ oblastCode: data.loadingOblast || '1726', rayonCode: data.loadingRayon || '', addressText: data.loadingAddress || '', street: data.loading?.street || '', house: data.loading?.house || '' })
  }, [data])

  async function save() {
    setSaving(true)
    try {
      await buxApi.put('/settings', { ...f, deliveryCostPerKm: Number(f.deliveryCostPerKm), ttnBackdateDays: Number(f.ttnBackdateDays), loadingOblast: loading.oblastCode, loadingRayon: loading.rayonCode, loadingAddress: loading.addressText,
        unitCodes: Object.fromEntries(codes.filter(c => c.ikpu.length === 17 && c.code).map(c => [c.ikpu, c.code])) })
      toast.success('Sozlamalar saqlandi'); setF(x => ({ ...x, soliqApiKey: '' })); qc.invalidateQueries({ queryKey: ['bux'] })
    } catch (err) { toast.error(errMsg(err)) } finally { setSaving(false) }
  }

  async function test() {
    setTesting(true); setTestRes(null)
    try { setTestRes((await buxApi.post('/settings/soliq-test', { tin: testTin })).data.data) }
    catch (err) { toast.error(errMsg(err)) } finally { setTesting(false) }
  }

  if (isLoading) return <Spinner />
  return (
    <div className="bux-rise space-y-5">
      <PageHeader title="Sozlamalar" icon={<Settings className="w-5 h-5" />} subtitle="Korxona, yuklash manzili va integratsiyalar"
        actions={<Button variant="primary" icon={<Save className="w-4 h-4" />} loading={saving} onClick={save}>Saqlash</Button>} />

      <Section icon={<Building2 className="w-5 h-5" />} title="Korxona" text="Yuk jo'natuvchi korxona ma'lumotlari">
        <div className="grid sm:grid-cols-[1fr_220px] gap-4">
          <Field label="Korxona nomi"><Input value={f.companyName} onChange={e => setF({ ...f, companyName: e.target.value })} placeholder='"DAVR-SU" MCHJ' /></Field>
          <Field label="STIR *" hint="Didox TTN'da yuk jo'natuvchi — majburiy"><Input value={f.companyTin} onChange={e => setF({ ...f, companyTin: e.target.value.replace(/\D/g, '').slice(0, 9) })} inputMode="numeric" /></Field>
        </div>
        <Field label="Yuk jo'natuvchi mas'ul shaxs JShShIR'i" hint="Didox TTN'da yozish uchun (ixtiyoriy): omborchi yoki jo'natishga javobgar xodim" className="mt-4 max-w-xs">
          <Input value={f.loadingResponsiblePinfl} onChange={e => setF({ ...f, loadingResponsiblePinfl: e.target.value.replace(/\D/g, '').slice(0, 14) })} inputMode="numeric" placeholder="14 raqam" className="tabular-nums" />
        </Field>
      </Section>

      <Section icon={<MapPin className="w-5 h-5" />} title="Yuklash manzili" text="Har bir ETTN'da yuk ortiladigan joy (zavod, ombor). Masofa shu viloyatdan hisoblanadi.">
        <AddressPicker value={loading} onChange={setLoading} />
        <Field label="Yollangan mashina uchun 1 km narxi (so'm)" hint="Faqat “yollangan” mashinalar TTN'ida yoziladi" className="mt-4 max-w-xs">
          <Input type="number" min={0} value={f.deliveryCostPerKm} onChange={e => setF({ ...f, deliveryCostPerKm: e.target.value })} />
        </Field>
        <Field label="TTY ortga sana chegarasi (kalendar kun)" hint="Faktura shundan eski bo'lsa TTY bugungi sana bilan yoziladi va “Kechikkan” belgisi qo'yiladi" className="mt-4 max-w-xs">
          <Input type="number" min={0} max={30} value={f.ttnBackdateDays} onChange={e => setF({ ...f, ttnBackdateDays: e.target.value })} />
        </Field>
      </Section>

      <Section icon={<Ruler className="w-5 h-5" />} title="O'lchov birligi kodlari" text="Didox TTN'da har bir tovar (IKPU) uchun Soliq tasnifidagi o'lchov birligi kodi majburiy. Soliq tasnifidan (tasnif.soliq.uz) va ELEX fakturalaridan o'zi to'ladi; kerak bo'lsa qo'lda o'zgartiring.">
        {codes.length === 0 ? <p className="text-sm text-slate-500">Faktura yuklanganda IKPU'lar shu yerda chiqadi.</p> : (
          <div className="space-y-2">
            {codes.map((c, i) => (
              <div key={c.ikpu} className="grid grid-cols-[170px_1fr_130px] gap-2 items-center">
                <span className="text-xs tabular-nums text-slate-600">{c.ikpu}</span>
                <span className="text-sm text-slate-700 truncate" title={c.name}>{c.name || '—'}</span>
                <Input value={c.code} onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 12); setCodes(xs => xs.map((x, j) => (j === i ? { ...x, code: v } : x))) }}
                  placeholder="kod" inputMode="numeric" className={c.code ? 'tabular-nums' : 'tabular-nums ring-amber-300 bg-amber-50/40'} />
              </div>
            ))}
            <p className="text-xs text-slate-400 pt-1">Kod bo'sh bo'lsa shu tovarli TTN yaratilmaydi. Kodni Didox'da tovar tanlaganda «Ед. изм» maydonidan yoki tasnif.soliq.uz'dan olish mumkin.</p>
          </div>
        )}
      </Section>

      <Section icon={<KeyRound className="w-5 h-5" />} title="Soliq API" text="STIR bo'yicha mijoz nomi va manzilini avtomatik topish uchun (ixtiyoriy).">
        <div className="grid gap-4">
          {data?.soliqSource === 'env' ? (
            <div className="rounded-xl bg-emerald-50 ring-1 ring-emerald-200 p-3 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> Server orqali ulangan (umumiy Soliq API). Pastda STIR bilan tekshirib ko'ring.
            </div>
          ) : data?.soliqSource === 'org' ? (
            <div className="rounded-xl bg-emerald-50 ring-1 ring-emerald-200 p-3 text-sm text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> Korxonaning o'z kaliti bilan ulangan.
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 ring-1 ring-slate-200 p-3 text-sm text-slate-600">
              Ulanmagan. Umumiy kalit server <code className="text-xs">.env</code> faylida (<code className="text-xs">SOLIQ_API_URL</code>, <code className="text-xs">SOLIQ_API_KEY</code>) kiritiladi. Hozircha manzillar fakturadan va saqlangan mijozlardan olinadi.
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Tekshirish (STIR yoki JShShIR)" className="w-56"><Input value={testTin} onChange={e => setTestTin(e.target.value.replace(/\D/g, '').slice(0, 14))} placeholder="9 yoki 14 xonali" /></Field>
              <Button loading={testing} disabled={testTin.length !== 9 && testTin.length !== 14} onClick={test}>Ulanishni tekshirish</Button>
            </div>
            {testRes && (
              <div className={`mt-3 rounded-lg p-3 text-sm ring-1 ${testRes.ok ? 'bg-emerald-50 ring-emerald-200 text-emerald-800' : 'bg-rose-50 ring-rose-200 text-rose-800'}`}>
                <p className="font-medium flex items-center gap-1.5">
                  {testRes.ok ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                  {testRes.ok ? 'Ishlayapti' : 'Ishlamadi'}{testRes.status ? ` · HTTP ${testRes.status}` : ''}{testRes.source ? ` · manba: ${testRes.source}` : ''}
                </p>
                {testRes.company && <p className="mt-1"><b>{testRes.company.name}</b>{testRes.company.address ? ` — ${testRes.company.address}` : ' — manzil kelmadi'}</p>}
                {(testRes.error || testRes.hint) && <p className="mt-1">{testRes.error || testRes.hint}</p>}
                {testRes.preview && !testRes.ok && (
                  <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[11px] bg-white/70 rounded p-2 text-slate-700">{testRes.preview}</pre>
                )}
              </div>
            )}
          </div>

          <details className="group">
            <summary className="cursor-pointer text-sm text-slate-600 hover:text-slate-900 select-none">Korxonaning o'z kaliti (ixtiyoriy — umumiy kalit o'rniga)</summary>
            <div className="grid gap-4 mt-3">
              <Field label="API manzili"><Input value={f.soliqApiUrl} onChange={e => setF({ ...f, soliqApiUrl: e.target.value })} placeholder="https://…/{tin}" /></Field>
              <Field label="API kalit" hint={data?.hasSoliqKey ? "Kalit saqlangan. Yangisini kiritsangiz almashtiriladi." : 'Kalit kiritilmagan'}>
                <Input type="password" value={f.soliqApiKey} onChange={e => setF({ ...f, soliqApiKey: e.target.value })} placeholder={data?.hasSoliqKey ? '••••••••••••' : ''} autoComplete="new-password" />
              </Field>
              <div><Button variant="primary" icon={<Save className="w-4 h-4" />} loading={saving} onClick={save}>Saqlash</Button></div>
            </div>
          </details>
        </div>
      </Section>

      <ElexConnect />
      <DesktopImport />
    </div>
  )
}

function ElexConnect() {
  const qc = useQueryClient()
  const { data } = useQuery<{ connected: boolean; lastSyncAt: string | null; syncCount: number; invoices: number }>({
    queryKey: ['bux', 'elex-status'], queryFn: async () => (await buxApi.get('/elex/status')).data.data, refetchInterval: 30000,
  })
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function create() {
    if (data?.connected && !confirm("Yangi kod olinsa, eski kod darhol ishlamay qoladi. Davom etasizmi?")) return
    setBusy(true)
    try { setCode((await buxApi.post('/elex/token')).data.data.code); qc.invalidateQueries({ queryKey: ['bux', 'elex-status'] }) }
    catch (err) { toast.error(errMsg(err)) } finally { setBusy(false) }
  }
  async function revoke() {
    if (!confirm("ELEX ulanishini uzasizmi? Kengaytma faktura yubora olmay qoladi.")) return
    try { await buxApi.delete('/elex/token'); setCode(null); toast.success('Ulanish uzildi'); qc.invalidateQueries({ queryKey: ['bux', 'elex-status'] }) }
    catch (err) { toast.error(errMsg(err)) }
  }

  return (
    <Section icon={<PlugZap className="w-5 h-5" />} title="ELEX ulanishi" text="Brauzer kengaytmasi ELEX'da (docs.1uz.uz) chiqgan hisob-fakturalarni o'zi shu yerga olib keladi. ELEX paroli va imzo kerak emas.">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        {data?.connected
          ? <span className="inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 bg-emerald-50 ring-1 ring-emerald-200 rounded-lg px-2.5 h-7"><CheckCircle2 className="w-4 h-4" /> Ulangan</span>
          : <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 bg-slate-100 rounded-lg px-2.5 h-7">Ulanmagan</span>}
        {data?.lastSyncAt && <span className="text-sm text-slate-500">Oxirgi olish: <b className="text-slate-700">{fmtDateTime(data.lastSyncAt)}</b></span>}
        {!!data?.invoices && <span className="text-sm text-slate-500">ELEX'dan kelgan: <b className="text-slate-700">{data.invoices}</b> ta faktura</span>}
      </div>

      <ol className="text-sm text-slate-600 space-y-2.5 mb-4 list-decimal pl-5 leading-relaxed">
        <li>Kengaytmani yuklab oling va ZIP'ni papkaga oching:{' '}
          <a href="/downloads/AutoHisob-ELEX.zip" className="inline-flex items-center gap-1 text-indigo-600 hover:underline font-medium"><Download className="w-3.5 h-3.5" />AutoHisob-ELEX.zip</a>
        </li>
        <li>Chrome'da <code className="px-1 py-0.5 rounded bg-slate-100 text-xs">chrome://extensions</code> → “Режим разработчика” → “Загрузить распакованное” → shu papka.</li>
        <li>Pastdagi tugma bilan ulash kodini oling va kengaytma oynasiga qo'ying.</li>
        <li>ELEX'da «Чиқувчи» sahifasini oching — yangi fakturalar o'zi keladi.</li>
      </ol>

      {code && (
        <div className="mb-4 rounded-xl bg-indigo-50 ring-1 ring-indigo-200 p-4 bux-pop">
          <p className="text-sm font-medium text-indigo-900 mb-2">Ulash kodi (faqat hozir ko'rsatiladi):</p>
          <div className="flex gap-2">
            <Input readOnly value={code} className="font-mono text-xs" onFocus={e => e.currentTarget.select()} />
            <Button icon={<Copy className="w-4 h-4" />} onClick={() => { navigator.clipboard.writeText(code); toast.success('Nusxalandi') }}>Nusxalash</Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" loading={busy} icon={<PlugZap className="w-4 h-4" />} onClick={create}>{data?.connected ? 'Yangi ulash kodi' : 'Ulash kodini olish'}</Button>
        {data?.connected && <Button variant="danger" icon={<Unplug className="w-4 h-4" />} onClick={revoke}>Ulanishni uzish</Button>}
      </div>
    </Section>
  )
}

function DesktopImport() {
  const qc = useQueryClient()
  const ref = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [profiles, setProfiles] = useState<{ id: string; name: string }[] | null>(null)
  const [result, setResult] = useState<any>(null)

  async function run(f: File, profileId?: string) {
    setBusy(true)
    const fd = new FormData()
    fd.append('file', f)
    if (profileId) fd.append('profileId', profileId)
    try {
      const res = await buxApi.post('/settings/import-desktop', fd)
      setResult(res.data.data); setProfiles(null); qc.invalidateQueries({ queryKey: ['bux'] })
    } catch (err: any) {
      if (err?.response?.status === 409 && err.response.data?.profiles) setProfiles(err.response.data.profiles)
      else toast.error(errMsg(err))
    } finally { setBusy(false); if (ref.current) ref.current.value = '' }
  }

  return (
    <Section icon={<HardDriveDownload className="w-5 h-5" />} title="Desktop AvtoETTN'dan ko'chirish" text="Kompyuterdagi dasturning db.json faylidan mashinalar, mijozlar, fakturalar va reyslar tarixi bir marta import qilinadi. Takrorlar o'tkazib yuboriladi.">
      <input ref={ref} type="file" accept=".json,application/json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) { setFile(f); run(f) } }} />
      <div className="rounded-xl ring-1 ring-dashed ring-slate-300 bg-slate-50/60 p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1 text-sm text-slate-600 leading-relaxed">
          Fayl odatda shu joyda: <code className="px-1.5 py-0.5 rounded bg-white ring-1 ring-slate-200 text-xs">%APPDATA%\avtottn\db.json</code>
          <p className="text-xs text-slate-500 mt-1">Windows: Win+R → <b>%APPDATA%\avtottn</b> → Enter</p>
        </div>
        <Button variant="primary" loading={busy} icon={<Upload className="w-4 h-4" />} onClick={() => ref.current?.click()}>db.json tanlash</Button>
      </div>
      {result && (
        <div className="mt-4 rounded-xl bg-emerald-50 ring-1 ring-emerald-200 p-4 bux-pop">
          <p className="font-medium text-emerald-800 flex items-center gap-2"><CheckCircle2 className="w-4 h-4" /> Import yakunlandi{result.profile ? ` — ${result.profile}` : ''}</p>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-3 text-sm">
            {[['Mashina', result.vehicles], ['Mijoz', result.customers], ['Faktura', result.invoices], ['Reys', result.trips], ["O'tkazildi", result.skipped]].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-white/70 px-3 py-2"><p className="text-lg font-semibold text-slate-900 tabular-nums">{v}</p><p className="text-xs text-slate-500">{k}</p></div>
            ))}
          </div>
        </div>
      )}
      <Modal open={!!profiles} onClose={() => setProfiles(null)} size="sm" title="Qaysi kompaniyani import qilamiz?" subtitle="Faylda bir nechta kompaniya profili bor">
        <div className="space-y-2">
          {profiles?.map(p => (
            <button key={p.id} disabled={busy} onClick={() => file && run(file, p.id)}
              className="w-full flex items-center justify-between px-4 py-3 rounded-xl ring-1 ring-slate-200 hover:ring-indigo-300 hover:bg-indigo-50/50 text-left transition-all">
              <span className="font-medium text-slate-800">{p.name || p.id}</span>
              {busy ? <Loader2 className="w-4 h-4 animate-spin text-slate-400" /> : <span className="text-xs text-indigo-600">Tanlash →</span>}
            </button>
          ))}
        </div>
      </Modal>
    </Section>
  )
}
