// Qoldiqlar: naqd, bank, Click, sement va kunlik ish — bitta sahifada, ?tab= bilan ochiladi.
import { useSearchParams } from '../router';
import { useData } from '../context/DataContext';
import MoneyChannel from '../components/MoneyChannel';
import CementBal from './CementBal';
import DailyWork from './DailyWork';

const TABS = [
  ['cash', 'Naqd', ['admin', 'sotuvchi']],
  ['bank', 'Bank', ['admin', 'sotuvchi']],
  ['click', 'Click', ['admin', 'sotuvchi']],
  ['cement', 'Sement', ['admin', 'omborchi', 'sotuvchi']],
  ['daily', 'Kunlik ish', ['admin']],
];

export default function UmumiyMalumot() {
  const { currentUser } = useData();
  const role = currentUser?.role === 'kassir' ? 'sotuvchi' : currentUser?.role;
  const tabs = TABS.filter(t => t[2].includes(role));
  const [sp, setSp] = useSearchParams();
  const tab = tabs.find(t => t[0] === sp.get('tab'))?.[0] || tabs[0]?.[0];
  const readOnly = role !== 'admin';

  if (!tab) return <p className="sh-ok">Bu sahifa sizga ochilmagan.</p>;
  return (
    <div className="pg">
      <div className="chips">
        {tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setSp({ tab: k })}>{l}</button>)}
      </div>
      {tab === 'cash' && <MoneyChannel key="naqd" channel="naqd" name="Kassada" inName="Naqd" readOnly={readOnly} />}
      {tab === 'bank' && <MoneyChannel key="bank" channel="bank" name="Bankda" inName="Bank" readOnly={readOnly} />}
      {tab === 'click' && <MoneyChannel key="click" channel="click" name="Clickda" inName="Click" readOnly={readOnly} />}
      {tab === 'cement' && <CementBal />}
      {tab === 'daily' && <DailyWork />}
    </div>
  );
}
