// Yozib tanlanadigan ro'yxat (mijoz, zavod): ko'rinishi va klaviatura SHU yerda, ma'lumotni chaqiruvchi beradi.
// items: [{ key, name, sub, tag }], isNew — yozilgan nom bazada yo'q, onAdd — yangi qo'shish oynasi.
import { useState } from 'react';

export default function Pick({ value, onChange, items, hint, isNew, addLabel, saveLabel, onAdd, placeholder, required, inputId, width, style }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const q = value.trim().toLowerCase();
  const mark = (t) => { const i = q ? t.toLowerCase().indexOf(q) : -1; return i < 0 ? t : <>{t.slice(0, i)}<mark>{t.slice(i, i + q.length)}</mark>{t.slice(i + q.length)}</>; };
  const shut = () => { setOpen(false); setAt(-1); };
  const take = (name) => { onChange(name); shut(); };
  const add = () => { shut(); onAdd(); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setAt(i => Math.min(i + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(i - 1, -1)); }
    else if (e.key === 'Enter' && open && items[at]) { e.preventDefault(); take(items[at].name); }
    else if (e.key === 'Escape' && open) shut();
  };
  return (
    <div className="cs">
      <div className="cs-i">
        <input id={inputId} value={value} placeholder={placeholder} required={required} autoComplete="off" style={{ width, ...style }}
          onChange={e => { onChange(e.target.value); setOpen(true); setAt(-1); }} onFocus={() => setOpen(true)} onBlur={shut} onKeyDown={onKey} />
        {open && (
          <div className="cs-l" onMouseDown={e => e.preventDefault()}>
            {items.map((x, i) => (
              <div key={x.key} className={i === at ? 'on' : ''} onClick={e => { e.preventDefault(); take(x.name); }}>
                <b>{mark(x.name)}</b><span>{x.tag && <i>{x.tag}</i>}{x.sub}</span>
              </div>
            ))}
            {!items.length && <p>{hint}</p>}
            <div className="cs-n" onClick={e => { e.preventDefault(); add(); }}>{addLabel}</div>
          </div>
        )}
        {isNew && !open && <button type="button" className="cs-s" onClick={add}>{saveLabel}</button>}
      </div>
      <button type="button" className="cs-b" title={addLabel} aria-label={addLabel} onClick={add}>+</button>
    </div>
  );
}
