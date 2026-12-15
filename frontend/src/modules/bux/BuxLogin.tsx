import { useState, useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { Calculator, Eye, EyeOff, FileSpreadsheet, Truck, FileText, ArrowLeft } from 'lucide-react'
import toast from 'react-hot-toast'
import { useBuxAuthStore } from './stores/buxAuthStore'
import { useAuthStore } from '../../stores/authStore'
import { errMsg } from './lib/buxApi'
import { Button, Input, Field } from './ui/kit'
import './ui/bux.css'

export default function BuxLogin() {
  const navigate = useNavigate()
  const { login, isAuthenticated, isLoading } = useBuxAuthStore()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)

  // AutoHisob admini asosiy hisob bilan kirgan bo'lsa — parol so'ralmaydi
  const { user: mainUser, isAuthenticated: mainAuth } = useAuthStore()
  const isMainAdmin = mainAuth && (mainUser?.role === 'admin' || mainUser?.role === 'super_admin')
  useEffect(() => { if (isAuthenticated || isMainAdmin) navigate('/bux', { replace: true }) }, [isAuthenticated, isMainAdmin, navigate])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim() || !password) { toast.error('Login va parolni kiriting'); return }
    try {
      await login(email.trim(), password)
      navigate('/bux', { replace: true })
    } catch (err) { toast.error(errMsg(err, "Login yoki parol noto'g'ri")) }
  }

  const features = [
    { icon: FileText, title: 'PDF fakturadan avtomatik', text: "Didox/Roaming hisob-fakturalari (ZIP ham) bir zumda o'qiladi" },
    { icon: Truck, title: "Aqlli taqsimot", text: "Yuk mashinalarga sig'im, reys limiti va yuk turiga qarab bo'linadi" },
    { icon: FileSpreadsheet, title: 'Tayyor ETTN fayli', text: 'ELEX/Didox importiga mos Excel — bitta tugma bilan' },
  ]

  return (
    <div className="bux-app min-h-screen grid lg:grid-cols-[1.1fr_1fr] bg-white">
      <div className="hidden lg:flex relative overflow-hidden bg-gradient-to-br from-indigo-950 via-indigo-900 to-violet-900 text-white p-12 flex-col justify-between">
        <div className="absolute -top-40 -right-40 w-[520px] h-[520px] rounded-full bg-violet-500/20 blur-3xl" />
        <div className="absolute -bottom-48 -left-24 w-[460px] h-[460px] rounded-full bg-indigo-400/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-white/10 ring-1 ring-white/20 flex items-center justify-center backdrop-blur"><Calculator className="w-5 h-5" /></div>
          <div>
            <p className="font-semibold leading-tight">Buxgalteriya</p>
            <p className="text-xs text-indigo-200">AutoHisob platformasi</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold tracking-tight leading-[1.15]">Yuk xatlari endi<br /><span className="text-transparent bg-clip-text bg-gradient-to-r from-indigo-200 to-fuchsia-200">daqiqalarda tayyor.</span></h1>
          <p className="mt-4 text-indigo-200/90 leading-relaxed">Hisob-fakturadan elektron TTN gacha — qo'lda ko'chirishsiz, xatosiz.</p>
          <div className="mt-10 space-y-5">
            {features.map(f => (
              <div key={f.title} className="flex gap-4">
                <div className="w-10 h-10 rounded-xl bg-white/10 ring-1 ring-white/15 flex items-center justify-center shrink-0"><f.icon className="w-5 h-5 text-indigo-100" /></div>
                <div>
                  <p className="font-medium">{f.title}</p>
                  <p className="text-sm text-indigo-200/80">{f.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-indigo-300/70">© {new Date().getFullYear()} AutoHisob</p>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12 bux-grid-bg">
        <div className="w-full max-w-sm bux-rise">
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30"><Calculator className="w-5 h-5" /></div>
            <p className="font-semibold text-slate-900">Buxgalteriya</p>
          </div>
          <h2 className="text-2xl font-semibold text-slate-900 tracking-tight">Xush kelibsiz</h2>
          <p className="text-sm text-slate-500 mt-1.5 mb-8">Buxgalteriya bo'limiga kirish uchun ma'lumotlaringizni kiriting</p>
          <form onSubmit={submit} className="space-y-4">
            <Field label="Login (email yoki telefon)">
              <Input value={email} onChange={e => setEmail(e.target.value)} placeholder="hisobchi@korxona.uz" autoComplete="username" autoFocus />
            </Field>
            <Field label="Parol">
              <div className="relative">
                <Input type={show ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••" autoComplete="current-password" className="pr-10" />
                <button type="button" tabIndex={-1} onClick={() => setShow(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </Field>
            <Button type="submit" variant="primary" size="lg" loading={isLoading} className="w-full mt-2">Kirish</Button>
          </form>
          <p className="text-xs text-slate-500 mt-6 leading-relaxed">AutoHisob administratorlari asosiy hisob bilan kirgan bo'lsa, bu bo'lim to'g'ridan-to'g'ri ochiladi.</p>
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm text-indigo-600 hover:text-indigo-700 mt-6"><ArrowLeft className="w-4 h-4" /> AutoHisob'ga qaytish</Link>
        </div>
      </div>
    </div>
  )
}
