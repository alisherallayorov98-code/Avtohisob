// "Bu raqam qayerdan?" — bosh sahifadagi qoldiq bosilganda: nimalardan yig'ilgani va har qismning yozuvlari.
// Hisob lib/balanceParts.js da.
import { useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { buildParts, gapOf } from '../lib/balanceParts';
import { canOpen } from '../menu';
import CustomerCard from './CustomerCard';
import Modal from './Modal';

const fmt  = (n) => Number(n || 0).toLocaleString('ru-RU').replace(/,/g, ' ');
const fmtT = (n) => { const v = Number(n || 0); return v % 1 === 0 ? String(v) : v.toFixed(2); };
const TITLES = { naqd: 'Naqd pul', bank: 'Bankdagi pul', click: 'Clickdagi pul', cement: 'Ombordagi sement', debt: 'Bizga qarzlar' };

export default function BalanceBreakdown({ type, onClose }) {
  const data = useData();
  const navigate = useNavigate();
  const [card, setCard] = useState(null);
  const built = buildParts(type, data);
  if (!built) return null;
  const { total, unit, isTons, customList } = built;
  const role = data.currentUser?.role || '';
  const f = isTons ? fmtT : fmt;
  const gap = gapOf(built);
  // Bo'sh qismlar chalg'itadi, faqat raqami borlari ko'rinadi. Boshlang'ich qoldiq doim turadi: uni unutib qo'yishadi
  const parts = built.parts.filter(p => p.opening || Number(p.value));
  const go = (to) => { onClose(); navigate(to); };
  // "Eski savdo" menyuda yo'q, lekin sahifasi bor
  const link = (p) => (p.opening ? canOpen('/settings', role) && ['/settings?tab=opening', 'Tuzatish'] : p.to && (p.to === '/sold_tons' || canOpen(p.to, role)) && [p.to, "Ko'rish"]);

  return (
    <>
      <Modal title={TITLES[type]} wide onClose={onClose}>
        <p className="ks-s">{customList ? <>{customList.length ? <><b>{customList.length} ta mijoz</b> bizga <b>{fmt(total)} so'm</b> qarz.</> : "Hech kimning qarzi yo'q."}</> : <>Hozir <b className={Number(total) < 0 ? 'bad' : ''}>{f(total)} {unit}</b>. U quyidagilardan yig'ilgan:</>}</p>
        {gap && <p className="ks-s q">Hisob <b>{f(Math.abs(gap.diff))} {unit}</b> ga to'g'ri kelmayapti: qismlarini qo'shsak {f(gap.sum)} chiqadi. Dastur egasiga ayting.</p>}

        {customList ? <>
          {customList.length > 0 && <table className="tb"><tbody>{customList.slice(0, 12).map(([name, v]) => (
            <tr key={name}><td className="h"><button className="rb-n" onClick={() => setCard(name)}>{name}</button></td><td className="n big bad" data-l="Qarzi">{fmt(v)}</td></tr>
          ))}</tbody></table>}
          {customList.length > 0 && canOpen('/debts', role) && <div className="pg-go ks-e"><button className="btn" onClick={() => go('/debts')}>{customList.length > 12 ? `Hammasini ko'rish (${customList.length} ta)` : "Qarzlar bo'limi"}</button></div>}
        </> : (
          <table className="tb">
            <tbody>{parts.map((p, i) => { const l = link(p), v = Number(p.value || 0); return (
              <tr key={i}>
                <td className="h">{p.label}<small>{[p.count !== undefined && `${p.count} ta yozuv`, p.note, p.opening && v !== 0 && "yozuvlar o'chsa ham qoladi"].filter(Boolean).join(', ')}</small></td>
                <td className={`n big ${v < 0 ? 'bad' : v > 0 ? 'in' : ''}`} data-l={isTons ? 'Tonna' : "So'm"}>{v > 0 ? '+' : v < 0 ? '−' : ''}{f(Math.abs(v))}</td>
                <td className={`a ${l ? '' : 'e'}`}>{l && <div className="rb-b"><button className="q" onClick={() => go(l[0])}>{l[1]}</button></div>}</td>
              </tr>
            ); })}</tbody>
            <tfoot><tr><td>Hammasi</td><td className="n" data-l={isTons ? 'Tonna' : "So'm"}>{f(total)}</td><td className="e" /></tr></tfoot>
          </table>
        )}
      </Modal>
      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
    </>
  );
}
