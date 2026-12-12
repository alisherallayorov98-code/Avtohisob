// Xodimlar faolligi — ishxona kompyuterlari (hozircha faqat admin).
// Ochiq tanlov: xodim o'zi rozilik beradi, soat yonida belgi ko'rinib turadi, xohlasa to'xtatadi.
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { cn } from '../lib/utils'
import WorkmonOverview from '../components/workmon/WorkmonOverview'
import WorkmonPerson from '../components/workmon/WorkmonPerson'
import WorkmonDevices from '../components/workmon/WorkmonDevices'
import WorkmonSettings from '../components/workmon/WorkmonSettings'
import { todayUz } from '../components/workmon/WorkmonParts'

const TABS = [
  { id: 'today', label: 'Kuzatuv' },
  { id: 'devices', label: 'Kompyuterlar' },
  { id: 'settings', label: 'Sozlamalar' },
] as const
type Tab = typeof TABS[number]['id']

export default function Monitoring() {
  const [params, setParams] = useSearchParams()
  const tab = (TABS.some(t => t.id === params.get('tab')) ? params.get('tab') : 'today') as Tab
  const person = params.get('person')
  const [date, setDate] = useState(todayUz())

  const go = (next: { tab?: Tab; person?: string | null }) => {
    const p = new URLSearchParams()
    const t = next.tab ?? tab
    if (t !== 'today') p.set('tab', t)
    if (next.person) p.set('person', next.person)
    setParams(p)
  }

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Xodimlar faolligi</h1>
          <p className="text-sm text-gray-500">Ishxona kompyuterlari: kim keldi, kim ishlayapti, vaqt nimaga ketdi</p>
        </div>
        <div className="flex rounded-lg border border-gray-200 dark:border-gray-700 p-0.5 bg-white dark:bg-gray-800">
          {TABS.map(t => (
            <button key={t.id} type="button" onClick={() => go({ tab: t.id, person: null })}
              className={cn('px-3 py-1.5 text-sm rounded-md',
                tab === t.id ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'text-gray-600 dark:text-gray-300 hover:text-gray-900')}>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'today' && (person
        ? <WorkmonPerson deviceId={person} date={date} setDate={setDate} onBack={() => go({ person: null })} />
        : <WorkmonOverview date={date} setDate={setDate} onOpen={id => go({ person: id })} onSetup={() => go({ tab: 'devices' })} />)}
      {tab === 'devices' && <WorkmonDevices />}
      {tab === 'settings' && <WorkmonSettings />}
    </div>
  )
}
