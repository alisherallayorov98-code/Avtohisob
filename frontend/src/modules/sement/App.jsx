import { useState } from 'react';
import { Routes, Route, useLocation, useNavigate } from './router';
import { canOpen, pageExists } from './menu';
import { useData } from './context/DataContext';
import { useAutoArchive } from './hooks/useAutoArchive';
import StockCount from './pages/StockCount';
import ConnectionBlock from './components/ConnectionBlock';

// Pages
import Login         from './pages/Login';
import Settings      from './pages/Settings';
import Dashboard     from './pages/Dashboard';
import Layout        from './Layout';
import Reports       from './pages/Reports';
import Audit         from './pages/Audit';
import SelfAudit     from './pages/SelfAudit';
import Robot         from './pages/Robot';
import Loads         from './pages/Loads';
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
import SupplierDebts from './pages/SupplierDebts';
import Customers     from './pages/Customers';
import DayBalance    from './pages/DayBalance';
import Kassir       from './pages/Kassir';
import Tiketlar     from './pages/Tiketlar';
import Drivers      from './pages/Drivers';

// Ruxsatsiz sahifa: manzil qo'lda yozilsa ham ochilmaydi. Yangi sahifa menu.ts ga yozilmasa, hech kimga ochilmaydi.
function NoAccess({ path }) {
  const navigate = useNavigate();
  return (
    <div className="pg">
      <p className="rb-say">{pageExists(path) ? 'Bu sahifa sizga ochilmagan.' : "Bunday sahifa yo'q."}</p>
      <p>{pageExists(path) ? 'Kerak bo\'lsa, rahbaringizga ayting.' : "Manzil noto'g'ri yozilgan bo'lishi mumkin."}</p>
      <div className="pg-go ks-e"><button className="btn" onClick={() => navigate('/')}>Bosh sahifaga o'tish</button></div>
    </div>
  );
}

function App() {
  const { pathname } = useLocation();
  const [lang, setLang] = useState('latn');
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
    return <ConnectionBlock onLogout={logout} />;
  }

  return (
    <Layout
      lang={lang} setLang={setLang}
      role={currentUser.role} userName={currentUser.name}
      onLogout={logout} appName={appSettings.appName || 'Sementchi'}
      backendOnline={backendOnline} dirty={dirty} archive={archive}
    >
            {!canOpen(pathname, currentUser.role) ? <NoAccess path={pathname} /> : <Routes>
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
              <Route path="/egasiz"         element={<Loads />} />
              <Route path="/sanash"         element={<StockCount />} />
              <Route path="/supplier_debts" element={<SupplierDebts />} />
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
              <Route path="/robot"          element={<Robot />} />
              <Route path="/tekshiruv"      element={<SelfAudit />} />
              <Route path="/settings"       element={<Settings       lang={lang} />} />
            </Routes>}
    </Layout>
  );
}
export default App;
