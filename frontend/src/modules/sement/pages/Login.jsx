import { useState } from 'react';
import { useData } from '../context/DataContext';
import { sementStorage } from '../storage';

// Sementchi — kirish sahifasi. Ko'p tashkilotli: tashkilot nomi + xodim ismi + parol.
// Xodimlar ro'yxati ko'rsatilmaydi — boshqa tashkilot ma'lumoti sizib chiqmasin.
const BRAND = '#0b5cad';

export default function Login() {
  const { login } = useData();
  const [account, setAccount]   = useState(() => sementStorage.getItem('last_account') || '');
  const [name, setName]         = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw]     = useState(false);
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
    <div style={page}>
      <div style={card}>
        <div style={{ textAlign: 'center', marginBottom: 28 }}>
          <div style={logo}>🏗</div>
          <h1 style={{ margin: '14px 0 4px', fontSize: 28, color: '#0f2744', letterSpacing: 0.3 }}>Sementchi</h1>
          <div style={{ fontSize: 13, color: '#64748b' }}>Sement savdosi va hisob-kitob tizimi</div>
        </div>

        {error && <div style={errBox}>{error}</div>}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={lbl}>Tashkilot</label>
            <input type="text" value={account} onChange={e => setAccount(e.target.value)}
              placeholder="Sizga berilgan tashkilot nomi" style={inp} autoCapitalize="none" autoComplete="organization" autoFocus={!account} />
          </div>
          <div>
            <label style={lbl}>Ism (login)</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)}
              placeholder="Sizga berilgan login" style={inp} autoComplete="username" autoFocus={!!account} />
          </div>
          <div>
            <label style={lbl}>Parol</label>
            <div style={{ position: 'relative' }}>
              <input type={showPw ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)}
                placeholder="Parolingiz" style={{ ...inp, paddingRight: 44 }} autoComplete="current-password" />
              <button type="button" onClick={() => setShowPw(v => !v)} title={showPw ? 'Yashirish' : "Ko'rsatish"} style={eye}>
                {showPw ? '🙈' : '👁'}
              </button>
            </div>
          </div>

          <button type="submit" disabled={loading} style={{
            background: `linear-gradient(135deg, ${BRAND}, #1e88e5)`, color: '#fff', border: 'none', padding: 13,
            borderRadius: 10, fontSize: 15, fontWeight: 'bold', cursor: loading ? 'wait' : 'pointer',
            marginTop: 6, opacity: loading ? 0.7 : 1, boxShadow: '0 6px 16px rgba(11,92,173,0.35)',
          }}>
            {loading ? 'Iltimos kuting...' : 'Kirish'}
          </button>
        </form>

        <div style={{ marginTop: 22, fontSize: 12, color: '#94a3b8', textAlign: 'center', lineHeight: 1.6 }}>
          Login va parolni xizmat ko'rsatuvchidan oling.
        </div>
      </div>
    </div>
  );
}

const page = {
  display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', padding: 16,
  background: 'linear-gradient(135deg, #e8f1fb 0%, #f6f8fb 55%, #e3ecf7 100%)', fontFamily: 'Tahoma, Verdana, sans-serif',
};
const card = {
  background: '#fff', padding: '36px 36px 30px', borderRadius: 16, width: '100%', maxWidth: 410,
  boxShadow: '0 20px 50px rgba(15,39,68,0.14)', border: '1px solid #e2e8f0', boxSizing: 'border-box',
};
const logo = {
  width: 64, height: 64, borderRadius: 18, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center',
  fontSize: 32, background: `linear-gradient(135deg, ${BRAND}, #1e88e5)`, boxShadow: '0 8px 20px rgba(11,92,173,0.35)',
};
const errBox = {
  background: '#fef2f2', color: '#b91c1c', padding: '10px 12px', borderRadius: 8, marginBottom: 16,
  textAlign: 'center', fontSize: 13, border: '1px solid #fecaca',
};
const lbl = { display: 'block', fontSize: 12, fontWeight: 'bold', color: '#475569', marginBottom: 6 };
const inp = {
  width: '100%', padding: '11px 12px', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: 14,
  boxSizing: 'border-box', outline: 'none', background: '#f8fafc',
};
const eye = {
  position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)', background: 'transparent',
  border: 'none', cursor: 'pointer', fontSize: 16, padding: '6px 8px',
};
