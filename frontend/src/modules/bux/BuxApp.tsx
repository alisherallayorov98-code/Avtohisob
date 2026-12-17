import { useState, useEffect } from 'react'
import { Routes, Route, NavLink, useNavigate, Navigate, Link } from 'react-router-dom'
import {
  Calculator, LayoutDashboard, FileText, Truck, Users, BarChart3, FolderArchive, Settings, UserCog,
  LogOut, Menu, X, Lock, ArrowLeft, CalendarDays, ShieldCheck,
} from 'lucide-react'
import { useBuxAuthStore } from './stores/buxAuthStore'
import { useAuthStore } from '../../stores/authStore'
import { fmtDay, uzToday, ROLE_LABEL } from './lib/format'
import { cx } from './ui/kit'
import DashboardPage from './pages/DashboardPage'
import InvoicesPage from './pages/InvoicesPage'
import VehiclesPage from './pages/VehiclesPage'
import CustomersPage from './pages/CustomersPage'
import ReportPage from './pages/ReportPage'
import BatchesPage from './pages/BatchesPage'
import TtyPage from './pages/TtyPage'
import SettingsPage from './pages/SettingsPage'
import UsersPage from './pages/UsersPage'
import './ui/bux.css'

const ALL_CAPS = ['ettn.view', 'ettn.manage', 'settings.manage', 'users.manage']

/** Joriy foydalanuvchi imkoniyatlari (asosiy AutoHisob admini — hammasi) */
export function useBuxCan() {
  const { user } = useBuxAuthStore()
  const { user: mainUser, isAuthenticated: mainAuth } = useAuthStore()
  const isMainAdmin = mainAuth && (mainUser?.role === 'admin' || mainUser?.role === 'super_admin')
  const caps = isMainAdmin ? ALL_CAPS : (user?.capabilities ?? [])
  return (cap: string) => caps.includes(cap)
}

const NAV = [
  {
    title: 'ETTN · Yuk xatlari', items: [
      { to: '/bux', end: true, label: 'Bosh sahifa', icon: LayoutDashboard, cap: 'ettn.view' },
      { to: '/bux/ettn/fakturalar', label: 'Hisob-fakturalar', icon: FileText, cap: 'ettn.view' },
      { to: '/bux/ettn/fayllar', label: 'Yaratilgan fayllar', icon: FolderArchive, cap: 'ettn.view' },
      { to: '/bux/ettn/tty', label: 'TTY nazorati', icon: ShieldCheck, cap: 'ettn.view' },
      { to: '/bux/ettn/hisobot', label: 'Reyslar hisoboti', icon: BarChart3, cap: 'ettn.view' },
      { to: '/bux/ettn/mashinalar', label: 'Mashinalar', icon: Truck, cap: 'ettn.view' },
      { to: '/bux/ettn/mijozlar', label: 'Mijozlar', icon: Users, cap: 'ettn.view' },
    ],
  },
  {
    title: 'Boshqaruv', items: [
      { to: '/bux/xodimlar', label: 'Xodimlar', icon: UserCog, cap: 'users.manage' },
      { to: '/bux/sozlamalar', label: 'Sozlamalar', icon: Settings, cap: 'settings.manage' },
    ],
  },
]

function NoAccess() {
  return (
    <div className="flex flex-col items-center justify-center gap-2 text-center py-24">
      <Lock className="w-8 h-8 text-slate-300" />
      <p className="text-slate-700 font-medium">Bu bo'lim uchun ruxsatingiz yo'q</p>
      <p className="text-sm text-slate-500">Kerak bo'lsa administratordan rolingizni o'zgartirishni so'rang.</p>
    </div>
  )
}

