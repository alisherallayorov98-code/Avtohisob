// Zayavka boti sozlamalari. Bot hali yo'q (BOT_ENABLED = false), shuning uchun ko'rinmaydi.
import { useState, useEffect } from 'react';
import { api } from '../../api';

const DEFAULT_TEMPLATE = `Доверенность на получение цемента
Наименование клиента: DAVR-SU MCHJ:
Номер клиента: 401061
Номер тикета - {tiket}
Дата погрузки: {sana}
Марка и вид цемента: {marka}
Количество тонн {tonna}
Номер машины {mashina}
____________________________

Имя получателя: сардор
Телефон получателя 943731116
Адрес доставки: Samarqand`;

const DEFAULT_LABELS = {
  tiket:   'Tiket raqami / Номер тикета',
  marka:   'Sement markasi / Марка и вид цемента',
  tonna:   'Tonna miqdori / Количество тонн',
  mashina: 'Mashina raqami / Номер машины',
};
const DEFAULT_OPTIONS = {
  marka: ['42.5H в россып', '42.5H в мешках', '32.5H в россып', '32.5H в мешках'],
  tonna: ['20', '22', '25', '27', '30', '50'],
};

export default function ZayavkaBotSettings({ themeColor }) {
  const [cfg, setCfg] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [log, setLog] = useState([]);
  const [showLog, setShowLog] = useState(false);

  const [form, setForm] = useState({
    botToken: '',
    groupChatId: '',
    companyName: '',
    template: DEFAULT_TEMPLATE,
    fieldLabels: DEFAULT_LABELS,
    fieldOptions: DEFAULT_OPTIONS,
    optionalFields: [],
    autoFields: ['sana'],
  });
  const [inviteCode, setInviteCode] = useState('');
  const [linkedUsers, setLinkedUsers] = useState([]);
  const [regenLoading, setRegenLoading] = useState(false);

  // Option editing state
  const [optField, setOptField] = useState('');
  const [optVal, setOptVal] = useState('');
  const [labelField, setLabelField] = useState('');
  const [labelVal, setLabelVal] = useState('');

  useEffect(() => {
    api.getZayavkaConfig().then(r => {
      if (r.ok) {
        setCfg(r.config);
        setInviteCode(r.config.inviteCode || '');
        setForm(f => ({
          ...f,
          botToken: r.config.hasToken ? '***' : '',
          groupChatId: r.config.groupChatId || '',
          companyName: r.config.companyName || '',
          template: r.config.template || DEFAULT_TEMPLATE,
          fieldLabels: r.config.fieldLabels || DEFAULT_LABELS,
          fieldOptions: r.config.fieldOptions || DEFAULT_OPTIONS,
          optionalFields: r.config.optionalFields || [],
          autoFields: r.config.autoFields || ['sana'],
        }));
      }
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const save = async () => {
    setSaving(true); setMsg('');
    try {
      await api.saveZayavkaConfig({
        botToken: form.botToken === '***' ? undefined : form.botToken,
        groupChatId: form.groupChatId,
        companyName: form.companyName,
        template: form.template,
        fieldLabels: form.fieldLabels,
        fieldOptions: form.fieldOptions,
        optionalFields: form.optionalFields,
        autoFields: form.autoFields,
      });
      setMsg('✅ Saqlandi! Bot qayta ishga tushdi.');
    } catch (e) {
      setMsg('❌ Xato: ' + e.message);
    } finally {
      setSaving(false);
    }
  };

  const loadLog = async () => {
    try { const r = await api.getZayavkaLog(20); setLog(r.log || []); setShowLog(true); } catch { /* */ }
  };

  // Extract fields from template for label/options editing
  const extractFields = (tmpl) => {
    const seen = new Set(); const fields = [];
    for (const m of (tmpl || '').matchAll(/\{(\w+)\}/g)) {
      if (!seen.has(m[1]) && m[1] !== 'number') { seen.add(m[1]); fields.push(m[1]); }
    }
    return fields;
  };

  const templateFields = extractFields(form.template);

  const sInput = { padding: '8px 12px', fontSize: 13, border: '1px solid #ccc', borderRadius: 4, width: '100%', boxSizing: 'border-box' };
  const sBtn   = { padding: '8px 16px', background: themeColor, color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontWeight: 'bold', fontSize: 13 };

  if (loading) return <div style={{ padding: 24, color: '#888' }}>Yuklanmoqda...</div>;

  return (
    <div style={{ maxWidth: 720 }}>
      {/* Yo'riqnoma */}
      <div style={{ background: '#e8f5e9', border: '1px solid #a5d6a7', borderRadius: 8, padding: 16, marginBottom: 20, fontSize: 13, lineHeight: 1.7 }}>
        <strong style={{ color: '#166534', fontSize: 14 }}>Zayavka Bot — qanday ishlaydi?</strong>
        <ol style={{ margin: '8px 0 0 20px', padding: 0 }}>
          <li>BotFather'dan bot yarating → tokenini kiriting → <strong>Saqlang</strong></li>
          <li>Botni guruhga <strong>admin</strong> qilib qo'shing ({"Xabarlarni o'chirish"} huquqi bilan)</li>
          <li>Guruhda <code>/chatid</code> yozing → Guruh Chat ID ga kiriting → Saqlang</li>
          <li>Quyidagi <strong>Invite havolani</strong> xodimga yuboring — u bosishi bilan korxonangizga ulanadi</li>
          <li>Xodim: <strong>📋 Yangi zayavka</strong> tugmasi → tiket tanlaydi → 2-3 savol → guruhga boradi</li>
          <li>Bekor qilish: <strong>🗑 Bekor qilish</strong> tugmasi → guruhdan o'chiriladi, tiket qoldig'i qaytadi</li>
        </ol>
        <div style={{ marginTop: 8, color: '#555', background: '#f1f8e9', border: '1px solid #c5e1a5', borderRadius: 4, padding: '8px 12px' }}>
          <strong>Shablon:</strong> <code>{`{tiket}`}</code>, <code>{`{marka}`}</code>, <code>{`{tonna}`}</code>, <code>{`{mashina}`}</code> — bot so'raydi.<br/>
          <code>{`{sana}`}</code> — avtomatik (bugungi sana). <code>{`{number}`}</code> — tartib raqam. Qolgan matn o'zgarmaydi.<br/>
          <strong>Tiket tanlansa</strong> — tiket va marka avtomatik to'ldiriladi, faqat mashina+tonna so'raladi.
        </div>
      </div>

      {/* Token va Chat ID */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20, marginBottom: 16 }}>
        <h4 style={{ margin: '0 0 14px', color: themeColor }}>Bot sozlamalari</h4>
        <div style={{ display: 'grid', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>Bot Token (BotFather'dan)</div>
            <input
              type="password"
              value={form.botToken}
              onChange={e => setForm(f => ({ ...f, botToken: e.target.value }))}
              placeholder={cfg?.hasToken ? '(o\'zgartirilmaydi — yangi token kiriting)' : '1234567890:AAFxxxxxxx...'}
              style={sInput}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>Guruh Chat ID (botni guruhga qo'shib /chatid yozing)</div>
            <input
              value={form.groupChatId}
              onChange={e => setForm(f => ({ ...f, groupChatId: e.target.value }))}
              placeholder="-1001234567890"
              style={sInput}
            />
          </div>
          <div>
            <div style={{ fontSize: 12, color: '#555', marginBottom: 4 }}>Korxona nomi (botda ko'rinadi)</div>
            <input
              value={form.companyName}
              onChange={e => setForm(f => ({ ...f, companyName: e.target.value }))}
              placeholder="masalan: Davr-Su MCHJ"
              style={{ ...sInput, maxWidth: 320 }}
            />
          </div>
        </div>

        {/* Invite link */}
        {inviteCode && (() => {
          const botUser = cfg?.botUsername || 'sementbuyurtma_bot';
          const link = `https://t.me/${botUser}?start=${inviteCode}`;
          return (
            <div style={{ marginTop: 18, background: '#e8f5e9', border: '1px solid #a5d6a7', borderRadius: 6, padding: 14 }}>
              <div style={{ fontSize: 12, fontWeight: 'bold', color: '#166534', marginBottom: 8 }}>
                Xodim uchun invite havola (shu link orqali kiradi)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  readOnly
                  value={link}
                  style={{ ...sInput, fontFamily: 'monospace', fontSize: 11, flex: 1, minWidth: 200, background: '#fff' }}
                  onClick={e => e.target.select()}
                />
                <button
                  onClick={() => { navigator.clipboard.writeText(link); }}
                  style={{ ...sBtn, background: '#43a047', padding: '8px 14px', whiteSpace: 'nowrap' }}>
                  Nusxa
                </button>
              </div>
              <div style={{ fontSize: 11, color: '#555', marginTop: 8 }}>
                Bu havolani xodimga yuboring — u ochishi bilan korxonangizga ulanadi va bot menyusi ochiladi.
              </div>
              <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  onClick={async () => {
                    if (!window.confirm('Yangi kod yaratiladi — eski havola ishlamay qoladi. Davom etamizmi?')) return;
                    setRegenLoading(true);
                    try {
                      const r = await api.regenerateInvite(false);
                      if (r.ok) setInviteCode(r.inviteCode);
                    } catch { /* */ }
                    setRegenLoading(false);
                  }}
                  disabled={regenLoading}
                  style={{ fontSize: 11, background: 'none', border: '1px solid #aaa', borderRadius: 3, padding: '3px 10px', cursor: 'pointer', color: '#555' }}>
                  {regenLoading ? '...' : 'Yangi havola yaratish'}
                </button>
                <button
                  onClick={async () => {
                    if (!window.confirm('Yangi kod yaratiladi VA barcha ulangan xodimlar chiqariladi. Davom etamizmi?')) return;
                    setRegenLoading(true);
                    try {
                      const r = await api.regenerateInvite(true);
                      if (r.ok) { setInviteCode(r.inviteCode); setLinkedUsers([]); }
                    } catch { /* */ }
                    setRegenLoading(false);
                  }}
                  disabled={regenLoading}
                  style={{ fontSize: 11, background: 'none', border: '1px solid #ef9a9a', borderRadius: 3, padding: '3px 10px', cursor: 'pointer', color: '#dc2626' }}>
                  Barcha xodimlarni chiqarish + yangi havola
                </button>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Shablon */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20, marginBottom: 16 }}>
        <h4 style={{ margin: '0 0 4px', color: themeColor }}>Xabar shabloni</h4>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 10 }}>Markdown qo'llashingiz mumkin (*qalin*, _kursiv_). {`{number}`} = tartib raqam. Har safar /zayavka bosganda maydonlar ketma-ket so'raladi.</div>
        <textarea
          value={form.template}
          onChange={e => setForm(f => ({ ...f, template: e.target.value }))}
          rows={8}
          style={{ ...sInput, fontFamily: 'monospace', fontSize: 12, resize: 'vertical' }}
        />
        <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
          <strong>Shablon dagi maydonlar:</strong>{' '}
          {templateFields.length === 0
            ? <span style={{ color: '#dc2626' }}>Hech qanday maydon topilmadi. {`{sana}`} kabi yozing.</span>
            : templateFields.map(f => <code key={f} style={{ marginRight: 6, background: '#f0f4ff', padding: '1px 5px', borderRadius: 3, color: '#0b5cad' }}>{`{${f}}`}</code>)
          }
        </div>
      </div>

      {/* Maydon sozlamalari */}
      {templateFields.length > 0 && (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20, marginBottom: 16 }}>
          <h4 style={{ margin: '0 0 14px', color: themeColor }}>Maydon sozlamalari</h4>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f5f5f5' }}>
                  <th style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '2px solid #e2e8f0', whiteSpace: 'nowrap' }}>Maydon</th>
                  <th style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '2px solid #e2e8f0' }}>Yorliq / Подпись (botda ko'rinadi)</th>
                  <th style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '2px solid #e2e8f0' }}>Tez tugmalar (vergul bilan)</th>
                  <th style={{ padding: '8px 10px', textAlign: 'center', borderBottom: '2px solid #e2e8f0', whiteSpace: 'nowrap' }}>🤖 Auto</th>
                  <th style={{ padding: '8px 10px', textAlign: 'center', borderBottom: '2px solid #e2e8f0', whiteSpace: 'nowrap' }}>Ixtiyoriy</th>
                </tr>
              </thead>
              <tbody>
                {templateFields.map((field, i) => {
                  const isAuto     = (form.autoFields || []).includes(field);
                  const isOptional = (form.optionalFields || []).includes(field);
                  return (
                    <tr key={field} style={{ borderBottom: '1px solid #f1f5f9', background: isAuto ? '#fffde7' : (i % 2 === 0 ? '#fff' : '#fafafa') }}>
                      <td style={{ padding: '7px 10px' }}>
                        <code style={{ background: '#f0f4ff', padding: '2px 6px', borderRadius: 3, color: '#0b5cad', fontSize: 12 }}>{`{${field}}`}</code>
                        {isAuto && <span style={{ marginLeft: 4, fontSize: 10, color: '#f57f17', fontWeight: 'bold' }}>AUTO</span>}
                      </td>
                      <td style={{ padding: '7px 10px' }}>
                        {isAuto ? (
                          <span style={{ fontSize: 12, color: '#888', fontStyle: 'italic' }}>Bugungi sana (avtomatik)</span>
                        ) : (
                          <input
                            value={form.fieldLabels[field] || ''}
                            onChange={e => setForm(f => ({ ...f, fieldLabels: { ...f.fieldLabels, [field]: e.target.value } }))}
                            placeholder={field}
                            style={{ padding: '4px 8px', border: '1px solid #ccc', borderRadius: 3, fontSize: 12, width: 200 }}
                          />
                        )}
                      </td>
                      <td style={{ padding: '7px 10px' }}>
                        {isAuto ? <span style={{ color: '#ccc', fontSize: 12 }}>—</span> : (
                          <input
                            value={(form.fieldOptions[field] || []).join(', ')}
                            onChange={e => {
                              const opts = e.target.value.split(',').map(s => s.trim()).filter(Boolean);
                              setForm(f => ({ ...f, fieldOptions: { ...f.fieldOptions, [field]: opts } }));
                            }}
                            placeholder="masalan: 20, 25, 50"
                            style={{ padding: '4px 8px', border: '1px solid #ccc', borderRadius: 3, fontSize: 12, width: 200 }}
                          />
                        )}
                      </td>
                      <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isAuto}
                          title="Avtomatik to'ldirish (so'ralmaydi)"
                          onChange={e => setForm(f => {
                            const cur = f.autoFields || [];
                            return { ...f, autoFields: e.target.checked ? [...cur, field] : cur.filter(x => x !== field) };
                          })}
                        />
                      </td>
                      <td style={{ padding: '7px 10px', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={isOptional && !isAuto}
                          disabled={isAuto}
                          title="O'tkazib yuborish mumkin"
                          onChange={e => setForm(f => {
                            const cur = f.optionalFields || [];
                            return { ...f, optionalFields: e.target.checked ? [...cur, field] : cur.filter(x => x !== field) };
                          })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 11, color: '#888', marginTop: 8, lineHeight: 1.6 }}>
            <strong>🤖 Auto</strong> — maydon so'ralmaydi, avtomatik to'ldiriladi (<code>sana</code> = bugungi sana).<br/>
            <strong>Ixtiyoriy</strong> — bot "O'tkazib yuborish" tugmasi ko'rsatadi.<br/>
            Tez tugmalar bo'lsa ham foydalanuvchi o'zi ham yoza oladi.
          </div>
        </div>
      )}

      {/* Saqlash */}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 20 }}>
        <button onClick={save} disabled={saving} style={{ ...sBtn, opacity: saving ? 0.7 : 1 }}>
          {saving ? 'Saqlanmoqda...' : '💾 Saqlash va Botni Ishga Tushirish'}
        </button>
        <button onClick={loadLog} style={{ ...sBtn, background: '#455a64' }}>
          📋 Oxirgi zayavkalar
        </button>
      </div>
      {msg && (
        <div style={{ background: msg.startsWith('✅') ? '#e8f5e9' : '#ffebee', border: `1px solid ${msg.startsWith('✅') ? '#a5d6a7' : '#ef9a9a'}`, borderRadius: 6, padding: '10px 14px', marginBottom: 16, fontWeight: 'bold', color: msg.startsWith('✅') ? '#166534' : '#dc2626' }}>
          {msg}
        </div>
      )}

      {/* Zayavkalar tarixi */}
      {showLog && (
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 20 }}>
          <h4 style={{ margin: '0 0 12px', color: themeColor }}>Oxirgi 20 ta zayavka</h4>
          {log.length === 0 && <div style={{ color: '#999', fontSize: 13 }}>Hali zayavka yuborilmagan.</div>}
          {log.map((z, i) => (
            <div key={i} style={{ borderBottom: '1px solid #f1f5f9', paddingBottom: 10, marginBottom: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                <span style={{ fontWeight: 'bold', color: '#0b5cad' }}>#{z.id} — {z.date}</span>
                <span style={{ fontSize: 11, color: '#999' }}>{z.sentAt ? new Date(z.sentAt).toLocaleString('uz-UZ') : ''}</span>
              </div>
              <pre style={{ margin: 0, fontSize: 12, fontFamily: 'monospace', whiteSpace: 'pre-wrap', background: '#f5f5f5', padding: 8, borderRadius: 4, color: '#333' }}>{z.text}</pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
