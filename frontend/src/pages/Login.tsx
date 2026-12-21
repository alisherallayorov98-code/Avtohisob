import { useState } from 'react'
import { Navigate, Link } from 'react-router-dom'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import toast from 'react-hot-toast'
import { Truck, Eye, EyeOff, Shield, Leaf, ArrowRight, ShoppingCart, Calculator, Package } from 'lucide-react'
import { useAuthStore } from '../stores/authStore'
import api from '../lib/api'
import Button from '../components/ui/Button'
import Input from '../components/ui/Input'

interface LoginForm { email: string; password: string }

export default function Login() {
  const { t } = useTranslation()
  const { login, isAuthenticated, isLoading } = useAuthStore()
  const [showPassword, setShowPassword] = useState(false)
  const [twoFactorRequired, setTwoFactorRequired] = useState(false)
  const [totpCode, setTotpCode] = useState('')
  const [totpLoading, setTotpLoading] = useState(false)
  const [pendingCredentials, setPendingCredentials] = useState<{ email: string; password: string } | null>(null)

  const { register, handleSubmit, formState: { errors } } = useForm<LoginForm>()
  const user = useAuthStore(s => s.user)

  if (isAuthenticated) {
    if (user?.role === 'ekohisob_user') return <Navigate to="/ekohisob" replace />
    return <Navigate to={user?.role === 'super_admin' ? '/admin' : '/'} replace />
  }

  const onSubmit = async (data: LoginForm) => {
    try {
      // First attempt — check if 2FA is needed
      const res = await api.post('/auth/login', { email: data.email, password: data.password })
      if (res.data.requiresTwoFactor) {
        setPendingCredentials(data)
        setTwoFactorRequired(true)
        return
      }
      // Normal login via store (updates state)
      await login(data.email, data.password)
      toast.success(t('auth.loginSuccess'))
    } catch (err: any) {
      toast.error(err.response?.data?.error || t('auth.loginError'))
    }
  }

  const onSubmit2FA = async () => {
    if (!pendingCredentials || !totpCode) return
    setTotpLoading(true)
    try {
      const res = await api.post('/auth/login', {
        email: pendingCredentials.email,
        password: pendingCredentials.password,
        totpCode,
      })
      const { user, accessToken, refreshToken } = res.data.data
      localStorage.setItem('accessToken', accessToken)
      localStorage.setItem('refreshToken', refreshToken)
      useAuthStore.setState({ user, accessToken, isAuthenticated: true })
      toast.success(t('auth.loginSuccess'))
    } catch (err: any) {
      toast.error(err.response?.data?.error || t('auth.totpInvalid'))
    } finally {
      setTotpLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-blue-900 to-gray-900 flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-8">
          <div className="flex flex-col items-center mb-8">
            <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center mb-4 shadow-lg">
              <Truck className="w-9 h-9 text-white" />
            </div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
              {twoFactorRequired ? t('auth.twoFactorTitle') : t('auth.appName')}
            </h1>
            <p className="text-gray-500 dark:text-gray-400 text-sm mt-1">
              {twoFactorRequired ? t('auth.twoFactorSubtitle') : t('auth.appSubtitle')}
            </p>
          </div>

          {twoFactorRequired ? (
            <div className="space-y-5">
              <div className="flex items-center justify-center">
                <div className="p-4 bg-blue-50 dark:bg-blue-900/20 rounded-2xl">
                  <Shield className="w-10 h-10 text-blue-600 dark:text-blue-400" />
                </div>
              </div>

              <div>
                <label htmlFor="totp-code" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('auth.totpInputLabel')}
                </label>
                <input
                  id="totp-code"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  value={totpCode}
                  onChange={e => setTotpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full px-4 py-3 text-center text-2xl font-mono tracking-[0.5em] border border-gray-300 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  autoFocus
                  aria-label={t('auth.totpAriaLabel')}
                />
              </div>

              <Button
                type="button"
                className="w-full"
                size="lg"
                loading={totpLoading}
                onClick={onSubmit2FA}
                disabled={totpCode.length !== 6}
              >
                {t('auth.confirm')}
              </Button>

              <button
                type="button"
                onClick={() => { setTwoFactorRequired(false); setTotpCode('') }}
                className="w-full text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 text-center mt-2"
              >
                {t('auth.back')}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              <Input
                label={t('auth.emailOrPhone')}
                placeholder={t('auth.loginPlaceholderShort')}
                error={errors.email?.message}
                {...register('email', {
                  required: t('auth.loginRequired'),
                })}
              />

              <div className="flex flex-col gap-1">
                <label className="text-sm font-medium text-gray-700 dark:text-gray-300">{t('auth.password')}</label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white pr-10 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    {...register('password', { required: t('auth.passwordRequired'), minLength: { value: 8, message: t('auth.passwordMinLength') } })}
                  />
                  <button type="button" onClick={() => setShowPassword(!showPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {errors.password && <span className="text-xs text-red-500">{errors.password.message}</span>}
              </div>

              <div className="flex justify-end">
                <Link to="/forgot-password" className="text-xs text-blue-600 hover:underline dark:text-blue-400">
                  {t('auth.forgotPassword')}
                </Link>
              </div>

              <Button type="submit" className="w-full" size="lg" loading={isLoading}>
                {t('auth.login')}
              </Button>
            </form>
          )}

          {/* EkoHisob modyuliga o'tish — inspektorlar/boshliqlar uchun */}
          <div className="mt-6 pt-5 border-t border-gray-100 dark:border-gray-700">
            <Link
              to="/ekohisob/login"
              className="group flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-green-50 to-emerald-50 dark:from-green-900/20 dark:to-emerald-900/20 border border-green-200 dark:border-green-800 hover:from-green-100 hover:to-emerald-100 hover:border-green-300 dark:hover:border-green-700 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-green-500 to-emerald-600 flex items-center justify-center shadow-sm shrink-0">
                  <Leaf className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">EkoHisob</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Chiqindi to'lovlari · inspektorlar uchun</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-green-600 dark:text-green-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </Link>
          </div>

          {/* Savdo modyuliga o'tish — ombor va savdo hisobi */}
          <div className="mt-3">
            <Link
              to="/savdo/login"
              className="group flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-amber-50 to-stone-100 dark:from-amber-900/20 dark:to-stone-800/40 border border-amber-200 dark:border-amber-800 hover:from-amber-100 hover:to-stone-200 hover:border-amber-300 dark:hover:border-amber-700 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-amber-600 to-stone-700 flex items-center justify-center shadow-sm shrink-0">
                  <ShoppingCart className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Savdo</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Ombor va savdo hisobi</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-amber-700 dark:text-amber-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </Link>
          </div>

          {/* Buxgalteriya moduli — ETTN (yuk xatlari) */}
          <div className="mt-3">
            <Link
              to="/bux/login"
              className="group flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-indigo-50 to-violet-50 dark:from-indigo-900/20 dark:to-violet-900/20 border border-indigo-200 dark:border-indigo-800 hover:from-indigo-100 hover:to-violet-100 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-sm shrink-0">
                  <Calculator className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Buxgalteriya</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">ETTN · yuk xatlari</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </Link>
          </div>

          {/* Sement moduli — sement savdosi (alohida kirish: tashkilot + xodim + parol) */}
          <div className="mt-3">
            <Link
              to="/sement/login"
              className="group flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-slate-50 to-sky-50 dark:from-slate-800/40 dark:to-sky-900/20 border border-slate-200 dark:border-slate-700 hover:from-slate-100 hover:to-sky-100 hover:border-slate-300 dark:hover:border-slate-600 transition-all"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-slate-500 to-sky-700 flex items-center justify-center shadow-sm shrink-0">
                  <Package className="w-5 h-5 text-white" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">Sementchi</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400">Sement savdosi · hisob-kitob</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-sky-700 dark:text-sky-400 group-hover:translate-x-0.5 transition-transform shrink-0" />
            </Link>
          </div>

          <p className="mt-6 text-center text-xs text-gray-400">
            {t('auth.appFooter')}
          </p>
        </div>
      </div>
    </div>
  )
}
