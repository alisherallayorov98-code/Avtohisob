// Serverga ulanib bo'lmaganda chiqadigan to'siq. Butun dastur ATAYLAB yopiladi: holat bitta PUT bilan
// saqlanadi, aloqa tiklangach serverdagi nusxa olinadi — shu paytda yozilgani yo'qolib ketardi.
// DataContext har 15 soniyada o'zi qayta urinadi, tiklangach bu ekran yo'qoladi.
import { useEffect, useState } from 'react';

export default function ConnectionBlock({ onLogout }) {
  const [secs, setSecs] = useState(0);
  useEffect(() => { const t = setInterval(() => setSecs(s => s + 1), 1000); return () => clearInterval(t); }, []);
  return (
    <div className="sement-root cb">
      <div className="pg">
        <h1>Internet yoki server bilan aloqa yo'q</h1>
        <p>Hozir hech narsa yozib bo'lmaydi: yozganingiz saqlanmay qolardi. Oldingi yozuvlaringiz joyida.</p>
        <p className="ks-s">Dastur o'zi qayta ulanyapti ({secs} soniya). Aloqa kelsa, shu zahoti ochiladi.</p>
        <p>Uzoq kutib qolsangiz, internetni tekshiring.</p>
        <div className="pg-go"><button className="btn" onClick={() => window.location.reload()}>Hozir ulanib ko'rish</button>{onLogout && <button className="btn q" onClick={onLogout}>Chiqish</button>}</div>
      </div>
    </div>
  );
}
