// Pul maydoni matni: ekranda "1 000 000", holatda (state) esa "1000000" — hisob-kitob o'zgarmaydi.
export const cleanMoney = (text) => {
  const s = String(text ?? '').replace(/\s/g, '').replace(/,/g, '.');
  const neg = s.startsWith('-') ? '-' : '';
  const [a, ...rest] = s.replace(/[^\d.]/g, '').split('.');
  const int = a.replace(/^0+(?=\d)/, '');
  return neg + int + (rest.length ? '.' + rest.join('') : '');
};
export const showMoney = (raw) => {
  const c = cleanMoney(raw);
  const neg = c.startsWith('-') ? '-' : '';
  const [int, dec] = c.replace('-', '').split('.');
  return neg + int.replace(/\B(?=(\d{3})+$)/g, ' ') + (dec !== undefined ? ',' + dec : '');
};
