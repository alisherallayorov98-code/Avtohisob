// Tiketdan qancha sement ketgani.
// Ilgari "Ketdi" faqat bot yozadigan `usedTonna` edi — botsiz u doim 0 bo'lib turardi.
// Endi shu tiket raqami yozilgan yuklardan (Olingan tonna) hisoblanadi, bot sarfi ustiga qo'shiladi.
// Zavod yukiga bog'lanmagan, lekin tiketi yozilgan sotuv ham kiradi (yukka bog'langani — ikki marta sanalmaydi).
import { ticketFromCard, ticketKey } from './birjaRecon.js';

const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const keyOf = (r) => ticketKey(String(r?.contractNo || '').trim() || ticketFromCard(r?.cardName));

export function ticketUse(ticket, recvRows = [], salesRows = []) {
  const key = ticketKey(ticket?.number);
  const loads = [];
  if (key) {
    (recvRows || []).forEach(r => {
      if (!r.pending && keyOf(r) === key) loads.push({ id: `r${r.id}`, date: r.date, info: [r.source, r.vehicleNo].filter(Boolean).join(' · '), tons: num(r.tons), at: num(r.createdAt || r.id) });
    });
    const recvIds = new Set((recvRows || []).map(r => r.id));
    (salesRows || []).forEach(r => {
      if (r.recvId != null && recvIds.has(r.recvId)) return;
      if (keyOf(r) === key) loads.push({ id: `s${r.id}`, date: r.date, info: `Sotuv: ${r.customer || ''}`, tons: num(r.tons), at: num(r.createdAt || r.id) });
    });
  }
  loads.sort((a, b) => b.at - a.at);
  return { loads, used: Math.round((loads.reduce((s, l) => s + l.tons, 0) + num(ticket?.usedTonna)) * 1000) / 1000 };
}
