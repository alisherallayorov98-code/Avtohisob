// Sement moduli — `/sement/*`. Alohida kirish (tashkilot + xodim + parol); `/sement/sa` — sayt egasi paneli.
// Eski SEMENT dasturi (JSX) ko'chirilgan; ma'lumot AutoHisob serverida (`/api/sement`).
import { Routes, Route } from 'react-router-dom'
import './index.css'
import { DataProvider } from './context/DataContext.jsx'
import App from './App.jsx'
import SuperAdmin from './pages/SuperAdmin.jsx'

export default function SementApp() {
  return (
    <div className="sement-root" style={{ minHeight: '100vh' }}>
      <Routes>
        {/* Superadmin DataProvider'dan TASHQARIDA: tashkilot holatini yuklamaydi/saqlamaydi */}
        <Route path="sa" element={<SuperAdmin />} />
        <Route path="*" element={<DataProvider><App /></DataProvider>} />
      </Routes>
    </div>
  )
}
