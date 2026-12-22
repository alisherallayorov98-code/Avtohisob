/* eslint-disable @typescript-eslint/no-explicit-any */
// Bosh sahifa: "nima qilaman" (katta tugmalar) → "bugun nima bo'ldi" → "hozir nimam bor" → "nimaga qarash kerak".
// Raqamlar lib/homeData.js da (testlangan), hisobotlar bilan bir xil manbadan. Har bir raqam bosiladi.
import { useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Truck, Scale, PackagePlus, Factory, ChevronRight, Bot, type LucideIcon } from 'lucide-react'
import { useNavigate } from '../router'
import { useData } from '../context/DataContext'
import CustomerCard from '../components/CustomerCard'
import BalanceBreakdown from '../components/BalanceBreakdown'
import { customerSummaryAll } from '../lib/customerSummary'
import { activityStatus } from '../lib/monitoring'
import { homeData } from '../lib/homeData'
import { runRobot } from '../lib/robot/rules'
import { openLoads } from '../lib/loadControl'
import { openCounts } from '../lib/stockCount'
import { canOpen } from '../menu'

const fmt = (n: any) => Math.round(Number(n || 0)).toLocaleString('ru-RU').replace(/,/g, ' ')
const fmtT = (n: any) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('ru-RU')
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr']
const dayName = (ts: number) => { const d = new Date(ts); return `${d.getDate()}-${MONTHS[d.getMonth()]}` }

type Attention = { key: string; text: string; sub?: string; btn: string; to: string; bad?: boolean }

