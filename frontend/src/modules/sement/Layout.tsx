// Sementchi — qobiq: chap menyu, yuqori panel (qidiruv, saqlash holati, foydalanuvchi), telefonda pastki tugmalar.
// Hisob mantig'iga tegmaydi (sahifalar `children` sifatida kiradi).
import { useEffect, useState, type ReactNode } from 'react'
import {
  Home, Wallet, Package, Users, Landmark, Truck, ShieldCheck, Settings, Menu, X, LogOut, ChevronDown, Languages, FileText,
  type LucideIcon,
} from 'lucide-react'
import { NavLink, useLocation } from './router'
import GlobalSearch from './components/GlobalSearch'
import { MENU_GROUPS, HOME_ITEM, SETTINGS_ITEM, ALL_ITEMS, canOpen, type MenuItem } from './menu'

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

// Telefonda pastdagi eng kerakli tugmalar
const TABS: { path: string; latn: string; cyrl: string; icon: LucideIcon }[] = [
  { path: '/', latn: 'Bosh', cyrl: 'Бош', icon: Home },
  { path: '/kassir', latn: 'Kassir', cyrl: 'Кассир', icon: Wallet },
  { path: '/distribution', latn: 'Sotish', cyrl: 'Сотиш', icon: Package },
  { path: '/debts', latn: 'Qarzlar', cyrl: 'Қарзлар', icon: FileText },
]

export default function Layout({ lang, setLang, role, userName, onLogout, appName, backendOnline, dirty, archive, children }: Props) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [userMenu, setUserMenu] = useState(false)
  const activeGroup = MENU_GROUPS.find(g => g.items.some(i => i.path === pathname))?.key
  const [groupsOpen, setGroupsOpen] = useState<Record<string, boolean>>({ savdo: true })

  const allowed = (i: MenuItem) => canOpen(i.path, role)
  const groups = MENU_GROUPS.map(g => ({ ...g, items: g.items.filter(allowed) })).filter(g => g.items.length > 0)
  const page = canOpen(pathname, role) ? ALL_ITEMS.find(i => i.path === (pathname.replace(/\/+$/, '') || '/')) : undefined
  const isHome = pathname === '/' || pathname === '/login'

  // Ctrl+K — qidiruv maydoniga
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        document.querySelector<HTMLInputElement>('.sement-root .sm-search input')?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const Item = ({ item, icon: Icon }: { item: MenuItem; icon?: LucideIcon }) => (
    <NavLink to={item.path} end onClick={() => setOpen(false)} className={`sm-nav ${pathname === item.path ? 'on' : ''} ${Icon ? '' : 'sub'}`}>
      {Icon && <Icon size={18} strokeWidth={1.7} />}
      <span>{item[lang]}</span>
    </NavLink>
  )

  const sidebar = (
    <nav className="sm-side">
      {allowed(HOME_ITEM) && <Item item={HOME_ITEM} icon={Home} />}
      {groups.map(g => {
        const GIcon = GROUP_ICONS[g.key]
        const isOpen = groupsOpen[g.key] ?? g.key === activeGroup
        return (
          <div key={g.key}>
            <button type="button" className={`sm-nav ${!isOpen && g.key === activeGroup ? 'on' : ''}`} aria-expanded={isOpen}
              onClick={() => setGroupsOpen(s => ({ ...s, [g.key]: !isOpen }))}>
              {GIcon && <GIcon size={18} strokeWidth={1.7} />}<span>{g[lang]}</span>
              <ChevronDown size={15} className="chev" style={{ transform: isOpen ? 'rotate(180deg)' : undefined }} />
            </button>
            {isOpen && g.items.map(i => <Item key={i.path} item={i} />)}
          </div>
        )
      })}
      {allowed(SETTINGS_ITEM) && <Item item={SETTINGS_ITEM} icon={Settings} />}
    </nav>
  )

  const status = !backendOnline
    ? <span title="Server bilan aloqa yo'q. Yozuvlar saqlanmayapti — qayta urinilmoqda." className="sm-status bad">Saqlanmadi, qayta urinilmoqda</span>
    : dirty
      ? <span className="sm-status" title="O'zgarishlar serverga yozilmoqda."><i className="wait" /><span>Saqlanmoqda…</span></span>
      : <span className="sm-status" title="Barcha o'zgarishlar serverga saqlandi."><i /><span>Saqlandi</span></span>

  return (
    <div className="sm-app">
      <aside className="sm-aside">
        <div className="sm-brand"><Logo /><span>{appName}</span></div>
        {sidebar}
      </aside>

      {open && (
        <div className="sm-drawer">
          <div className="sm-drawer-in">
            <div className="sm-brand"><Logo /><span>{appName}</span>
              <button className="sm-ib" style={{ marginLeft: 'auto' }} onClick={() => setOpen(false)} aria-label="Yopish"><X size={20} /></button>
            </div>
            {sidebar}
          </div>
          <div className="sm-veil" onClick={() => setOpen(false)} />
        </div>
      )}

      <div className="sm-body">
        <header className="sm-head">
          <button className="sm-ib sm-phone" onClick={() => setOpen(true)} aria-label="Menyu"><Menu size={20} /></button>
          <div className="sm-search"><GlobalSearch /></div>
          <div className="sm-head-r">
            {archive?.busy && (
              <span className="sm-status" title="Ma'lumot kompyuteringizdagi arxiv papkasiga yozilmoqda">
                <span>Arxiv{archive.progress ? ` ${archive.progress.done}/${archive.progress.total}` : '…'}</span>
              </span>
            )}
            {status}
            <div style={{ position: 'relative' }}>
              <button onClick={() => setUserMenu(v => !v)} className="sm-user" aria-label="Foydalanuvchi menyusi">
                <b>{(userName || '?').slice(0, 1).toUpperCase()}</b><span>{userName}</span><ChevronDown size={15} />
              </button>
              {userMenu && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setUserMenu(false)} />
                  <div className="sm-pop">
                    <div className="sm-pop-who">{userName} · {role}</div>
                    <button onClick={() => { setLang(lang === 'latn' ? 'cyrl' : 'latn'); setUserMenu(false) }}>
                      <Languages size={17} />{lang === 'latn' ? 'Кирилл алифбоси' : 'Lotin alifbosi'}
                    </button>
                    <button onClick={onLogout} className="red"><LogOut size={17} />Chiqish</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="sm-main">
          {!isHome && (
            <div className="sm-title">
              <h1>{page?.[lang] || 'Sementchi'}</h1>
              {page?.hint && <p>{page.hint[lang === 'cyrl' ? 1 : 0]}</p>}
            </div>
          )}
          <div className={isHome ? '' : 'sm-page'}>{children}</div>
        </main>
      </div>

      <nav className="sm-tabs">
        {TABS.filter(t => canOpen(t.path, role)).map(t => (
          <NavLink key={t.path} to={t.path} end className={pathname === t.path ? 'on' : ''}><t.icon size={21} strokeWidth={1.7} />{t[lang]}</NavLink>
        ))}
        <button onClick={() => setOpen(true)}><Menu size={21} strokeWidth={1.7} />{lang === 'latn' ? 'Menyu' : 'Меню'}</button>
      </nav>
    </div>
  )
}

function Logo() {
  return (
    <svg viewBox="0 0 22 26" width="20" height="24" aria-hidden="true">
      <path d="M2 6 11 1l9 5v12l-6 4v3H8v-3l-6-4z" fill="#141619" /><path d="M2 12h18v6l-6 4H8l-6-4z" fill="#0b5cad" />
    </svg>
  )
}
