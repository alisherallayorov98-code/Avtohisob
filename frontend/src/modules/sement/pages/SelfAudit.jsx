// Xatolarni tekshirish: hisob-kitob bir-biriga to'g'ri keladimi. Mantiq lib/auditState.js, maslahat lib/auditHelp.js.
import { useMemo } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import { auditState, auditSummary } from '../lib/auditState';
import { AUDIT_HELP } from '../lib/auditHelp';

const CHECKS = [
  "Qarz to'lovlari va ularning jamisi", "Qarzidan ko'p to'lagan mijozlar", 'Avansdan ishlatilgan pul', "Ishchilarga berilgan oylik",
  'Ikki marta saqlangan yozuvlar', 'Minus bilan yozilgan summa va tonna', "Sotuvi o'chirilgan, puli qolgan yozuvlar", 'Kassa, bank, Click va sement minusda emasligi',
  "Mijozlar ro'yxati", "Zavodga ortiqcha to'lov", "Mashinadan kelganidan ko'p sotilgan sement", 'Tasdiqlanmagan yukdan sotuv', "Kassadan bankka ko'chirilgan pul", "Noto'g'ri yozilgan sanalar",
  "Qarzga to'langan pul kassada borligi", 'Har sotuvning puli yoki qarzi',
];

export default function SelfAudit() {
  const data = useData();
  const navigate = useNavigate();
  const findings = useMemo(() => auditState(data), [data]);
  const { xato, ogoh } = auditSummary(findings);

  return (
    <div className="pg rb">
      <p className="rb-say">{findings.length === 0 ? "Hammasi joyida. Hisobda xato yo'q."
        : <>{xato > 0 && <b className="bad">{xato} ta xato bor.</b>}{xato > 0 && ogoh > 0 && ' '}{ogoh > 0 && <>{ogoh} ta narsani qarab chiqing.</>}</>}</p>
      {[['xato', 'Xato', "Hisob buzilgan, bugun tuzating"], ['ogoh', 'Qarab chiqing', "To'g'ri bo'lishi ham mumkin"]].map(([level, head, sub]) => {
        const list = findings.filter(f => f.level === level);
        return list.length > 0 && (
          <section key={level}>
            <h2>{head}<small>{sub}</small></h2>
            {list.map(f => { const [what, to, btn] = AUDIT_HELP[f.code] || []; return (
              <article key={f.code} className={`rb-f ${level}`}>
                <header><div><h3>{f.title}</h3>{what && <p>{what}</p>}</div>{to && <button className="sh-go" onClick={() => navigate(to)}>{btn}</button>}</header>
                {[].concat(f.detail || []).map((d, i) => <div className="rb-i solo" key={i}><div className="rb-t">{d}</div></div>)}
              </article>
            ); })}
          </section>
        );
      })}
      <h2 className="rt-h">Nimalar tekshirildi</h2>
      <ul className="au-c">{CHECKS.map(c => <li key={c}>{c}</li>)}</ul>
    </div>
  );
}
