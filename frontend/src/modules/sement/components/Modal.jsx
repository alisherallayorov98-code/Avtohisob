import { createPortal } from 'react-dom';

/** Oddiy oyna. wide — jadvalli/uzun oynalar: tashqi fon o'zi suriladi, ichidagi tanlash ro'yxati kesilmaydi. */
export default function Modal({ title, onClose, wide = false, children }) {
  return createPortal(
    <div className={`sement-root sm-modal ${wide ? 'lg' : ''}`} onClick={onClose}>
      <div className={`pf pg ${wide === 'xl' ? 'xl' : ''}`} onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
        <header><b>{title}</b><button type="button" onClick={onClose} aria-label="Yopish">✕</button></header>
        {children}
      </div>
    </div>, document.body);
}
