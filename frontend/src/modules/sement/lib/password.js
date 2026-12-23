// Xodim paroli qoidasi. Serverda aynan shu qoida: backend modules/sement/lib/password.ts
const COMMON = ['123456', '1234567', '12345678', '123456789', '1234567890', '654321', '123123', '112233', 'qwerty', 'qwerty123', 'password', 'parol123'];

/** Parol yaramasa — sababi (oddiy gap), yaxshi bo'lsa — '' */
export function passwordProblem(password, name = '') {
  const p = String(password || '').trim().toLowerCase();
  if (p.length < 6) return "Parol kamida 6 ta belgidan iborat bo'lsin.";
  if (/^(.)\1+$/.test(p) || COMMON.includes(p)) return 'Bu parol juda oson, birov topib oladi. Boshqasini yozing.';
  if (name && p === String(name).trim().toLowerCase()) return "Parol ismning o'zi bo'lmasin.";
  return '';
}
