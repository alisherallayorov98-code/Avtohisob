import { lazy, Suspense } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import { useAppUpdate } from './hooks/useAppUpdate'
import { useIdleLogout } from './hooks/useIdleLogout'
import ProtectedRoute from './components/ProtectedRoute'
import AdminRoute from './components/AdminRoute'
import RoleGuard from './components/RoleGuard'
import { useAuthStore } from './stores/authStore'
import ErrorBoundary from './components/ErrorBoundary'
import Layout from './components/Layout'

// Eager — auth routes (kichik, birinchi yuklanishda kerak)
import Login from './pages/Login'
import Signup from './pages/Signup'

// Lazy — protected app routes (code-split)
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const VerifyEmail = lazy(() => import('./pages/VerifyEmail'))
const NotFound = lazy(() => import('./pages/NotFound'))

const Dashboard = lazy(() => import('./pages/Dashboard'))
const Vehicles = lazy(() => import('./pages/Vehicles'))
const VehicleDetail = lazy(() => import('./pages/VehicleDetail'))
const SpareParts = lazy(() => import('./pages/SpareParts'))
const Inventory = lazy(() => import('./pages/Inventory'))
const Maintenance = lazy(() => import('./pages/Maintenance'))
const Fuel = lazy(() => import('./pages/Fuel'))
const FuelImport = lazy(() => import('./pages/FuelImport'))
const VehicleCareTasks = lazy(() => import('./pages/VehicleCareTasks'))
const FuelMeter = lazy(() => import('./pages/FuelMeter'))
const Transfers = lazy(() => import('./pages/Transfers'))
const Reports = lazy(() => import('./pages/Reports'))
const AnalyticsDashboard = lazy(() => import('./pages/AnalyticsDashboard'))
const Branches = lazy(() => import('./pages/Branches'))
const Warehouses = lazy(() => import('./pages/Warehouses'))
const Settings = lazy(() => import('./pages/Settings'))
const VehicleHealth = lazy(() => import('./pages/VehicleHealth'))
const Anomalies = lazy(() => import('./pages/Anomalies'))
const Recommendations = lazy(() => import('./pages/Recommendations'))
const MaintenancePredictions = lazy(() => import('./pages/MaintenancePredictions'))
const FuelAnalytics = lazy(() => import('./pages/FuelAnalytics'))
const FuelConsumption = lazy(() => import('./pages/FuelConsumption'))
const GasStations = lazy(() => import('./pages/GasStations'))
const Billing = lazy(() => import('./pages/Billing'))
const PublicOffer = lazy(() => import('./pages/PublicOffer'))
const Tires = lazy(() => import('./pages/Tires'))
const TireDetail = lazy(() => import('./pages/TireDetail'))
const Warranties = lazy(() => import('./pages/Warranties'))
const Support = lazy(() => import('./pages/Support'))
const HelpCenter = lazy(() => import('./pages/HelpCenter'))
const ImportData = lazy(() => import('./pages/ImportData'))
const Suppliers = lazy(() => import('./pages/Suppliers'))
const Masters = lazy(() => import('./pages/Masters'))
const Waybills = lazy(() => import('./pages/Waybills'))
const Expenses = lazy(() => import('./pages/Expenses'))
const TechInspections = lazy(() => import('./pages/TechInspections'))
const FleetRisk = lazy(() => import('./pages/FleetRisk'))
const Insights = lazy(() => import('./pages/Insights'))
const InsightVehicle = lazy(() => import('./pages/InsightVehicle'))
const InsightRequests = lazy(() => import('./pages/InsightRequests'))
const FleetKpi = lazy(() => import('./pages/FleetKpi'))
const BranchControl = lazy(() => import('./pages/BranchControl'))
const Monitoring = lazy(() => import('./pages/Monitoring'))
const GpsPage = lazy(() => import('./pages/Gps'))
const OilChange = lazy(() => import('./pages/OilChange'))
const Dalolatnoma = lazy(() => import('./pages/Dalolatnoma'))
const EngineMonitor = lazy(() => import('./pages/EngineMonitor'))
const FuelMonitoring = lazy(() => import('./pages/FuelMonitoring'))
const Drivers = lazy(() => import('./pages/Drivers'))
const Budget = lazy(() => import('./pages/Budget'))
const TelegramAdmin = lazy(() => import('./pages/TelegramAdmin'))
const SparePartReturns = lazy(() => import('./pages/SparePartReturns'))
const Notifications = lazy(() => import('./pages/Notifications'))
const FleetStatus = lazy(() => import('./pages/FleetStatus'))
const DriverPanel = lazy(() => import('./pages/DriverPanel'))
const Archive = lazy(() => import('./pages/Archive'))
const PrivacyPolicy = lazy(() => import('./pages/PrivacyPolicy'))

