import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from '../router';
import { useData } from '../context/DataContext';
import { BOT_ENABLED } from '../lib/features';
import Backup from '../components/settings/Backup';
import { Company, Opening } from '../components/settings/Company';
import ImportTab from '../components/settings/ImportTab';
import { CementTypes, Tariffs, Warehouses } from '../components/settings/Lists';
import Workers from '../components/settings/Workers';
import ZayavkaBotSettings from '../components/settings/ZayavkaBotSettings';

// Kalitlar manzilda ishlatiladi (?tab=opening) — o'zgartirilmasin
const TABS = [
  ['workers', 'Xodimlar', Workers],
  ['sklad', 'Omborlar', Warehouses],
  ['app', 'Korxona va chek', Company],
  ['cement', 'Sement turlari', CementTypes],
  ['tariflar', 'Haydovchi tariflari', Tariffs],
  ['opening', 'Boshidagi qoldiq', Opening],
  ['import', "Excel'dan olish", ImportTab],
  ['backup', 'Nusxa olish', Backup],
  ...(BOT_ENABLED ? [['zayavka', 'Zayavka bot', ZayavkaBotSettings]] : []),
];

export default function Settings() {
  const { currentUser } = useData();
  const [sp, setSp] = useSearchParams();
  const [msg, setMsg] = useState('');
  const say = useCallback((t) => setMsg(t), []);
  useEffect(() => {
    if (!msg) return undefined;
    const t = setTimeout(() => setMsg(''), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  // Server bu yerdagi o'zgarishni faqat rahbardan qabul qiladi
  if (currentUser?.role !== 'admin') return <p className="sh-ok">Sozlamalarni faqat rahbar ko'ra oladi.</p>;
  const [tab, , View] = TABS.find(t => t[0] === sp.get('tab')) || TABS[0];
  return (
    <div className="pg">
      <div className="chips">{TABS.map(([k, l]) => <button key={k} className={k === tab ? 'on' : ''} onClick={() => setSp({ tab: k }, { replace: true })}>{l}</button>)}</div>
      <View say={say} />
      {msg && <div className="ks-t" role="status">{msg}</div>}
    </div>
  );
}
