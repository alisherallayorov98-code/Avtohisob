// Sementchi — qobiq: chap menyu (guruhlar), yuqori panel (qidiruv, saqlash holati, foydalanuvchi menyusi).
// Zamonaviy, ixcham; hisob mantig'iga tegmaydi (sahifalar `children` sifatida kiradi).
import { useState, type ReactNode } from 'react'
import {
  Home, Wallet, Package, Users, Landmark, Truck, ShieldCheck, Settings, Menu, X, LogOut, ChevronDown, Languages,
  type LucideIcon,
} from 'lucide-react'
import { NavLink, useLocation } from './router'
import GlobalSearch from './components/GlobalSearch'
import { MENU_GROUPS, HOME_ITEM, SETTINGS_ITEM, titleFor, type MenuItem } from './menu'

type Lang = 'latn' | 'cyrl'

interface Props {
  lang: Lang
  setLang: (l: Lang) => void
  role: string
  userName: string
  onLogout: () => void
  appName: string
  backendOnline: boolean
  dirty: boolean
  archive?: { busy?: boolean; progress?: { done: number; total: number } | null }
  children: ReactNode
}

const GROUP_ICONS: Record<string, LucideIcon> = {
  savdo: Wallet, sement: Package, mijozlar: Users, pul: Landmark, xodimlar: Truck, nazorat: ShieldCheck,
}

const BRAND = '#0b5cad'

export default function Layout({ lang, setLang, role, userName, onLogout, appName, backendOnline, dirty, archive, children }: Props) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [userMenu, setUserMenu] = useState(false)

  // "kassir" — sotuvchi bilan bir xil ko'rinishga ega
  const eff = role === 'kassir' ? 'sotuvchi' : role
  const allowed = (i: MenuItem) => i.roles.includes(eff) || i.roles.includes(role)
  const groups = MENU_GROUPS
    .map(g => ({ ...g, items: g.items.filter(allowed) }))
    .filter(g => g.items.length > 0)
  const title = titleFor(pathname, lang) || 'Sementchi'

  const linkCls = (active: boolean) =>
    `flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-colors ${
      active ? 'bg-sky-50 text-sky-800 font-semibold' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`

  const Item = ({ item, icon: Icon }: { item: MenuItem; icon?: LucideIcon }) => {
    const active = pathname === item.path
    return (
      <NavLink to={item.path} end onClick={() => setOpen(false)} className={linkCls(active)}>
        {Icon ? <Icon className="w-4 h-4 shrink-0" /> : <span className="w-4 shrink-0" />}
        <span className="truncate">{item[lang]}</span>
      </NavLink>
    )
  }

  const sidebar = (
    <nav className="flex flex-col h-full overflow-y-auto py-3 px-2.5">
      {allowed(HOME_ITEM) && <Item item={HOME_ITEM} icon={Home} />}
      {groups.map(g => {
        const GIcon = GROUP_ICONS[g.key]
        return (
          <div key={g.key} className="mt-4">
            <div className="flex items-center gap-1.5 px-3 mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {GIcon && <GIcon className="w-3.5 h-3.5" />}{g[lang]}
            </div>
            {g.items.map(i => <Item key={i.path} item={i} />)}
          </div>
        )
      })}
      {allowed(SETTINGS_ITEM) && (
        <div className="mt-auto pt-4 border-t border-slate-200 mt-6">
          <Item item={SETTINGS_ITEM} icon={Settings} />
        </div>
      )}
    </nav>
  )

  const status = !backendOnline
    ? <span title="Server bilan aloqa yo'q. Yozuvlar saqlanmayapti — qayta urinilmoqda." className="text-xs font-semibold text-white bg-red-600 rounded-full px-3 py-1">⚠ Saqlanmadi — qayta urinilmoqda</span>
    : dirty
      ? <span className="flex items-center gap-1.5 text-xs text-slate-500" title="O'zgarishlar serverga yozilmoqda."><i className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />Saqlanmoqda…</span>
      : <span className="flex items-center gap-1.5 text-xs text-slate-500" title="Barcha o'zgarishlar serverga saqlandi."><i className="w-2 h-2 rounded-full bg-emerald-500" />Saqlandi</span>

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800" style={{ fontFamily: 'Inter, system-ui, sans-serif' }}>
      {/* Yuqori panel */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 flex items-center gap-3 px-3 lg:px-5">
        <button className="lg:hidden p-1.5 rounded-md hover:bg-slate-100" onClick={() => setOpen(v => !v)} aria-label="Menyu">
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
        <div className="flex items-center gap-2 lg:w-52 shrink-0">
          <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-sm font-bold" style={{ background: BRAND }}>S</div>
          <span className="font-bold text-slate-900 truncate">{appName}</span>
        </div>
        <div className="sm-search flex-1 max-w-xl hidden sm:block"><GlobalSearch /></div>
        <div className="ml-auto flex items-center gap-3">
          {archive?.busy && (
            <span className="hidden md:inline text-xs text-slate-500" title="Ma'lumot kompyuteringizdagi arxiv papkasiga yozilmoqda">
              💾 Arxiv{archive.progress ? ` ${archive.progress.done}/${archive.progress.total}` : '…'}
            </span>
          )}
          {status}
          <div className="relative">
            <button onClick={() => setUserMenu(v => !v)} className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-full hover:bg-slate-100">
              <span className="w-7 h-7 rounded-full bg-sky-100 text-sky-800 text-xs font-bold flex items-center justify-center">
                {(userName || '?').slice(0, 1).toUpperCase()}
              </span>
              <span className="hidden md:block text-sm font-medium">{userName}</span>
              <span className="hidden md:block text-[10px] uppercase bg-slate-100 text-slate-500 rounded px-1.5 py-0.5">{role}</span>
              <ChevronDown className="w-4 h-4 text-slate-400" />
            </button>
            {userMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setUserMenu(false)} />
                <div className="absolute right-0 mt-1 w-52 z-50 bg-white border border-slate-200 rounded-xl shadow-lg py-1">
                  <button
                    onClick={() => { setLang(lang === 'latn' ? 'cyrl' : 'latn'); setUserMenu(false) }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-slate-50 text-left"
                  >
                    <Languages className="w-4 h-4 text-slate-400" />
                    {lang === 'latn' ? 'Кирилл алифбоси' : 'Lotin alifbosi'}
                  </button>
                  <button onClick={onLogout} className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-red-50 text-red-600 text-left">
                    <LogOut className="w-4 h-4" />Chiqish
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="flex">
        {/* Chap menyu: katta ekranda doimiy, telefonda ochiladi */}
        <aside className="hidden lg:block w-60 shrink-0 sticky top-14 h-[calc(100vh-3.5rem)] bg-white border-r border-slate-200">{sidebar}</aside>
        {open && (
          <div className="lg:hidden fixed inset-0 top-14 z-20 flex">
            <aside className="w-64 bg-white border-r border-slate-200 shadow-xl">{sidebar}</aside>
            <div className="flex-1 bg-black/30" onClick={() => setOpen(false)} />
          </div>
        )}

        <main className="flex-1 min-w-0 p-4 lg:p-6">
          <h1 className="text-xl font-bold text-slate-900 mb-4">{title}</h1>
          <div className="bg-white border border-slate-200 rounded-xl p-4 lg:p-5 shadow-sm overflow-x-auto">{children}</div>
        </main>
      </div>
    </div>
  )
}