// Admin panel (kamroq ishlatiladi — hammasi lazy)
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'))
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'))
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'))
const AdminOrganizations = lazy(() => import('./pages/admin/AdminOrganizations'))
const AdminBilling = lazy(() => import('./pages/admin/AdminBilling'))
const AdminSupport = lazy(() => import('./pages/admin/AdminSupport'))
const AdminAuditLogs = lazy(() => import('./pages/admin/AdminAuditLogs'))
const AdminPromoCodes = lazy(() => import('./pages/admin/AdminPromoCodes'))
const AdminMonitoring = lazy(() => import('./pages/admin/AdminMonitoring'))
const AdminLeads = lazy(() => import('./pages/admin/AdminLeads'))
const TozaHududApp = lazy(() => import('./modules/toza-hudud/TozaHududApp'))
const DriverPublicPage = lazy(() => import('./modules/toza-hudud/pages/DriverPublicPage'))
const CoverageMapPage = lazy(() => import('./modules/toza-hudud/pages/CoverageMapPage'))
const TMAApp = lazy(() => import('./tma/TMAApp'))
const EkoHisobLogin = lazy(() => import('./modules/ekohisob/EkoHisobLogin'))
const EkoHisobApp = lazy(() => import('./modules/ekohisob/EkoHisobApp'))
const TgApp = lazy(() => import('./modules/ekohisob/tg/TgApp'))
const ReceiptVerifyPage = lazy(() => import('./modules/ekohisob/ReceiptVerifyPage'))
const ClearanceVerifyPage = lazy(() => import('./modules/ekohisob/ClearanceVerifyPage'))
const SavdoLogin = lazy(() => import('./modules/savdo/SavdoLogin'))
const SaleVerifyPage = lazy(() => import('./modules/savdo/SaleVerifyPage'))
const SavdoApp = lazy(() => import('./modules/savdo/SavdoApp'))
const BuxLogin = lazy(() => import('./modules/bux/BuxLogin'))
const BuxApp = lazy(() => import('./modules/bux/BuxApp'))
const SementApp = lazy(() => import('./modules/sement/SementApp'))

// Role shorthand constants (must match Sidebar.tsx)
const ADM = ['super_admin', 'admin']
const MGR = ['super_admin', 'admin', 'manager']
const BRM = ['super_admin', 'admin', 'manager', 'branch_manager']

function Guard({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  return <RoleGuard roles={roles}>{children}</RoleGuard>
}

/** Bosh sahifa: filial rahbari va menejer — "Filial nazorati" kabineti, boshqalar — Dashboard. */
function HomeRoute() {
  const role = useAuthStore(s => s.user?.role)
  if (role === 'manager' || role === 'branch_manager') return <Navigate to="/nazorat" replace />
  return <Dashboard />
}

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="h-10 w-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )
}

