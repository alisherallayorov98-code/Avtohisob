// Robot tahlilchi: savol-javob → topilmalar. Mantiq lib/robot/ da (sof, testlangan), bu yerda faqat ko'rinish.
// Hech narsani o'zi o'zgartirmaydi; "Yashirish" 30 kunga (appSettings.robotHidden — hamma qurilmada bir xil).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from '../router';
import { useData } from '../context/DataContext';
import CustomerCard from '../components/CustomerCard';
import NotifyModal from '../components/NotifyModal';
import { runRobot } from '../lib/robot/rules';
import { QUESTIONS } from '../lib/robot/answers';
import { money } from '../lib/robot/base';
import { api } from '../api';

const HEAD = {
  xato: ['Shoshilinch', "Bugun hal qiling"],
  ogoh: ['Qarab chiqing', "Shu hafta ichida ko'ring"],
  maslahat: ['Maslahat', "Foydasi tegishi mumkin"],
};
const SHOW = 4;

function Finding({ f, onHide, onCard, onMsg, go }) {
  const [all, setAll] = useState(false);
  const items = all ? f.items : f.items.slice(0, SHOW);
  return (
    <article className={`rb-f ${f.level}`}>
      <header>
        <div><h3>{f.title}</h3>{f.why && <p>{f.why}</p>}</div>
        <button className="sh-go" onClick={() => go(f.to)}>{f.btn}</button>
      </header>
      {items.map(i => (
        <div className={`rb-i ${i.value > 0 || i.msg ? '' : 'solo'}`} key={i.key}>
          <div className="rb-t">
            {i.card ? <button className="rb-n" onClick={() => onCard(i.card)}>{i.text}</button> : <b>{i.text}</b>}
            {i.sub && <small>{i.sub}</small>}
          </div>
          {i.value > 0 && <span>{money(i.value)} so'm</span>}
          <div className="rb-b">
            {i.msg && <button onClick={() => onMsg(i)}>Xabar yozish</button>}
            {!f.code.startsWith('audit-') && <button className="q" onClick={() => onHide(f, i)}>Yashirish</button>}
          </div>
        </div>
      ))}
      {f.items.length > SHOW && <button className="rb-more" onClick={() => setAll(!all)}>{all ? "Kamroq ko'rsatish" : `Yana ${f.items.length - SHOW} ta`}</button>}
    </article>
  );
}

export default function Robot() {
  const data = useData();
  const navigate = useNavigate();
  const [entries, setEntries] = useState([]);
  const [noJournal, setNoJournal] = useState(false);
  const [q, setQ] = useState(null);
  const [card, setCard] = useState(null);
  const [msg, setMsg] = useState(null);
  const hidden = data.appSettings?.robotHidden || {};

  useEffect(() => {
    let live = true;
    api.getAudit(500).then(r => { if (live) setEntries(r?.entries || []); }).catch(() => { if (live) setNoJournal(true); });
    return () => { live = false; };
  }, []);

  const now = Date.now();
  const isAdmin = data.currentUser?.role === 'admin';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const r = useMemo(() => runRobot(data, { now, entries, hidden }), [data, entries]);
  const ans = q && QUESTIONS.find(x => x.key === q).a(data, now);

  const hide = (f, i) => {
    const fresh = Object.fromEntries(Object.entries(hidden).filter(([, at]) => now - at < 30 * 864e5));
    data.updateAppSettings({ robotHidden: { ...fresh, [`${f.code}|${i.key}`]: now } });
  };

  if (!isAdmin) return <p className="sh-ok">Bu sahifani faqat rahbar ko'ra oladi.</p>;

  return (
    <div className="rb">
      <p className="rb-say">
        {r.findings.length === 0 ? "Hammasini tekshirdim. Hozir qarash kerak bo'lgan narsa yo'q."
          : <>Hammasini tekshirdim, <b>{r.findings.length} ta narsa</b> topdim.{r.xato > 0 ? <> <b className="bad">{r.xato} tasi shoshilinch.</b></> : " Shoshilinchi yo'q."}</>}
      </p>

      <section className="rb-q">
        <h2>Robotdan so'rang</h2>
        <div className="rb-chips">
          {QUESTIONS.map(x => <button key={x.key} className={q === x.key ? 'on' : ''} aria-expanded={q === x.key} onClick={() => setQ(q === x.key ? null : x.key)}>{x.q}</button>)}
        </div>
        {ans && (
          <div className="rb-a" role="status">
            <p>{ans.say}</p>
            {ans.rows.length > 0 && (
              <dl>{ans.rows.map(([k, v, s], n) => (
                <div key={n}><dt>{ans.cards ? <button className="rb-n" onClick={() => setCard(k)}>{k}</button> : k}{s && <small>{s}</small>}</dt><dd>{v}</dd></div>
              ))}</dl>
            )}
            {ans.note && <small>{ans.note}</small>}
            {ans.to && <button className="sh-go" onClick={() => navigate(ans.to)}>{ans.btn}</button>}
          </div>
        )}
      </section>

      {['xato', 'ogoh', 'maslahat'].map(l => {
        const list = r.findings.filter(f => f.level === l);
        return list.length > 0 && (
          <section key={l}>
            <h2>{HEAD[l][0]}<small>{HEAD[l][1]}</small></h2>
            {list.map(f => <Finding key={f.code} f={f} go={navigate} onHide={hide} onCard={setCard} onMsg={setMsg} />)}
          </section>
        );
      })}

      {noJournal && <p className="rb-foot">Internet yo'q: xodimlar nima qilgani tekshirilmadi.</p>}
      {r.hiddenCount > 0 && (
        <p className="rb-foot">{r.hiddenCount} ta narsa yashirilgan, 30 kundan keyin qaytadi. <button className="rb-n" onClick={() => data.updateAppSettings({ robotHidden: {} })}>Hozir qaytarish</button></p>
      )}

      {card && <CustomerCard name={card} onClose={() => setCard(null)} />}
      {msg && <NotifyModal name={msg.text} phone={msg.phone} defaultText={msg.msg} onClose={() => setMsg(null)} />}
    </div>
  );
}
