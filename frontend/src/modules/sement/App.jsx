import { useState } from 'react';
import { Routes, Route, NavLink, useLocation } from './router';
import { useData } from './context/DataContext';
import { useAutoArchive } from './hooks/useAutoArchive';
import GlobalSearch from './components/GlobalSearch';
import ConnectionBlock from './components/ConnectionBlock';

// Pages
import Login         from './pages/Login';
import Settings      from './pages/Settings';
import Dashboard     from './pages/Dashboard';
import Reports       from './pages/Reports';
import Audit         from './pages/Audit';
import SelfAudit     from './pages/SelfAudit';
import ServerStatus  from './pages/ServerStatus';
import Monitoring    from './pages/Monitoring';
import Distribution  from './pages/Distribution';
import MapPage       from './pages/MapPage';

import UmumiyMalumot from './pages/UmumiyMalumot';
import Income        from './pages/Income';
import Expense       from './pages/Expense';
import SoldTons      from './pages/SoldTons';
import Birja           from './pages/Birja';
import RecvTons      from './pages/RecvTons';
import Debts         from './pages/Debts';
import Advances      from './pages/Advances';
import IncomeBank    from './pages/IncomeBank';
import IncomeClick   from './pages/IncomeClick';
import WorkerSalary  from './pages/WorkerSalary';
import TelegramOrder from './pages/TelegramOrder';
import Customers     from './pages/Customers';
import DayBalance    from './pages/DayBalance';
import Kassir       from './pages/Kassir';
import Tiketlar     from './pages/Tiketlar';
import Drivers      from './pages/Drivers';

// ─── Menyu ro'yxati ──────────────────────────────────────────────────────────
const FULL_MENU = [
  { path: '/',               latn: "🏠 Bosh sahifa",        cyrl: "🏠 Бош саҳифа",        roles: ['admin', 'sotuvchi', 'omborchi'] },
  { path: '/gen_info',       latn: "📊 Umumiy ma'lumot",     cyrl: "📊 Умумий маълумот",    roles: ['admin', 'sotuvchi', 'omborchi'] },
  { path: '/recv_tons',      latn: "Olingan tonna",         cyrl: "Олинган тонна",        roles: ['admin', 'omborchi'] },
  // Birja: tiket (shartnoma) bo'yicha sotib olingan tonna va zavod bilan
  // avtomatik solishtiruv — zavod kam/ortiq yuborganini shu yerda ko'rinadi.
  { path: '/birja',          latn: "📈 Birja (tiketlar)",     cyrl: "📈 Биржа (тикетлар)",    roles: ['admin', 'omborchi'] },
  { path: '/debts',          latn: "Qarzlar",               cyrl: "Қарзлар",              roles: ['admin', 'sotuvchi'] },
  // Avanslar ilgari menyudan olib tashlangan edi (Kassir uni almashtirgan,
  // Bosh sahifada faqat ko'rish uchun qolgan). Endi avanslar Excel'dan
  // import qilinadi — import qilinganlarni ko'rish, tekshirish va kerak
  // bo'lsa ishlatish uchun bo'limning o'zi kerak bo'lib qoldi.
  { path: '/advances',       latn: "Avanslar",              cyrl: "Аванслар",             roles: ['admin', 'sotuvchi'] },
  { path: '/kassir',         latn: "💼 Kassir",             cyrl: "💼 Кассир",             roles: ['admin', 'sotuvchi', 'kassir'] },
  { path: '/tiketlar',       latn: "🎫 Tiketlar",             cyrl: "🎫 Тикетлар",            roles: ['admin', 'sotuvchi'] },
  { path: '/drivers',        latn: "🚚 Haydovchilar",         cyrl: "🚚 Ҳайдовчилар",         roles: ['admin'] },
  { path: '/distribution',   latn: "🚛 Yuk taqsimlash",      cyrl: "🚛 Юк тақсимлаш",       roles: ['admin', 'sotuvchi', 'omborchi'] },
  { path: '/income_bank',    latn: "Kirim/Chiqim (Bank)",   cyrl: "Кирим/Чиқим (Банк)",   roles: ['admin', 'sotuvchi'] },
  { path: '/income_click',   latn: "Kirim/Chiqim (Click)",  cyrl: "Кирим/Чиқим (Клик)",   roles: ['admin', 'sotuvchi'] },
  { path: '/worker_salary',  latn: "Ishchilar oyligi",      cyrl: "Ишчилар ойлиги",       roles: ['admin'] },
  { path: '/reports',        latn: "📊 Hisobotlar",          cyrl: "📊 Ҳисоботлар",         roles: ['admin'] },
  { path: '/customers',      latn: "Mijozlar bazasi",       cyrl: "Мижозлар базаси",      roles: ['admin', 'sotuvchi'] },
  { path: '/monitoring',     latn: "🔔 Mijoz nazorati",      cyrl: "🔔 Мижоз назорати",     roles: ['admin', 'sotuvchi'] },
  { path: '/map',            latn: "🗺 Xarita",              cyrl: "🗺 Харита",             roles: ['admin', 'sotuvchi', 'omborchi'] },
  { path: '/day_balance',    latn: "Sana bo'yicha qoldiq",  cyrl: "Сана бўйича қолдиқ",   roles: ['admin', 'sotuvchi'] },
  { path: '/audit',          latn: "🔒 Nazorat (Audit)",     cyrl: "🔒 Назорат (Аудит)",    roles: ['admin'] },
  { path: '/tekshiruv',      latn: "🔍 Tekshiruv",           cyrl: "🔍 Текширув",           roles: ['admin'] },
  { path: '/settings',       latn: "Sozlamalar (Admin)",    cyrl: "Созламалар (Админ)",   roles: ['admin'] },
];

