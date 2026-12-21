/* eslint-disable @typescript-eslint/no-explicit-any */
// Bosh sahifa (Sementchi): bir qarashda eng muhim narsalar —
// pul/sement/qarz qoldiqlari, bugungi sotuv, diqqat talab qiladigan masalalar, shu oy, eng katta qarzdorlar.
// Hisob mantig'i eskisi bilan bir xil manbalardan (moneyFlow, customerSummaryAll, DataContext).
import { useState, type ReactNode } from 'react'
import { useNavigate } from '../router'
import { useData } from '../context/DataContext'
import CustomerCard from '../components/CustomerCard'
import BalanceBreakdown from '../components/BalanceBreakdown'
import { customerSummaryAll } from '../lib/customerSummary'
import { custKey } from '../lib/customerRef'
import { activityStatus } from '../lib/monitoring'
import { moneyFlow } from '../lib/moneyFlow'

const fmt = (n: any) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ')
const fmtT = (n: any) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2) }

export default function Dashboard() {
  const navigate = useNavigate()
  const today = new Date().toLocaleDateString('ru-RU')
  const monthKey = today.slice(3)
  const data: any = useData()
  const {
    totalCashBalance, totalBankBalance, totalClickBalance, totalCementBalance, totalDebts,
    salesRows, soldRows, debtRows, currentUser, customers, appSettings,
    pendingRecvCount, pendingBankCount, advanceRows, totalAdvances, totalAdvancesUsed, totalAdvancesAll,
  } = data
  const [card, setCard] = useState<string | null>(null)
  const [brk, setBrk] = useState<string | null>(null)

  const allSales: any[] = [...salesRows, ...soldRows]
  const sumOf = (a: any[]) => a.reduce((s, r) => s + Number(r.tons || 0) * Number(r.pricePerTon || 0), 0)
  const tonsOf = (a: any[]) => a.reduce((s, r) => s + Number(r.tons || 0), 0)
  const todaySales = allSales.filter(r => r.date === today)
  const monthSales = allSales.filter(r => (r.date || '').endsWith(monthKey))
  const flow = moneyFlow(data)

  // Mijoz nazorati: jim qolganlar
  const globalDays = Number(appSettings?.monitorDays) || 14
  const stat = customerSummaryAll(data)
  const quiet = (customers as any[])
    .filter(c => c.monitored)
    .map(c => ({ c, act: activityStatus(stat.get(c.id), c, globalDays) }))
    .filter(m => m.act.status.key === 'alert' || m.act.status.key === 'never')
    .sort((a, b) => (b.act.daysSince || 9999) - (a.act.daysSince || 9999))

  // Eng katta qarzdorlar (customerId yoki normallashtirilgan nom bo'yicha)
  const byCust = new Map<string, { name: string; sum: number }>()
  ;(debtRows as any[]).forEach(r => {
    const q = Math.max(0, Number(r.amount || 0) - Number(r.paid || 0))
    if (q <= 0) return
    const key = r.customerId != null ? `#${r.customerId}` : custKey(r.customer)
    if (!key) return
    const prev = byCust.get(key)
    if (prev) prev.sum += q
    else byCust.set(key, { name: r.customer, sum: q })
  })
  const topDebtors = [...byCust.values()].sort((a, b) => b.sum - a.sum).slice(0, 6)

  const pendingTotal = (pendingRecvCount || 0) + (pendingBankCount || 0)
  const isEmpty = allSales.length + (debtRows as any[]).length + (customers as any[]).length === 0

  const attention: { text: string; go: () => void }[] = []
  if (pendingBankCount > 0) attention.push({ text: `${pendingBankCount} ta tekshirilmagan bank o'tkazmasi`, go: () => navigate('/income_bank') })
  if (pendingRecvCount > 0) attention.push({ text: `${pendingRecvCount} ta tekshirilmagan sement olish yozuvi`, go: () => navigate('/recv_tons') })
  if (quiet.length > 0) attention.push({ text: `${quiet.length} ta nazoratdagi mijoz yangi yuk olmayapti`, go: () => navigate('/monitoring') })

  return (
    <div>
      <div className="text-sm text-slate-500 mb-4">
        Xush kelibsiz, <b className="text-slate-800">{currentUser?.name}</b> · {today}
      </div>

      {isEmpty && (
        <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50 p-4">
          <div className="font-semibold text-sky-900 mb-2">Boshlash uchun</div>
          <ol className="text-sm text-sky-900 space-y-1 list-decimal pl-5">
            <li><button className="underline" onClick={() => navigate('/customers')}>Mijozlar bazasi</button>ga birinchi mijozni qo'shing</li>
            <li><button className="underline" onClick={() => navigate('/settings')}>Sozlamalar</button>da ochilish qoldig'ini (kassa, bank, sement) kiriting</li>
            <li><button className="underline" onClick={() => navigate('/kassir')}>Kassir</button> bo'limida birinchi sotuvni yozing</li>
          </ol>
        </div>
      )}

      {/* Asosiy ko'rsatkichlar */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-5">
        <Tile label="Naqd kassa" value={fmt(totalCashBalance)} unit="so'm" onClick={() => setBrk('naqd')} />
        <Tile label="Bank va Click" value={fmt(Number(totalBankBalance || 0) + Number(totalClickBalance || 0))} unit="so'm" onClick={() => setBrk('bank')}>
          <div className="mt-1 flex gap-2 text-[11px]">
            <button className="text-sky-700 hover:underline" onClick={e => { e.stopPropagation(); setBrk('bank') }}>Bank {fmt(totalBankBalance)}</button>
            <button className="text-sky-700 hover:underline" onClick={e => { e.stopPropagation(); setBrk('click') }}>Click {fmt(totalClickBalance)}</button>
          </div>
        </Tile>
        <Tile label="Sement qoldig'i" value={fmtT(totalCementBalance)} unit="tn" onClick={() => setBrk('cement')} />
        <Tile label="Bizga jami qarz" value={fmt(totalDebts)} unit="so'm" tone={totalDebts > 0 ? 'warn' : undefined} onClick={() => setBrk('debt')} />
        <Tile label="Bugungi sotuv" value={fmt(sumOf(todaySales))} unit="so'm" sub={`${fmtT(tonsOf(todaySales))} tn`} />
      </div>

      {/* Diqqat talab qiladi */}
      {attention.length > 0 && (
        <Section title="Diqqat talab qiladi" tone="warn">
          {attention.map(a => (
            <div key={a.text} className="flex items-center justify-between gap-3 py-2 border-b border-amber-100 last:border-0">
              <span className="text-sm text-slate-700">{a.text}</span>
              <button onClick={a.go} className="text-sm font-semibold text-sky-700 hover:underline shrink-0">Ochish →</button>
            </div>
          ))}
          {quiet.slice(0, 4).map(({ c, act }) => (
            <button key={c.id} onClick={() => setCard(c.name)}
              className="w-full flex items-center justify-between gap-3 py-1.5 text-left text-xs text-slate-500 hover:text-slate-800">
              <span>👤 {c.name}{c.phone ? ` · ${c.phone}` : ''}</span>
              <span className="text-red-600">{act.daysSince !== null ? `${act.daysSince} kun yuk yo'q` : 'hech xarid qilmagan'}</span>
            </button>
          ))}
        </Section>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <Section title="Shu oy">
          <Row label="Sotuv (tonna)" value={`${fmtT(tonsOf(monthSales))} tn`} />
          <Row label="Sotuv (summa)" value={`${fmt(sumOf(monthSales))} so'm`} strong />
          <Row label="Sotuvlar soni" value={`${monthSales.length} ta`} />
          <Row label="Jami kirim" value={`${fmt(flow.totalIncome)} so'm`} tone="ok" />
          <Row label="Jami chiqim" value={`${fmt(flow.totalExpense)} so'm`} tone="bad" />
        </Section>

        <Section title="Eng katta qarzdorlar">
          {topDebtors.length === 0 ? (
            <div className="text-sm text-slate-400 py-2">Qarzdorlar yo'q.</div>
          ) : topDebtors.map(d => (
            <button key={d.name} onClick={() => setCard(d.name)}
              className="w-full flex items-center justify-between py-2 border-b border-slate-100 last:border-0 text-left hover:bg-slate-50">
              <span className="text-sm font-medium text-slate-800">{d.name}</span>
              <span className="text-sm font-mono font-semibold text-red-600">{fmt(d.sum)} so'm</span>
            </button>
          ))}
        </Section>
      </div>

      {totalAdvancesAll > 0 && (
        <div className="mt-4">
          <Section title="Avanslar">
            <Row label="Jami avans" value={`${fmt(totalAdvancesAll)} so'm`} />
            <Row label="Ishlatildi" value={`${fmt(totalAdvancesUsed)} so'm`} />
            <Row label="Qolgan avans" value={`${fmt(totalAdvances)} so'm`} tone="ok" strong />
          </Section>
        </div>
      )}

      {pendingTotal === 0 && attention.length === 0 && !isEmpty && (
        <div className="mt-4 text-sm text-emerald-700">✓ Hozircha diqqat talab qiladigan masala yo'q.</div>
      )}

      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {brk && <BalanceBreakdown type={brk} onClose={() => setBrk(null)} />}
    </div>
  )
}

function Tile({ label, value, unit, sub, tone, onClick, children }: {
  label: string; value: string; unit: string; sub?: string; tone?: 'warn'; onClick?: () => void; children?: ReactNode
}) {
  return (
    <div onClick={onClick}
      className={`rounded-xl border p-3.5 ${onClick ? 'cursor-pointer hover:border-sky-300 hover:shadow-sm' : ''} ${tone === 'warn' ? 'border-amber-200 bg-amber-50/50' : 'border-slate-200 bg-white'} transition`}>
      <div className="text-xs text-slate-500 mb-1">{label}</div>
      <div className="text-xl font-bold text-slate-900 font-mono leading-tight">
        {value} <span className="text-xs font-normal text-slate-400">{unit}</span>
      </div>
      {sub && <div className="text-xs text-slate-500 mt-0.5">{sub}</div>}
      {children}
    </div>
  )
}

function Section({ title, tone, children }: { title: string; tone?: 'warn'; children: ReactNode }) {
  return (
    <div className={`rounded-xl border p-4 mb-4 lg:mb-0 ${tone === 'warn' ? 'border-amber-200 bg-amber-50/40 mb-5' : 'border-slate-200 bg-white'}`}>
      <div className="text-sm font-semibold text-slate-800 mb-2">{title}</div>
      {children}
    </div>
  )
}

function Row({ label, value, tone, strong }: { label: string; value: string; tone?: 'ok' | 'bad'; strong?: boolean }) {
  const color = tone === 'ok' ? 'text-emerald-700' : tone === 'bad' ? 'text-red-600' : 'text-slate-900'
  return (
    <div className="flex items-center justify-between py-1.5 border-b border-dashed border-slate-100 last:border-0">
      <span className="text-sm text-slate-500">{label}</span>
      <span className={`font-mono ${strong ? 'text-base font-bold' : 'text-sm font-semibold'} ${color}`}>{value}</span>
    </div>
  )
}
