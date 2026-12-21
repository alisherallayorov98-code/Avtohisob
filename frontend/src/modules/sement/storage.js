// Brauzer xotirasi (localStorage) kalitlari AutoHisob va boshqa modullar bilan to'qnashmasligi uchun
// barcha kalitlar `sement:` old qo'shimchasi bilan saqlanadi.
const P = 'sement:';
export const sementStorage = {
  getItem: (k) => localStorage.getItem(P + k),
  setItem: (k, v) => localStorage.setItem(P + k, v),
  removeItem: (k) => localStorage.removeItem(P + k),
};