export default function App() {
  useAppUpdate()
  useIdleLogout()

  return (
    <BrowserRouter>
      <Toaster position="top-right" toastOptions={{ duration: 3000 }} />
      <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
      <Routes>
        {/* Public auth routes */}
        <Route path="/login" element={<Login />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/oferta" element={<PublicOffer />} />

        {/* Protected app routes */}
        <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
          {/* Dashboard — everyone */}
          <Route index element={<HomeRoute />} />
          {/* Filial rahbari uchun eski Dashboard shu yerda qoladi */}
          <Route path="overview" element={<Dashboard />} />
          <Route path="nazorat" element={<Guard roles={BRM}><BranchControl /></Guard>} />

          {/* Analytics & Reports — manager+ */}
          <Route path="insights"     element={<Guard roles={ADM}><Insights /></Guard>} />
          <Route path="insights/vehicle/:id" element={<Guard roles={ADM}><InsightVehicle /></Guard>} />
          <Route path="insight-requests" element={<Guard roles={['manager', 'branch_manager', 'operator']}><InsightRequests /></Guard>} />
          <Route path="kpi" element={<FleetKpi />} />
          <Route path="monitoring" element={<Guard roles={ADM}><Monitoring /></Guard>} />
          <Route path="analytics"    element={<Guard roles={MGR}><AnalyticsDashboard /></Guard>} />
          <Route path="reports"      element={<Guard roles={MGR}><Reports /></Guard>} />
          <Route path="fleet-status" element={<Guard roles={MGR}><FleetStatus /></Guard>} />

          {/* Transport — all */}
          <Route path="vehicles"       element={<Vehicles />} />
          <Route path="vehicles/:id"   element={<VehicleDetail />} />
          <Route path="waybills"       element={<Waybills />} />
          <Route path="vehicle-health" element={<VehicleHealth />} />

          {/* Transport — branch_manager+ */}
          <Route path="maintenance"    element={<Guard roles={BRM}><Maintenance /></Guard>} />
          <Route path="dalolatnoma"    element={<Guard roles={BRM}><Dalolatnoma /></Guard>} />
          <Route path="predictions"    element={<Guard roles={BRM}><MaintenancePredictions /></Guard>} />
          <Route path="tires"          element={<Guard roles={BRM}><Tires /></Guard>} />
          <Route path="tires/:id"      element={<Guard roles={BRM}><TireDetail /></Guard>} />
          <Route path="warranties"     element={<Guard roles={BRM}><Warranties /></Guard>} />
          <Route path="inspections"    element={<Guard roles={BRM}><TechInspections /></Guard>} />
          <Route path="fleet-risk"     element={<Guard roles={MGR}><FleetRisk /></Guard>} />
          <Route path="gps"            element={<Guard roles={MGR}><GpsPage /></Guard>} />
          <Route path="oil-change"     element={<Guard roles={BRM}><OilChange /></Guard>} />
          <Route path="engine-monitor" element={<Guard roles={BRM}><EngineMonitor /></Guard>} />
          <Route path="fuel-monitoring" element={<FuelMonitoring />} />
          <Route path="tire-tracking"  element={<Navigate to="/tires" replace />} />
          <Route path="drivers"        element={<Guard roles={MGR}><Drivers /></Guard>} />
          <Route path="budget"         element={<Guard roles={MGR}><Budget /></Guard>} />

          {/* Fuel — all */}
          <Route path="fuel" element={<Fuel />} />
          {/* Fuel Excel import — branch_manager+ */}
          <Route path="fuel-import" element={<Guard roles={BRM}><FuelImport /></Guard>} />
          {/* Texnik parvarish — filial muhandisi ham (nazorat/bot/tasdiq); vazifa turlari faqat manager+ */}
          <Route path="vehicle-care" element={<Guard roles={BRM}><VehicleCareTasks /></Guard>} />
          {/* Fuel Analytics — manager+ */}
          <Route path="fuel-analytics" element={<Guard roles={MGR}><FuelAnalytics /></Guard>} />
          {/* Sarf hisoboti (100km) — manager+ */}
          <Route path="fuel-consumption" element={<Guard roles={MGR}><FuelConsumption /></Guard>} />
          {/* Gaz quyish nuqtalari — manager+ */}
          <Route path="gas-stations" element={<Guard roles={MGR}><GasStations /></Guard>} />
          {/* Fuel Meter — branch_manager+ */}
          <Route path="fuel-meter" element={<Guard roles={BRM}><FuelMeter /></Guard>} />

          {/* Ustalar hisobi — branch_manager+ */}
          <Route path="masters" element={<Guard roles={BRM}><Masters /></Guard>} />

          {/* Warehouse — branch_manager+ */}
          <Route path="spare-parts" element={<Guard roles={BRM}><SpareParts /></Guard>} />
          <Route path="inventory"   element={<Guard roles={BRM}><Inventory /></Guard>} />
          <Route path="transfers"          element={<Guard roles={BRM}><Transfers /></Guard>} />
          <Route path="spare-part-returns" element={<Guard roles={BRM}><SparePartReturns /></Guard>} />
          {/* Suppliers — manager+ */}
          <Route path="suppliers" element={<Guard roles={MGR}><Suppliers /></Guard>} />
          {/* Expenses — branch_manager+ */}
          <Route path="expenses" element={<Guard roles={BRM}><Expenses /></Guard>} />

          {/* AI — manager+ */}
          <Route path="anomalies"       element={<Guard roles={MGR}><Anomalies /></Guard>} />
          <Route path="recommendations" element={<Guard roles={MGR}><Recommendations /></Guard>} />

          {/* Admin — admin only */}
          <Route path="branches"   element={<Guard roles={ADM}><Branches /></Guard>} />
          <Route path="warehouses" element={<Guard roles={ADM}><Warehouses /></Guard>} />
          <Route path="billing"  element={<Guard roles={ADM}><Billing /></Guard>} />
          <Route path="import"   element={<Guard roles={ADM}><ImportData /></Guard>} />
          {/* Archive — admin/manager only (o'chirilgan ma'lumotlarni tiklash) */}
          <Route path="archive"  element={<Guard roles={MGR}><Archive /></Guard>} />
          {/* Settings — manager+ (tabs inside are further restricted) */}
          <Route path="settings" element={<Guard roles={MGR}><Settings /></Guard>} />
          {/* Telegram admin — admin only */}
          <Route path="telegram" element={<Guard roles={ADM}><TelegramAdmin /></Guard>} />

          {/* Notifications — everyone */}
          <Route path="notifications"  element={<Notifications />} />
          {/* Driver panel — everyone (esp. operators) */}
          <Route path="driver-panel"   element={<DriverPanel />} />

          {/* Help — everyone */}
          <Route path="support" element={<Support />} />
          <Route path="help"    element={<HelpCenter />} />
        </Route>

        {/* Super Admin Panel */}
        <Route path="/admin" element={<AdminRoute><AdminLayout /></AdminRoute>}>
          <Route index element={<AdminDashboard />} />
          <Route path="users"         element={<AdminUsers />} />
          <Route path="organizations" element={<AdminOrganizations />} />
          <Route path="leads"         element={<AdminLeads />} />
          <Route path="billing"       element={<AdminBilling />} />
          <Route path="support"       element={<AdminSupport />} />
          <Route path="audit-logs"    element={<AdminAuditLogs />} />
          <Route path="promo-codes"   element={<AdminPromoCodes />} />
          <Route path="monitoring"    element={<AdminMonitoring />} />
        </Route>

        <Route path="/toza-hudud/*" element={<ProtectedRoute><TozaHududApp /></ProtectedRoute>} />
        <Route path="/ekohisob/login" element={<EkoHisobLogin />} />
        {/* Kvitansiya QR kodi — ochiq sahifa, login'siz. '/*' dan OLDIN turishi shart. */}
        <Route path="/ekohisob/kvitansiya/:number" element={<ReceiptVerifyPage />} />
        <Route path="/ekohisob/malumotnoma/:token" element={<ClearanceVerifyPage />} />
        <Route path="/ekohisob/*" element={<EkoHisobApp />} />
        <Route path="/savdo/hisob-faktura/:number" element={<SaleVerifyPage />} />
        <Route path="/savdo/login" element={<SavdoLogin />} />
        <Route path="/savdo/*" element={<SavdoApp />} />
        <Route path="/bux/login" element={<BuxLogin />} />
        <Route path="/bux/*" element={<BuxApp />} />
        <Route path="/sement/*" element={<SementApp />} />
        {/* Telegram Mini App — EkoHisob ilovasi (xarita, qarzdorlar; botdan ochiladi, login'siz) */}
        <Route path="/tg/ekomap" element={<TgApp />} />
        <Route path="/tg/eko" element={<TgApp />} />
        {/* Public haydovchi portali — QR kod orqali, auth talab qilinmaydi */}
        <Route path="/th-driver" element={<DriverPublicPage />} />
        {/* Ko'cha qamrovi xaritasi — Telegram xabardagi havola orqali ochiladi */}
        <Route path="/th-coverage" element={<CoverageMapPage />} />
        {/* Telegram Mini App — public, initData orqali o'z ichida autentifikatsiya */}
        <Route path="/tma" element={<TMAApp />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  )
}