function App() {
  const [lang, setLang] = useState('latn');
  const location = useLocation();
  const data = useData();
  const { currentUser, token, logout, appSettings, backendOnline, hydrated, dirty } = data;

  // Avtomatik arxiv: mijoz ertalab kirganda butun tarix uning D diskidagi
  // papkaga Excel bo'lib yoziladi. Hook SHARTSIZ chaqiriladi (React qoidasi),
  // ishlashi esa `hydrated` ga bog'liq — ma'lumot to'liq yuklanmasdan
  // arxiv yozilsa, yarim holat to'g'ri arxiv ustiga bosilib qolardi.
  const archive = useAutoArchive(data, hydrated && !!token);

  // Token (yoki foydalanuvchi) bo'lmasa — kirish oynasi
  if (!currentUser || !token) {
    return <Login lang={lang} />;
  }

  // ── Serverdan holat YUKLANMAGAN bo'lsa — ishlashga yo'l qo'ymaymiz ────────
  // Ilgari bu holatda dastur odatdagidek ochilar, faqat kichik "Server o'chiq"
  // belgisi turardi. Xodim ishlashda davom etardi, yozuvlari esa faqat
  // brauzerda qolardi — server tiklangan zahoti holat serverdagi nusxa bilan
  // ALMASHTIRILIB, o'sha yozuvlar hech qanday ogohlantirishsiz yo'qolardi.
  // Endi kirish bloklanadi: yo'qotilgan ma'lumotdan ko'ra kutish yaxshiroq.
  if (!hydrated) {
    return <ConnectionBlock themeColor={appSettings.themeColor} onLogout={logout} />;
  }

  // Rollarga qarab menyuni filtrlash.
  // "kassir" — sotuvchi bilan bir xil ko'rinishga ega (kassa, savdo, ombor).
  const effectiveRole = currentUser.role === 'kassir' ? 'sotuvchi' : currentUser.role;
  const myMenu = FULL_MENU.filter(m => m.roles.includes(effectiveRole));

  const currentItem = myMenu.find(item => item.path === location.pathname);
  const pageTitle   = currentItem ? currentItem[lang] : "Xush Kelibsiz";

  return (
    <>
      <div className="header" style={{ background: appSettings.themeColor || '#003366', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16 }}>
        <h1 style={{ whiteSpace: 'nowrap' }}>{appSettings.appName}</h1>

        {/* Umumiy qidiruv */}
        <GlobalSearch />

        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          {/* Kesh tozalash (Ctrl+Shift+R) */}
          <button
            onClick={() => { window.location.reload(true); }}
            title="Sahifani yangilash — keshni tozalab qayta yuklash (Ctrl+Shift+R)"
            style={{ background: 'rgba(255,255,255,0.15)', border: '1px solid rgba(255,255,255,0.3)', color: '#fff', borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontSize: 12, fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: 4 }}
          >
            🔄 <span style={{ fontSize: 10, opacity: 0.85 }}>Ctrl+Shift+R</span>
          </button>

          {/* Arxiv yozilayotgani — bir necha soniya davom etadi, xodim nima
              bo'layotganini bilib tursin (jimgina qotib qolgandek tuyulmasin) */}
          {archive.busy && (
            <div title="Ma'lumot kompyuteringizdagi arxiv papkasiga yozilmoqda"
              style={{ color: '#fff', fontSize: 12, background: 'rgba(255,255,255,0.2)', padding: '4px 10px', borderRadius: 12, whiteSpace: 'nowrap' }}>
              💾 Arxiv{archive.progress ? ` ${archive.progress.done}/${archive.progress.total}` : '…'}
            </div>
          )}

          {/* Saqlash holati — xodim yozuvi serverga yetganini ko'rib tursin */}
          {!backendOnline ? (
            <div title="Server bilan aloqa yo'q. Yozuvlar saqlanmayapti — qayta urinilmoqda." style={{ color: '#fff', fontSize: 12, background: '#c62828', padding: '4px 10px', borderRadius: 12, fontWeight: 'bold' }}>
              ⚠ Saqlanmadi — qayta urinilmoqda
            </div>
          ) : dirty ? (
            <div title="O'zgarishlar serverga yozilmoqda." style={{ color: '#fff', fontSize: 12, background: 'rgba(255,255,255,0.2)', padding: '4px 10px', borderRadius: 12 }}>
              ⏳ Saqlanmoqda…
            </div>
          ) : (
            <div title="Barcha o'zgarishlar serverga saqlandi." style={{ color: '#a5d6a7', fontSize: 12, padding: '4px 10px', borderRadius: 12 }}>
              ✓ Saqlandi
            </div>
          )}
          {/* Xodim profili */}
          <div style={{ color: '#fff', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(0,0,0,0.2)', padding: '4px 12px', borderRadius: 16 }}>
            <span style={{ fontSize: 16 }}>👤</span>
            <span style={{ fontWeight: 'bold' }}>{currentUser.name}</span>
            <span style={{ opacity: 0.8, fontSize: 11, background: 'rgba(255,255,255,0.2)', padding: '2px 6px', borderRadius: 4 }}>
              {currentUser.role.toUpperCase()}
            </span>
            <button onClick={logout} style={{ background: 'transparent', border: 'none', color: '#ffcdd2', cursor: 'pointer', marginLeft: 8, fontWeight: 'bold' }}>
              Chiqish
            </button>
          </div>

          <div className="lang-switch">
            <button className={lang === 'latn' ? 'active' : ''} onClick={() => setLang('latn')}>Lotin</button>
            <button className={lang === 'cyrl' ? 'active' : ''} onClick={() => setLang('cyrl')}>Кирилл</button>
          </div>
        </div>
      </div>

      <div className="container">
        {/* ── Sidebar ── */}
        <div className="sidebar">
          <div className="menu-header">Bo'limlar</div>
          <ul className="menu-list">
            {myMenu.map((item, idx) => (
              <li key={item.path} className={location.pathname === item.path ? 'active' : ''}>
                <NavLink to={item.path} end={item.path === '/'}>{idx + 1}. {item[lang]}</NavLink>
              </li>
            ))}
          </ul>
        </div>

        {/* ── Asosiy kontent ── */}
        <div className="main-content">
          <div className="content-header"><h2>{pageTitle}</h2></div>
          <div className="content-body">
            <Routes>
              <Route path="/"               element={<Dashboard />} />
              <Route path="/login"          element={<Dashboard />} />
              <Route path="/gen_info"       element={<UmumiyMalumot  lang={lang} />} />
              <Route path="/income"         element={<Income         lang={lang} />} />
              <Route path="/expense"        element={<Expense        lang={lang} />} />
              <Route path="/sold_tons"      element={<SoldTons       lang={lang} />} />
              {/* "Sotuvlar" (/sales) bo'limi olib tashlandi: chakana sotuv Kassir
                  bo'limida, ulgurji sotuv esa "Olingan tonna" (taqsimlash) ichida
                  amalga oshiriladi — alohida ro'yxat ortiqcha edi. */}
              <Route path="/recv_tons"      element={<RecvTons       lang={lang} />} />
              <Route path="/birja"          element={<Birja />} />
              <Route path="/debts"          element={<Debts          lang={lang} />} />
              <Route path="/advances"       element={<Advances       lang={lang} />} />
              <Route path="/kassir"         element={<Kassir         lang={lang} />} />
              <Route path="/tiketlar"       element={<Tiketlar />} />
              <Route path="/drivers"         element={<Drivers        lang={lang} />} />
              <Route path="/distribution"   element={<Distribution />} />
              <Route path="/income_bank"    element={<IncomeBank     lang={lang} />} />
              <Route path="/income_click"   element={<IncomeClick    lang={lang} />} />
              <Route path="/worker_salary"  element={<WorkerSalary   lang={lang} />} />
              <Route path="/reports"        element={<Reports />} />
              {/* "Hammasidan hisobot" (/overall_report) "Hisobotlar" ichiga
                  birlashtirildi — sof kapital/balans endi shu yerda. */}
              <Route path="/customers"      element={<Customers      lang={lang} />} />
              <Route path="/monitoring"     element={<Monitoring />} />
              <Route path="/map"            element={<MapPage />} />
              <Route path="/day_balance"    element={<DayBalance     lang={lang} />} />
              <Route path="/audit"          element={<Audit />} />
              <Route path="/tekshiruv"      element={<SelfAudit />} />
              <Route path="/settings"       element={<Settings       lang={lang} />} />
            </Routes>
          </div>
        </div>
      </div>
    </>
  );
}
export default App;