export default function BuxApp() {
  const navigate = useNavigate()
  const { user: buxUser, isAuthenticated: buxAuth, logout: buxLogout, refreshMe } = useBuxAuthStore()
  const { user: mainUser, isAuthenticated: mainAuth } = useAuthStore()
  const [mobileOpen, setMobileOpen] = useState(false)
  const can = useBuxCan()

  const isMainAdmin = mainAuth && (mainUser?.role === 'admin' || mainUser?.role === 'super_admin')
  useEffect(() => { if (buxAuth || isMainAdmin) refreshMe() }, [buxAuth, isMainAdmin, refreshMe])

  if (!isMainAdmin && !buxAuth) return <Navigate to="/bux/login" replace />

  const name = isMainAdmin ? (mainUser?.fullName || mainUser?.email || 'Administrator') : (buxUser?.fullName || '')
  const role = isMainAdmin ? 'admin' : (buxUser?.role || 'viewer')
  const company = buxUser?.companyName
  const guard = (cap: string, el: React.ReactElement) => (can(cap) ? el : <NoAccess />)

  function logout() {
    buxLogout()
    navigate(isMainAdmin ? '/' : '/bux/login')
  }

  const sidebar = (
    <div className="h-full flex flex-col">
      <div className="px-5 pt-5 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/30"><Calculator className="w-5 h-5" /></div>
          <div className="min-w-0">
            <p className="font-semibold text-slate-900 leading-tight">Buxgalteriya</p>
            <p className="text-xs text-slate-500 truncate">{company || 'AutoHisob'}</p>
          </div>
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto bux-scroll px-3 pb-4 space-y-6">
        {NAV.map(group => {
          const items = group.items.filter(i => can(i.cap))
          if (!items.length) return null
          return (
            <div key={group.title}>
              <p className="px-3 mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">{group.title}</p>
              <div className="space-y-0.5">
                {items.map(({ to, end, label, icon: Icon }) => (
                  <NavLink key={to} to={to} end={end} onClick={() => setMobileOpen(false)}
                    className={({ isActive }) => cx('group flex items-center gap-3 px-3 h-9 rounded-xl text-sm transition-all',
                      isActive ? 'bg-indigo-50 text-indigo-700 font-medium ring-1 ring-inset ring-indigo-100' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900')}>
                    {({ isActive }) => (<>
                      <Icon className={cx('w-[18px] h-[18px] shrink-0', isActive ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-600')} />
                      {label}
                    </>)}
                  </NavLink>
                ))}
              </div>
            </div>
          )
        })}
      </nav>
      <div className="p-3 border-t border-slate-100 space-y-1">
        {isMainAdmin && (
          <Link to="/" className="flex items-center gap-3 px-3 h-9 rounded-xl text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="w-4 h-4 text-slate-400" /> AutoHisob'ga qaytish</Link>
        )}
        <div className="flex items-center gap-3 px-3 py-2">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-slate-700 to-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
            {name.split(/\s+/).map(s => s[0]).slice(0, 2).join('').toUpperCase() || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-slate-800 truncate">{name}</p>
            <p className="text-xs text-slate-500">{ROLE_LABEL[role] || role}</p>
          </div>
          {!isMainAdmin && (
            <button onClick={logout} title="Chiqish" className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"><LogOut className="w-4 h-4" /></button>
          )}
        </div>
      </div>
    </div>
  )

  return (
    <div className="bux-app flex h-screen overflow-hidden bg-slate-50">
      {mobileOpen && <div className="md:hidden fixed inset-0 bg-slate-900/40 z-30 bux-fade" onClick={() => setMobileOpen(false)} />}
      <aside className={cx('fixed md:relative z-40 h-full w-64 bg-white border-r border-slate-200/80 shrink-0 transition-transform duration-200',
        mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0')}>
        {sidebar}
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 flex items-center justify-between gap-4 px-4 md:px-8 bg-white/70 backdrop-blur border-b border-slate-200/70">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileOpen(v => !v)} className="md:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100">
              {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <span className="text-sm text-slate-500 hidden sm:inline">Buxgalteriya <span className="text-slate-300 mx-1.5">/</span> <span className="text-slate-800 font-medium">ETTN</span></span>
          </div>
          <span className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg px-2.5 h-7">
            <CalendarDays className="w-3.5 h-3.5 text-slate-400" /> {fmtDay(uzToday())}
          </span>
        </header>
        <main className="flex-1 overflow-y-auto bux-scroll bux-grid-bg">
          <div className="max-w-[1400px] mx-auto px-4 md:px-8 py-6 md:py-8">
            <Routes>
              <Route index element={guard('ettn.view', <DashboardPage />)} />
              <Route path="ettn/fakturalar" element={guard('ettn.view', <InvoicesPage />)} />
              <Route path="ettn/fayllar" element={guard('ettn.view', <BatchesPage />)} />
              <Route path="ettn/tty" element={guard('ettn.view', <TtyPage />)} />
              <Route path="ettn/hisobot" element={guard('ettn.view', <ReportPage />)} />
              <Route path="ettn/mashinalar" element={guard('ettn.view', <VehiclesPage />)} />
              <Route path="ettn/mijozlar" element={guard('ettn.view', <CustomersPage />)} />
              <Route path="xodimlar" element={guard('users.manage', <UsersPage />)} />
              <Route path="sozlamalar" element={guard('settings.manage', <SettingsPage />)} />
              <Route path="*" element={<Navigate to="/bux" replace />} />
            </Routes>
          </div>
        </main>
      </div>
    </div>
  )
}
