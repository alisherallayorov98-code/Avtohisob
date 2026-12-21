import { useState } from 'react';
import { useData } from '../context/DataContext';
import { sementStorage } from '../storage';

// Ko'p tashkilotli (SaaS) kirish: tashkilot nomi + xodim ismi + parol.
// Xodimlar ro'yxati ko'rsatilmaydi — boshqa tashkilot ma'lumoti sizib chiqmasin.
export default function Login() {
  const { login, appSettings } = useData();
  const [account, setAccount]   = useState(() => sementStorage.getItem('last_account') || '');
  const [name, setName]         = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState('');
  const [loading, setLoading]   = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!account || !name || !password) { setError('Tashkilot, ism va parolni kiriting.'); return; }
    setError(''); setLoading(true);
    const acc = account.trim().toLowerCase();
    const ok = await login(name.trim(), password, acc);
    setLoading(false);
    if (ok) { try { sementStorage.setItem('last_account', acc); } catch { /* ignore */ } }
    else setError("Tashkilot, ism yoki parol noto'g'ri (yoki tashkilot to'xtatilgan / server bilan aloqa yo'q).");
  };

  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: '#f0f2f5', fontFamily: 'Tahoma, sans-serif' }}>
      <div style={{ background: '#fff', padding: 40, borderRadius: 8, boxShadow: '0 4px 12px rgba(0,0,0,0.1)', width: '100%', maxWidth: 400 }}>
        <h2 style={{ textAlign: 'center', color: appSettings.themeColor, marginBottom: 8 }}>{appSettings.appName}</h2>
        <p style={{ textAlign: 'center', color: '#666', marginBottom: 24 }}>Dasturga kirish</p>

        {error && (
          <div style={{ background: '#ffebee', color: '#c62828', padding: 10, borderRadius: 4, marginBottom: 16, textAlign: 'center', fontSize: 13, border: '1px solid #ef9a9a' }}>{error}</div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={lbl}>Tashkilot</label>
            <input type="text" value={account} onChange={e => setAccount(e.target.value)} placeholder="Sizga berilgan tashkilot nomi" style={inp} autoCapitalize="none" autoComplete="organization" />
          </div>
          <div>
            <label style={lbl}>Ism (login)</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Sizga berilgan login" style={inp} autoComplete="username" />
          </div>
          <div>
            <label style={lbl}>Parol</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Parolingiz" style={inp} autoComplete="current-password" />
          </div>

          <button type="submit" disabled={loading} style={{
            background: appSettings.themeColor, color: '#fff', border: 'none', padding: 12,
            borderRadius: 4, fontSize: 15, fontWeight: 'bold', cursor: loading ? 'wait' : 'pointer', marginTop: 8, opacity: loading ? 0.7 : 1,
          }}>
            {loading ? 'Iltimos kuting...' : 'Kirish'}
          </button>
          <div style={{ fontSize: 11, color: '#888', textAlign: 'center' }}>
            Login va parolni xizmat ko'rsatuvchidan oling.
          </div>
        </form>
      </div>
    </div>
  );
}

const lbl = { display: 'block', fontSize: 12, fontWeight: 'bold', color: '#555', marginBottom: 6 };
const inp = { width: '100%', padding: 10, border: '1px solid #ccc', borderRadius: 4, fontSize: 14, boxSizing: 'border-box' };
