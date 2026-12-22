// ─────────────────────────────────────────────────────────────────────────────
// Mijozga xabar yuborish oynasi. Bot/SMS xizmati kerak emas: xabar xodimning
// O'Z telefoni yoki Telegrami orqali ketadi — dastur matnni tayyorlab beradi.
// Props: name, phone, defaultText, onClose
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react';
import { createPortal } from 'react-dom';

const intl = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length === 9 ? `+998${d}` : d ? `+${d}` : ''; };

export default function NotifyModal({ name = '', phone = '', defaultText = '', onClose }) {
  const [text, setText] = useState(defaultText);
  const [copied, setCopied] = useState(false);
  const tel = intl(phone);

  const copy = async () => {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const t = document.getElementById('sm-notify-text');
      t?.select(); document.execCommand('copy');
    }
    setCopied(true); setTimeout(() => setCopied(false), 2500);
  };

  return createPortal(
    <div className="sement-root sm-modal" onClick={onClose}>
      <div onClick={e => e.stopPropagation()} role="dialog" aria-label="Mijozga xabar">
        <header><b>{name || 'Mijoz'}ga xabar</b><button onClick={onClose} aria-label="Yopish">✕</button></header>
        <p>{tel || "Telefon raqami yozilmagan. Uni mijoz ma'lumotiga qo'shing."}</p>
        <textarea id="sm-notify-text" value={text} onChange={e => setText(e.target.value)} rows={6} placeholder="Xabar matni" />
        <div className="acts">
          {tel && <a className="btn" href={`tel:${tel}`}>Qo'ng'iroq</a>}
          {tel && <a className="btn q" href={`sms:${tel}?body=${encodeURIComponent(text)}`}>SMS yozish</a>}
          {tel && <a className="btn q" href={`https://t.me/${tel}`} target="_blank" rel="noreferrer" onClick={copy}>Telegram</a>}
          <button className="btn q" onClick={copy}>{copied ? 'Nusxa olindi' : 'Matndan nusxa olish'}</button>
        </div>
        <p className="tip">Telegram bosilsa, matn nusxalanadi va mijoz suhbati ochiladi. U yerda matnni qo'ying va yuboring.</p>
      </div>
    </div>,
    document.body
  );
}
