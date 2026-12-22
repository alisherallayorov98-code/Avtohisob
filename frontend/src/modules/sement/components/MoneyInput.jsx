// <input type="number"> o'rniga: yozayotganda "1 000 000" ko'rinadi (nol adashmasin).
// onChange'ga e.target.value TOZA son bo'lib keladi — chaqiruvchi kod o'zgarmaydi.
import { useLayoutEffect, useRef } from 'react';
import { cleanMoney, showMoney } from '../lib/moneyText';

export default function MoneyInput({ value, onChange, min, step, ...rest }) {
  const ref = useRef(null);
  const tail = useRef(null); // kursordan o'ngda nechta belgi (probelsiz) qolgan
  const text = showMoney(value);
  useLayoutEffect(() => {
    if (tail.current === null || !ref.current) return;
    let pos = text.length, left = tail.current;
    while (pos > 0 && left > 0) { pos -= 1; if (text[pos] !== ' ') left -= 1; }
    ref.current.setSelectionRange(pos, pos);
    tail.current = null;
  });
  return (
    <input {...rest} ref={ref} type="text" inputMode="decimal" autoComplete="off" value={text}
      onChange={e => {
        const el = e.target;
        tail.current = el.value.slice(el.selectionStart ?? el.value.length).replace(/\s/g, '').length;
        onChange({ target: { value: cleanMoney(el.value) } });
      }} />
  );
}