export default function Dashboard() {
  const navigate = useNavigate()
  const data: any = useData()
  const role: string = data.currentUser?.role || ''
  const isAdmin = role === 'admin'
  const canMoney = canOpen('/kassir', role) // omborchi pul raqamlarini ko'rmaydi ("Qoldiqlar"dagi qoida bilan bir xil)
  const [card, setCard] = useState<string | null>(null)
  const [brk, setBrk] = useState<string | null>(null)
  const [pick, setPick] = useState<number | null>(null)

  const h = homeData(data)
  const robot = useMemo(() => (isAdmin ? runRobot(data, { hidden: data.appSettings?.robotHidden || {} }) : null), [isAdmin, data])
  const auditErr = robot ? robot.findings.filter((f: any) => f.code.startsWith('audit-') && f.level === 'xato').length : 0
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const counts: any[] = openCounts(data, data.whOf)
  const lost: any[] = useMemo(() => openLoads(data), [data.recvRows, data.salesRows, data.soldRows, data.skladRows, data.cementOpening])
  const lostLate = lost.filter(x => x.days >= 1).length
  const quiet = useMemo(() => {
    const stat = customerSummaryAll(data)
    const days = Number(data.appSettings?.monitorDays) || 14
    return (data.customers as any[]).filter(c => c.monitored)
      .filter(c => ['alert', 'never'].includes(activityStatus(stat.get(c.id), c, days).status.key))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.customers, data.salesRows, data.soldRows, data.skladRows, data.appSettings])

  const isEmpty = data.salesRows.length + data.soldRows.length + data.recvRows.length + data.debtRows.length + data.customers.length === 0

  // ── Katta tugmalar ─────────────────────────────────────────────────────────
  const actions = ([
    { t: 'Pul oldim', s: "Mijoz pul berdi yoki qarzini to'ladi", to: '/kassir?tab=kirim', icon: ArrowDownLeft },
    { t: 'Pul berdim', s: 'Xarajat, ijara, boshqa chiqim', to: '/kassir?tab=chiqim', icon: ArrowUpRight },
    { t: 'Tonnalab sotdim', s: 'Mashinada, mijozga', to: '/distribution', icon: Truck },
    { t: 'Kilolab sotdim', s: 'Skladdan, qoplab', to: '/kassir?tab=sotuv', icon: Scale },
    { t: 'Sement keldi', s: 'Zavoddan mashina keldi', to: '/recv_tons', icon: PackagePlus },
    { t: "Zavodga to'ladim", s: 'Qarzimizni berdik', to: '/supplier_debts', icon: Factory },
  ] as { t: string; s: string; to: string; icon: LucideIcon }[]).filter(a => canOpen(a.to, role))

  // ── Diqqat ─────────────────────────────────────────────────────────────────
  const queue = data.bankPendingRows?.length || 0
  const oldSum = h.oldDebtors.reduce((s: number, d: any) => s + d.sum, 0)
  const attention = ([
    canMoney && h.money < 0 && { key: 'minus', text: 'Kassada pul minusga tushgan', sub: "Biror kirim yozilmay qolgan bo'lishi mumkin", btn: "Ko'rish", to: '/gen_info', bad: true },
    lost.length > 0 && { key: 'lost', text: `${lost.length} ta yuk hech kimga yozilmagan`, sub: `Jami ${fmtT(lost.reduce((s, x) => s + x.left, 0))} tonna${lostLate ? `, ${lostLate} tasi kechikkan` : ', bugun kelgan'}`, btn: 'Yozish', to: '/egasiz', bad: lostLate > 0 },
    isAdmin && counts.length > 0 && { key: 'count', text: `Sanashda sement ${counts.every(x => x.diff < 0) ? 'kam' : counts.every(x => x.diff > 0) ? 'ortiq' : "to'g'ri kelmay"} chiqdi`, sub: counts.map(x => `${x.row.name}: ${fmtT(Math.abs(x.diff))} tonna ${x.diff < 0 ? 'kam' : 'ortiq'}`).join(', '), btn: "Ko'rish", to: '/sanash', bad: counts.some(x => x.diff < 0) },
    auditErr > 0 && { key: 'audit', text: `Hisobda ${auditErr} ta xato topildi`, btn: "Ko'rish", to: '/tekshiruv', bad: true },
    data.totalCementBalance <= 0 && data.recvRows.length > 0 && { key: 'nostock', text: 'Omborda sement qolmagan', btn: 'Sement keldi', to: '/recv_tons', bad: true },
    data.totalCementBalance > 0 && h.stock.daysLeft !== null && h.stock.daysLeft <= 5 && { key: 'stock', text: `Sement ${h.stock.daysLeft < 1 ? 'bugun tugaydi' : `${h.stock.daysLeft} kunga yetadi`}`, sub: `Kuniga o'rtacha ${fmtT(h.stock.perDay)} tonna ketyapti`, btn: 'Qoldiqni ko\'rish', to: '/gen_info?tab=cement' },
    h.oldDebtors.length > 0 && { key: 'old', text: `${h.oldDebtors.length} ta mijoz bir oydan beri qarzini to'lamagan`, sub: `Jami ${fmt(oldSum)} so'm`, btn: 'Qarzlar', to: '/debts' },
    data.pendingRecvCount > 0 && { key: 'recv', text: `${data.pendingRecvCount} ta kelgan yuk tasdiqlanmagan`, sub: "Tasdiqlanmaguncha qoldiqqa qo'shilmaydi", btn: 'Tasdiqlash', to: '/recv_tons' },
    data.pendingBankCount + queue > 0 && { key: 'bank', text: `Bankdan kelgan ${data.pendingBankCount + queue} ta pul kimniki ekani yozilmagan`, btn: 'Belgilash', to: '/income_bank' },
    isAdmin && data.totalSupplierDebt > 0 && { key: 'factory', text: `Zavodlarga ${fmt(data.totalSupplierDebt)} so'm qarzimiz bor`, btn: "To'lash", to: '/supplier_debts' },
    quiet.length > 0 && { key: 'quiet', text: `${quiet.length} ta doimiy mijoz ko'pdan beri yuk olmayapti`, sub: quiet.slice(0, 3).map((c: any) => c.name).join(', '), btn: "Ko'rish", to: '/monitoring' },
  ] as (Attention | false)[]).filter((a): a is Attention => !!a && canOpen(a.to, role))

  // ── Kunlar grafigi ─────────────────────────────────────────────────────────
  const sel = pick === null ? h.today : h.days[pick]
  const val = (x: any) => (canMoney ? x.sum : x.tons)
  const max = Math.max(1, ...h.days.map(val))

  const has = [
    { k: 'naqd', l: 'Naqd kassa', v: data.totalCashBalance, u: "so'm", s: "Qo'ldagi pul" },
    { k: 'bank', l: 'Bank', v: data.totalBankBalance, u: "so'm", s: 'Hisob raqamda' },
    { k: 'click', l: 'Click', v: data.totalClickBalance, u: "so'm", s: 'Kartada' },
    { k: 'debt', l: 'Bizga qarz', v: data.totalDebts, u: "so'm", s: `${h.debtors.length} ta mijozda` },
    { k: 'cement', l: 'Sement', v: h.stock.tons, u: 'tonna', s: h.stock.daysLeft !== null ? `${h.stock.daysLeft} kunga yetadi` : 'Omborda' },
  ].filter(x => canMoney || x.k === 'cement')

  return (
    <div className="sh">
      <div className="sh-top">
        <h1>Bugun, {dayName(h.today.ts)}</h1>
        <p>{data.currentUser?.name}, bugun nima qilamiz?</p>
      </div>

      {isEmpty && isAdmin && (
        <ol className="sh-start">
          <li><span>Hozir kassada, bankda va omborda qancha borligini yozing</span><button onClick={() => navigate('/settings?tab=opening')}>Qoldiqni yozish</button></li>
          <li><span>Birinchi mijozni qo'shing</span><button onClick={() => navigate('/customers')}>Mijoz qo'shish</button></li>
          <li><span>Zavoddan kelgan sementni yozing</span><button onClick={() => navigate('/recv_tons')}>Sement keldi</button></li>
        </ol>
      )}

      <div className="sh-acts">
        {actions.map(a => (
          <button key={a.t} onClick={() => navigate(a.to)}><a.icon size={22} strokeWidth={1.7} /><b>{a.t}</b><span>{a.s}</span></button>
        ))}
      </div>

      <div className="sh-hero">
        <div className="sh-hero-t">
          <div>
            <span className="lab">{sel === h.today ? 'Bugun sotdik' : `${dayName(sel.ts)} kuni sotdik`}</span>
            <div className="big">{canMoney ? <>{fmt(sel.sum)}<small>so'm</small></> : <>{fmtT(sel.tons)}<small>tonna</small></>}</div>
            <span className="lab">{sel.count === 0 ? "Sotuv yo'q" : `${canMoney ? `${fmtT(sel.tons)} tonna, ` : ''}${sel.count} ta sotuv`}</span>
          </div>
          {canMoney && (
            <dl>
              <div><dt>Bugun pul keldi</dt><dd>{fmt(h.moneyIn)}</dd></div>
              <div><dt>Bugun pul ketdi</dt><dd>{fmt(h.moneyOut)}</dd></div>
            </dl>
          )}
        </div>
        <div className="sh-bars">
          {h.days.map((d: any, i: number) => (
            <button key={d.ts} className={`${sel === d ? 'sel' : ''} ${i === h.days.length - 1 ? 'now' : ''}`} onClick={() => setPick(i === h.days.length - 1 ? null : i)}
              aria-label={`${dayName(d.ts)}: ${canMoney ? `${fmt(d.sum)} so'm` : `${fmtT(d.tons)} tonna`}`}>
              <i style={{ height: `${Math.round((val(d) / max) * 100)}%` }} /><em>{new Date(d.ts).getDate()}</em>
            </button>
          ))}
        </div>
      </div>

      <h2>Hozir bizda bor</h2>
      <div className="sh-has">
        {has.map(x => (
          <button key={x.k} onClick={() => setBrk(x.k)}>
            <span>{x.l}</span><b className={Number(x.v) < 0 ? 'bad' : ''}>{x.u === 'tonna' ? fmtT(x.v) : fmt(x.v)}<small>{x.u}</small></b><em>{x.s}</em>
          </button>
        ))}
      </div>

      <div className="sh-two">
        <section>
          <h2>Diqqat qiling</h2>
          {robot && robot.findings.length > 0 && (
            <button className="sh-robot" onClick={() => navigate('/robot')}>
              <Bot size={24} strokeWidth={1.7} />
              <div><b>Robot {robot.findings.length} ta narsa topdi</b><small>{robot.xato > 0 ? `${robot.xato} tasi shoshilinch` : "Shoshilinchi yo'q"}</small></div>
              <ChevronRight size={19} />
            </button>
          )}
          {attention.length === 0 ? <p className="sh-ok">Hammasi joyida. Hozir shoshilinch ish yo'q.</p> : attention.map(a => (
            <div key={a.key} className="sh-li">
              <div><b className={a.bad ? 'bad' : ''}>{a.text}</b>{a.sub && <small>{a.sub}</small>}</div>
              <button className="sh-go" onClick={() => navigate(a.to)}>{a.btn}</button>
            </div>
          ))}
        </section>
        {canMoney && (
          <section>
            <h2>Kim bizga qarz</h2>
            {h.debtors.length === 0 ? <p className="sh-ok">Qarzdor mijoz yo'q.</p> : h.debtors.slice(0, 6).map((d: any) => (
              <button key={d.key} className="sh-li" onClick={() => setCard(d.name)}>
                <div><b>{d.name}</b><small className={d.days >= 30 ? 'bad' : ''}>{d.days === 0 ? 'Bugun olgan' : `${d.days} kundan beri`}</small></div>
                <span>{fmt(d.sum)} so'm</span><ChevronRight size={17} />
              </button>
            ))}
            {h.debtors.length > 6 && <button className="sh-go" onClick={() => navigate('/debts')}>Hammasi ({h.debtors.length} ta)</button>}
          </section>
        )}
      </div>

      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {brk && <BalanceBreakdown type={brk} onClose={() => setBrk(null)} />}
    </div>
  )
}
