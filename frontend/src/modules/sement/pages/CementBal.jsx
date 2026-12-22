// Sement qoldig'i: qancha bor va bu raqam qayerdan chiqqani.
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { canOpen } from '../menu';
import ExcelExport from '../components/ExcelExport';

const fmt = (n) => (Math.round(Number(n || 0) * 100) / 100).toLocaleString('ru-RU');

export default function CementBal() {
  const navigate = useNavigate();
  const { cementOpening, totalCementBalance, totalRecvTons, totalSoldTons, totalSalesTons, cementByWarehouse, skladRows, totalSkladKg, pendingRecvTons, currentUser, cementFixTons } = useData();
  const role = currentUser?.role || '';
  const sold = Number(totalSoldTons || 0) + Number(totalSalesTons || 0);
  // Kilolab sotishga ajratilgan sement tonnalab qoldiqdan chiqadi — alohida ko'rsatilmasa hisob to'g'ri kelmaydi
  const toKg = (skladRows || []).filter(r => r.type === 'kirim' && r.sourceId).reduce((s, r) => s + Number(r.kg || 0), 0) / 1000;
  const kgLeft = Number(totalSkladKg || 0) / 1000;
  const total = Number(totalCementBalance || 0) + kgLeft;
  const pending = Number(pendingRecvTons || 0);
  const rows = [
    ["Boshida bor edi", Number(cementOpening.tons || 0), cementOpening.date || '', null],
    ['Zavoddan oldik', Number(totalRecvTons || 0), '', '/recv_tons'],
    ['Sotdik', -sold, '', '/distribution'],
    ...(cementFixTons ? [["Sanab to'g'riladik", cementFixTons, '', '/sanash']] : []),
    ...(toKg > 0.0001 ? [['Kilolab sotishga ajratdik', -toKg, `shundan ${fmt(kgLeft)} tonna qoldi`, '/kassir']] : []),
  ];

  return (
    <>
      <p className="rb-say">Omborda <b className={total < 0 ? 'bad' : ''}>{fmt(total)} tonna</b> sement bor.{pending > 0.0001 && <> Yana {fmt(pending)} tonna kelgan, lekin hali tasdiqlanmagan.</>}</p>
      {total < 0 && <p className="pg-t bad">Qoldiq minusda: olingandan ko'p sotilgan. Zavoddan kelgan yuk yozilmay qolgan bo'lishi mumkin.</p>}
      <div className="sh-has ks-b">
        <div><span>Tonnalab sotishga</span><b>{fmt(totalCementBalance)} t</b></div>
        <div><span>Kilolab sotishga</span><b>{fmt(kgLeft)} t</b><em>{fmt(totalSkladKg)} kg</em></div>
      </div>

      <div className="pg-bar">
        {canOpen('/recv_tons', role) && pending > 0.0001 && <button className="btn" onClick={() => navigate('/recv_tons')}>Kelgan yukni tasdiqlash</button>}
        {canOpen('/sanash', role) && <button className="btn q" onClick={() => navigate('/sanash')}>Omborni sanash</button>}
        <ExcelExport filename="Sement_qoldigi" sheetName="Sement" title="Sement qoldig'i"
          columns={[{ header: 'Nima', key: 'k' }, { header: 'Tonna', key: 'v' }]}
          rows={[...rows.map(([k, v]) => ({ k, v })), { k: 'Tonnalab sotishga qoldi', v: Number(totalCementBalance || 0) }, { k: 'Kilolab sotishga qoldi', v: kgLeft }, { k: 'Hammasi', v: total }, ...cementByWarehouse.map(w => ({ k: `Ombor: ${w.name}`, v: Number(w.balance || 0) }))]} />
      </div>

      <h2 className="rt-h">Bu raqam qayerdan chiqdi</h2>
      <table className="tb nar">
        <tbody>
          {rows.map(([l, v, note, to]) => (
            <tr key={l}>
              <td className="h">{to && canOpen(to, role) ? <button className="rb-n" onClick={() => navigate(to)}>{l}</button> : l}{note && <small>{note}</small>}</td>
              <td className="n big" data-l="Tonna">{v > 0 ? '+' : v < 0 ? '−' : ''}{fmt(Math.abs(v))}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td>Tonnalab sotishga qoldi</td><td className="n" data-l="Tonna">{fmt(totalCementBalance)}</td></tr></tfoot>
      </table>

      {cementByWarehouse.length > 1 && <>
        <h2 className="rt-h">Omborlar</h2>
        <table className="tb nar">
          <thead><tr><th>Ombor</th><th className="n">Keldi</th><th className="n">Ketdi</th><th className="n">Qoldi, tonna</th></tr></thead>
          <tbody>{cementByWarehouse.map(w => (
            <tr key={w.id}><td className="h">{w.name}</td><td className="n" data-l="Keldi">{fmt(w.recv + w.opening)}</td><td className="n" data-l="Ketdi">{fmt(w.out)}{w.fix ? <small>sanab to'g'rilandi {w.fix > 0 ? '+' : '−'}{fmt(Math.abs(w.fix))}</small> : null}</td><td className={`n big ${w.balance < 0 ? 'bad' : ''}`} data-l="Qoldi">{fmt(w.balance)}</td></tr>
          ))}</tbody>
        </table>
      </>}
    </>
  );
}
