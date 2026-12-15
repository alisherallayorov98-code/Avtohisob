// Buxgalteriya moduli — kichik UI to'plami (indigo aksent, yorug' fon).

import { ReactNode, useEffect, ButtonHTMLAttributes, InputHTMLAttributes, SelectHTMLAttributes, TextareaHTMLAttributes, forwardRef } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2, Inbox } from 'lucide-react'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success'
const VARIANT: Record<Variant, string> = {
  primary: 'bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-sm shadow-indigo-600/30 hover:from-indigo-500 hover:to-indigo-700 ring-1 ring-inset ring-indigo-700/40',
  secondary: 'bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-50 hover:ring-slate-300 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  danger: 'bg-white text-rose-600 ring-1 ring-inset ring-rose-200 hover:bg-rose-50',
  success: 'bg-gradient-to-b from-emerald-500 to-emerald-600 text-white shadow-sm shadow-emerald-600/30 hover:to-emerald-700',
}

interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  loading?: boolean
  icon?: ReactNode
}

export function Button({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...rest }: BtnProps) {
  const sz = size === 'sm' ? 'h-8 px-3 text-xs gap-1.5' : size === 'lg' ? 'h-11 px-5 text-sm gap-2' : 'h-9 px-3.5 text-sm gap-2'
  return (
    <button
      {...rest}
      disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center rounded-xl font-medium whitespace-nowrap transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none', sz, VARIANT[variant], className)}
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function Card({ className, children, ...rest }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cx('bg-white rounded-2xl ring-1 ring-slate-200/80 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_4px_16px_-8px_rgba(15,23,42,0.08)]', className)}>{children}</div>
}

export function PageHeader({ title, subtitle, actions, icon }: { title: string; subtitle?: ReactNode; actions?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
      <div className="flex items-center gap-3.5">
        {icon && <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white flex items-center justify-center shadow-lg shadow-indigo-500/25 shrink-0">{icon}</div>}
        <div>
          <h1 className="text-[22px] font-semibold text-slate-900 tracking-tight leading-tight">{title}</h1>
          {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Badge({ className, children }: { className?: string; children: ReactNode }) {
  return <span className={cx('inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ring-1 ring-inset whitespace-nowrap', className || 'bg-slate-100 text-slate-600 ring-slate-200')}>{children}</span>
}

export function Stat({ label, value, hint, icon, tone = 'indigo' }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: 'indigo' | 'emerald' | 'amber' | 'sky' | 'rose' }) {
  const tones = {
    indigo: 'from-indigo-500 to-violet-500 shadow-indigo-500/25',
    emerald: 'from-emerald-500 to-teal-500 shadow-emerald-500/25',
    amber: 'from-amber-400 to-orange-500 shadow-amber-500/25',
    sky: 'from-sky-500 to-cyan-500 shadow-sky-500/25',
    rose: 'from-rose-500 to-pink-500 shadow-rose-500/25',
  }
  return (
    <Card className="p-5 relative overflow-hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-slate-500">{label}</p>
          <p className="mt-2 text-[26px] leading-none font-semibold text-slate-900 tabular-nums tracking-tight">{value}</p>
          {hint && <p className="mt-2 text-xs text-slate-500">{hint}</p>}
        </div>
        {icon && <div className={cx('w-10 h-10 rounded-xl bg-gradient-to-br text-white flex items-center justify-center shadow-lg shrink-0', tones[tone])}>{icon}</div>}
      </div>
    </Card>
  )
}

export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-500 flex items-center justify-center mb-4 ring-1 ring-indigo-100">{icon || <Inbox className="w-6 h-6" />}</div>
      <p className="font-medium text-slate-800">{title}</p>
      {text && <p className="text-sm text-slate-500 mt-1 max-w-sm">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return <div className={cx('flex items-center justify-center py-16 text-slate-400', className)}><Loader2 className="w-6 h-6 animate-spin" /></div>
}

export function Modal({ open, onClose, title, subtitle, children, footer, size = 'md' }: {
  open: boolean; onClose: () => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' | 'full'
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!open) return null
  const w = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl', full: 'max-w-[1280px]' }[size]
  return createPortal(
    <div className="bux-app fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px] bux-fade" onClick={onClose} />
      <div className={cx('relative w-full bg-white sm:rounded-2xl rounded-t-2xl shadow-2xl ring-1 ring-slate-900/5 flex flex-col max-h-[94vh] bux-pop', w)}>
        <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-4 border-b border-slate-100">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold text-slate-900 tracking-tight">{title}</h2>
            {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="p-1.5 -mr-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors" aria-label="Yopish"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5 overflow-y-auto flex-1">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 sm:rounded-b-2xl flex flex-wrap items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}

export function Field({ label, hint, error, children, className }: { label?: ReactNode; hint?: ReactNode; error?: string | null; children: ReactNode; className?: string }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="block text-[13px] font-medium text-slate-700 mb-1.5">{label}</span>}
      {children}
      {error ? <span className="block text-xs text-rose-600 mt-1">{error}</span> : hint ? <span className="block text-xs text-slate-500 mt-1">{hint}</span> : null}
    </label>
  )
}

const inputCls = 'w-full h-10 px-3 rounded-xl bg-white text-sm text-slate-900 placeholder:text-slate-400 ring-1 ring-inset ring-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-shadow disabled:bg-slate-50 disabled:text-slate-500'

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} {...rest} className={cx(inputCls, className)} />
})

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...rest} className={cx(inputCls, 'pr-8 appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 20 20%27 fill=%27%2394a3b8%27%3E%3Cpath d=%27M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z%27/%3E%3C/svg%3E")] bg-[length:18px] bg-[right_8px_center] bg-no-repeat', className)}>{children}</select>
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...rest} className={cx(inputCls, 'h-auto py-2', className)} />
}

export function Segmented<T extends string>({ value, onChange, options, size = 'md' }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex p-1 rounded-xl bg-slate-100 ring-1 ring-inset ring-slate-200/70">
      {options.map(o => (
        <button
          key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cx('rounded-lg font-medium transition-all whitespace-nowrap', size === 'sm' ? 'px-2.5 h-7 text-xs' : 'px-3.5 h-8 text-sm',
            value === o.value ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800')}
        >{o.label}</button>
      ))}
    </div>
  )
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2.5 text-sm text-slate-700">
      <span className={cx('relative w-9 h-5 rounded-full transition-colors', checked ? 'bg-indigo-600' : 'bg-slate-300')}>
        <span className={cx('absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform', checked && 'translate-x-4')} />
      </span>
      {label}
    </button>
  )
}

export function Confirm({ open, title, text, confirmText = 'Tasdiqlash', danger, loading, onConfirm, onClose }: {
  open: boolean; title: string; text?: ReactNode; confirmText?: string; danger?: boolean; loading?: boolean; onConfirm: () => void; onClose: () => void
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" footer={<>
      <Button variant="ghost" onClick={onClose}>Bekor qilish</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>{confirmText}</Button>
    </>}>
      <div className="text-sm text-slate-600 leading-relaxed">{text}</div>
    </Modal>
  )
}

/** O'zbekiston davlat raqami ko'rinishidagi belgi */
export function Plate({ value, small }: { value?: string | null; small?: boolean }) {
  const v = String(value || '').replace(/\s+/g, '').toUpperCase()
  const m = v.match(/^(\d{2})(.*)$/)
  return (
    <span className={cx('inline-flex items-stretch rounded-md ring-1 ring-slate-800/80 bg-white font-mono font-semibold text-slate-900 overflow-hidden tracking-wide', small ? 'text-[11px] h-5' : 'text-xs h-6')}>
      {m ? <>
        <span className="px-1.5 flex items-center border-r border-slate-800/60">{m[1]}</span>
        <span className="px-1.5 flex items-center">{m[2]}</span>
      </> : <span className="px-1.5 flex items-center">{v || '—'}</span>}
      <span className="w-2 bg-gradient-to-b from-sky-500 via-white to-emerald-500 opacity-80" />
    </span>
  )
}
