// AutoHisob — ish faolligi agenti (ishxona kompyuterlari uchun).
//
// OSHKORA va IXTIYORIY: birinchi ishga tushishda xodim ulanish kodini kiritadi va rozilik beradi;
// ekranning pastki o'ng burchagida (tray) belgi doim ko'rinib turadi; xodim menyudan nima yozilishini
// ko'radi va kuzatuvni o'zi to'xtata oladi (admin buni ko'radi).
//
// Yoziladi (faqat ish vaqtida): har daqiqada faol soniyalar (sichqoncha/klaviatura), eng ko'p
// ishlatilgan dastur nomi, brauzerda — sayt DOMENI (masalan youtube.com; to'liq manzil emas),
// oyna sarlavhasi — faqat admin sozlamada yoqsa.
// YOZILMAYDI: bosilgan tugmalar matni, parollar, ekran rasmlari, yozishmalar.
//
// Yig'ish: build.cmd (Windows'dagi .NET Framework 4 kompilyatori, qo'shimcha o'rnatish kerak emas).
// C# 5 sintaksisi (csc v4.0.30319) — $"", ?. va boshqa yangi sintaksis ishlatilmaydi.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Automation;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: System.Reflection.AssemblyTitle("AutoHisob ish faolligi")]
[assembly: System.Reflection.AssemblyProduct("AutoHisob")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

namespace AutoHisobMonitor
{
    static class Native
    {
        [StructLayout(LayoutKind.Sequential)]
        public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

        [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
        [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
        [DllImport("kernel32.dll")] public static extern uint GetTickCount();

        public static int IdleSeconds()
        {
            LASTINPUTINFO l = new LASTINPUTINFO();
            l.cbSize = (uint)Marshal.SizeOf(l);
            if (!GetLastInputInfo(ref l)) return 0;
            uint diff = unchecked(GetTickCount() - l.dwTime);
            return (int)(diff / 1000);
        }
    }

    // ─── Sozlama va saqlash (%APPDATA%\AutoHisobMonitor) ────────────────────
    class Settings
    {
        public const string Version = "1.0.0";
        public const string DefaultServer = "https://avtohisob.uz";

        public string Server = DefaultServer;
        public string Token = "";
        public string Employee = "";
        public string WorkStart = "08:00";
        public string WorkEnd = "18:00";
        public string LunchStart = "13:00";
        public string LunchEnd = "14:00";
        public string WorkDays = "1,2,3,4,5,6";
        public int IdleSec = 300;
        public bool TrackTitles = false;

        public static string Dir
        {
            get
            {
                string d = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "AutoHisobMonitor");
                Directory.CreateDirectory(d);
                return d;
            }
        }
        static string FilePath { get { return Path.Combine(Dir, "agent.ini"); } }
        public static string QueuePath { get { return Path.Combine(Dir, "queue.txt"); } }

        public static Settings Load()
        {
            Settings s = new Settings();
            if (!File.Exists(FilePath)) return s;
            foreach (string line in File.ReadAllLines(FilePath, Encoding.UTF8))
            {
                int i = line.IndexOf('=');
                if (i <= 0) continue;
                string k = line.Substring(0, i).Trim();
                string v = line.Substring(i + 1).Trim();
                switch (k)
                {
                    case "server": s.Server = v; break;
                    case "token": s.Token = v; break;
                    case "employee": s.Employee = v; break;
                    case "workStart": s.WorkStart = v; break;
                    case "workEnd": s.WorkEnd = v; break;
                    case "lunchStart": s.LunchStart = v; break;
                    case "lunchEnd": s.LunchEnd = v; break;
                    case "workDays": s.WorkDays = v; break;
                    case "idleSec": int.TryParse(v, out s.IdleSec); break;
                    case "trackTitles": s.TrackTitles = v == "true"; break;
                }
            }
            return s;
        }

        public void Save()
        {
            string[] lines = {
                "server=" + Server, "token=" + Token, "employee=" + Employee,
                "workStart=" + WorkStart, "workEnd=" + WorkEnd, "lunchStart=" + LunchStart, "lunchEnd=" + LunchEnd,
                "workDays=" + WorkDays, "idleSec=" + IdleSec, "trackTitles=" + (TrackTitles ? "true" : "false"),
            };
            File.WriteAllLines(FilePath, lines, Encoding.UTF8);
        }

        public static void Delete()
        {
            try { File.Delete(FilePath); } catch { }
            try { File.Delete(QueuePath); } catch { }
        }

        /// Serverdan kelgan config (Dictionary) ni qo'llaydi
        public void Apply(object cfgObj)
        {
            Dictionary<string, object> c = cfgObj as Dictionary<string, object>;
            if (c == null) return;
            object v;
            if (c.TryGetValue("workStart", out v) && v != null) WorkStart = v.ToString();
            if (c.TryGetValue("workEnd", out v) && v != null) WorkEnd = v.ToString();
            if (c.TryGetValue("lunchStart", out v)) LunchStart = v == null ? "" : v.ToString();
            if (c.TryGetValue("lunchEnd", out v)) LunchEnd = v == null ? "" : v.ToString();
            if (c.TryGetValue("workDays", out v) && v != null) WorkDays = v.ToString();
            if (c.TryGetValue("idleSec", out v) && v != null) { int n; if (int.TryParse(v.ToString(), out n)) IdleSec = n; }
            if (c.TryGetValue("trackTitles", out v) && v != null) TrackTitles = v.ToString().ToLower() == "true";
        }

        static int Hm(string s)
        {
            if (string.IsNullOrEmpty(s) || s.Length != 5) return -1;
            int h, m;
            if (!int.TryParse(s.Substring(0, 2), out h) || !int.TryParse(s.Substring(3, 2), out m)) return -1;
            return h * 60 + m;
        }

        /// Ish vaqtimi — O'zbekiston vaqti (UTC+5) bo'yicha, server bilan bir xil qoida
        public bool IsWorkTime(DateTime utcNow)
        {
            DateTime l = utcNow.AddHours(5);
            int day = (int)l.DayOfWeek;
            bool dayOk = false;
            foreach (string p in WorkDays.Split(',')) { int d; if (int.TryParse(p.Trim(), out d) && d == day) dayOk = true; }
            if (!dayOk) return false;
            int m = l.Hour * 60 + l.Minute;
            int s = Hm(WorkStart), e = Hm(WorkEnd);
            if (s < 0 || e < 0 || m < s || m >= e) return false;
            int ls = Hm(LunchStart), le = Hm(LunchEnd);
            if (ls >= 0 && le >= 0 && m >= ls && m < le) return false;
            return true;
        }
    }

    // ─── HTTP (JSON) ─────────────────────────────────────────────────────────
    static class Api
    {
        static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        public static string Esc(string s)
        {
            if (s == null) return "null";
            StringBuilder b = new StringBuilder("\"");
            foreach (char c in s)
            {
                switch (c)
                {
                    case '"': b.Append("\\\""); break;
                    case '\\': b.Append("\\\\"); break;
                    case '\n': b.Append("\\n"); break;
                    case '\r': b.Append("\\r"); break;
                    case '\t': b.Append("\\t"); break;
                    default:
                        if (c < 0x20) b.Append("\\u" + ((int)c).ToString("x4"));
                        else b.Append(c);
                        break;
                }
            }
            return b.Append('"').ToString();
        }

        /// Javob: (status kodi, data obyekti yoki null, xato matni)
        public static int Call(string method, string url, string token, string body, out Dictionary<string, object> data, out string error)
        {
            data = null; error = null;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
                req.Method = method;
                req.Timeout = 20000;
                req.UserAgent = "AutoHisobMonitor/" + Settings.Version;
                if (!string.IsNullOrEmpty(token)) req.Headers["Authorization"] = "Device " + token;
                if (body != null)
                {
                    byte[] bytes = Encoding.UTF8.GetBytes(body);
                    req.ContentType = "application/json; charset=utf-8";
                    req.ContentLength = bytes.Length;
                    using (Stream s = req.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
                }
                using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
                {
                    Parse(res, out data, out error);
                    return (int)res.StatusCode;
                }
            }
            catch (WebException we)
            {
                HttpWebResponse res = we.Response as HttpWebResponse;
                if (res == null) { error = "Serverga ulanib bo'lmadi: " + we.Message; return 0; }
                using (res) { Parse(res, out data, out error); return (int)res.StatusCode; }
            }
            catch (Exception ex) { error = ex.Message; return 0; }
        }

        static void Parse(HttpWebResponse res, out Dictionary<string, object> data, out string error)
        {
            data = null; error = null;
            try
            {
                using (StreamReader r = new StreamReader(res.GetResponseStream(), Encoding.UTF8))
                {
                    Dictionary<string, object> obj = Json.Deserialize<Dictionary<string, object>>(r.ReadToEnd());
                    object v;
                    if (obj.TryGetValue("data", out v)) data = v as Dictionary<string, object>;
                    if (obj.TryGetValue("error", out v) && v != null) error = v.ToString();
                    else if (obj.TryGetValue("message", out v) && v != null && (int)res.StatusCode >= 400) error = v.ToString();
                }
            }
            catch { }
        }
    }

    // ─── Ulanish oynasi (kod + rozilik) ──────────────────────────────────────
    class RegisterForm : Form
    {
        readonly Settings settings;
        readonly TextBox codeBox = new TextBox();
        readonly TextBox serverBox = new TextBox();
        readonly CheckBox consent = new CheckBox();
        readonly Button connect = new Button();
        readonly Label status = new Label();
        public bool Connected;

        const string ConsentFallback =
            "Men ushbu ish kompyuterida ish vaqtida faolligim (kompyuterdan foydalanish vaqti, ishlatilgan " +
            "dasturlar va sayt nomlari) yozib borilishidan xabardorman va roziman. Klaviatura matni, parollar, " +
            "ekran rasmlari va yozishmalar yozilmaydi.";

        public RegisterForm(Settings s)
        {
            settings = s;
            Text = "AutoHisob — ish faolligi";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false; MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(460, 400);
            Font = new Font("Segoe UI", 9.5f);
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }

            Label title = new Label();
            title.Text = "Ish kompyuterini ulash";
            title.Font = new Font("Segoe UI", 13f, FontStyle.Bold);
            title.SetBounds(20, 16, 420, 30);

            Label info = new Label();
            info.Text = "Bu dastur ish vaqtida kompyuterdan foydalanish vaqtini va qaysi dastur/saytlarda " +
                        "ishlanganini AutoHisob tizimiga yuboradi. Belgisi ekranning pastki o'ng burchagida " +
                        "doim ko'rinib turadi.";
            info.SetBounds(20, 50, 420, 56);

            TextBox consentText = new TextBox();
            consentText.Multiline = true; consentText.ReadOnly = true; consentText.ScrollBars = ScrollBars.Vertical;
            consentText.Text = ConsentFallback;
            consentText.SetBounds(20, 110, 420, 80);

            consent.Text = "Men xabardorman va roziman";
            consent.SetBounds(20, 196, 420, 24);

            Label codeLabel = new Label();
            codeLabel.Text = "Ulanish kodi (admin beradi):";
            codeLabel.SetBounds(20, 230, 420, 20);
            codeBox.SetBounds(20, 252, 200, 30);
            codeBox.Font = new Font("Consolas", 14f, FontStyle.Bold);
            codeBox.CharacterCasing = CharacterCasing.Upper;
            codeBox.MaxLength = 6;

            Label serverLabel = new Label();
            serverLabel.Text = "Server:";
            serverLabel.ForeColor = Color.Gray;
            serverLabel.SetBounds(20, 296, 60, 20);
            serverBox.Text = s.Server;
            serverBox.ForeColor = Color.Gray;
            serverBox.SetBounds(80, 293, 360, 24);

            status.SetBounds(20, 324, 420, 36);
            status.ForeColor = Color.Firebrick;

            connect.Text = "Ulash";
            connect.SetBounds(340, 356, 100, 32);
            connect.Click += delegate { DoConnect(); };
            AcceptButton = connect;

            Controls.AddRange(new Control[] { title, info, consentText, consent, codeLabel, codeBox, serverLabel, serverBox, status, connect });

            // Rozilik matnini serverdan olish (o'zgargan bo'lsa ham xodim aynan server matniga rozi bo'ladi)
            ThreadPool.QueueUserWorkItem(delegate
            {
                Dictionary<string, object> d; string err;
                if (Api.Call("GET", s.Server.TrimEnd('/') + "/api/workmon/agent/consent", null, null, out d, out err) == 200 && d != null && d.ContainsKey("text"))
                {
                    string t = d["text"].ToString();
                    try { BeginInvoke((MethodInvoker)delegate { consentText.Text = t; }); } catch { }
                }
            });
        }

        void DoConnect()
        {
            string code = codeBox.Text.Trim().ToUpper();
            if (code.Length != 6) { status.Text = "Kod 6 belgidan iborat bo'lishi kerak."; return; }
            if (!consent.Checked) { status.Text = "Davom etish uchun rozilikni belgilang."; return; }
            string server = serverBox.Text.Trim().TrimEnd('/');
            if (!server.StartsWith("http")) { status.Text = "Server manzili noto'g'ri."; return; }

            connect.Enabled = false; status.ForeColor = Color.Gray; status.Text = "Ulanmoqda...";
            string body = "{\"code\":" + Api.Esc(code) + ",\"consent\":true,\"hostname\":" + Api.Esc(Environment.MachineName) +
                          ",\"windowsUser\":" + Api.Esc(Environment.UserName) + ",\"version\":" + Api.Esc(Settings.Version) + "}";
            ThreadPool.QueueUserWorkItem(delegate
            {
                Dictionary<string, object> d; string err;
                int st = Api.Call("POST", server + "/api/workmon/agent/register", null, body, out d, out err);
                BeginInvoke((MethodInvoker)delegate
                {
                    connect.Enabled = true;
                    if (st == 200 && d != null && d.ContainsKey("token"))
                    {
                        settings.Server = server;
                        settings.Token = d["token"].ToString();
                        settings.Employee = d.ContainsKey("employeeName") && d["employeeName"] != null ? d["employeeName"].ToString() : "";
                        if (d.ContainsKey("config")) settings.Apply(d["config"]);
                        settings.Save();
                        Connected = true;
                        MessageBox.Show(this, "Ulandi: " + settings.Employee + "\n\nBelgi ekranning pastki o'ng burchagida ko'rinadi. " +
                                        "Kompyuter yoqilganda dastur o'zi ishga tushadi.", "AutoHisob", MessageBoxButtons.OK, MessageBoxIcon.Information);
                        Close();
                    }
                    else
                    {
                        status.ForeColor = Color.Firebrick;
                        status.Text = err ?? ("Xato (" + st + ")");
                    }
                });
            });
        }
    }

    // ─── Daqiqalik yig'uvchi ─────────────────────────────────────────────────
    class MinuteBucket
    {
        public DateTime Minute;   // UTC daqiqa boshi
        public int ActiveSec;
        public readonly Dictionary<string, int> Usage = new Dictionary<string, int>(); // "app|domain" → soniya
        public readonly Dictionary<string, string> Titles = new Dictionary<string, string>();
        public string LastKey;
    }

    class TrayApp : ApplicationContext
    {
        const int SampleMs = 5000;
        static readonly HashSet<string> Browsers = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            { "chrome", "msedge", "brave", "opera", "browser", "vivaldi", "yandex" };

        readonly Settings settings;
        readonly NotifyIcon tray = new NotifyIcon();
        readonly System.Windows.Forms.Timer sampleTimer = new System.Windows.Forms.Timer();
        readonly System.Windows.Forms.Timer sendTimer = new System.Windows.Forms.Timer();
        readonly ToolStripMenuItem todayItem = new ToolStripMenuItem();
        readonly List<string> queue = new List<string>();
        readonly object qLock = new object();
        MinuteBucket bucket;
        int todayActiveSec;
        string todayKey = "";
        int sending;
        IntPtr lastHwnd = IntPtr.Zero;
        string lastTitle = "";
        string lastDomain = null;

        public TrayApp(Settings s)
        {
            settings = s;
            LoadQueue();

            try { tray.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { tray.Icon = SystemIcons.Information; }
            tray.Visible = true;
            UpdateTrayText();

            ContextMenuStrip menu = new ContextMenuStrip();
            ToolStripMenuItem who = new ToolStripMenuItem("Xodim: " + (string.IsNullOrEmpty(s.Employee) ? "—" : s.Employee));
            who.Enabled = false;
            todayItem.Enabled = false;
            menu.Items.Add(who);
            menu.Items.Add(todayItem);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Nima yoziladi?", null, delegate { ShowWhat(); });
            menu.Items.Add("Kuzatuvni to'xtatish va o'chirish...", null, delegate { StopTracking(); });
            menu.Opening += delegate { todayItem.Text = "Bugun faol: " + FormatDur(todayActiveSec); };
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { ShowWhat(); };

            sampleTimer.Interval = SampleMs;
            sampleTimer.Tick += delegate { Sample(); };
            sampleTimer.Start();

            sendTimer.Interval = 60000;
            sendTimer.Tick += delegate { Flush(); };
            sendTimer.Start();

            tray.ShowBalloonTip(5000, "AutoHisob", "Ish vaqtidagi faollik yozilmoqda. Batafsil — belgini bosing.", ToolTipIcon.Info);
            Flush(); // oflayn navbat bo'lsa darhol yuboriladi va config yangilanadi
        }

        static string FormatDur(int sec)
        {
            int m = sec / 60;
            return (m / 60) + " soat " + (m % 60) + " daq";
        }

        void UpdateTrayText()
        {
            bool work = settings.IsWorkTime(DateTime.UtcNow);
            string t = work ? "AutoHisob: ish faolligi yozilmoqda" : "AutoHisob: ish vaqtidan tashqari — yozilmayapti";
            tray.Text = t.Length > 63 ? t.Substring(0, 63) : t;
        }

        void ShowWhat()
        {
            MessageBox.Show(
                "Xodim: " + settings.Employee + "\n\n" +
                "YOZILADI (faqat ish vaqtida: " + settings.WorkStart + "–" + settings.WorkEnd +
                (string.IsNullOrEmpty(settings.LunchStart) ? "" : ", tushlik " + settings.LunchStart + "–" + settings.LunchEnd + " bundan mustasno") + "):\n" +
                "• kompyuterdan faol foydalanilgan vaqt (sichqoncha/klaviatura harakati bor-yo'qligi)\n" +
                "• qaysi dasturda ishlangani (masalan Excel, Telegram)\n" +
                "• brauzerda — sayt nomi (masalan youtube.com), to'liq manzil emas\n" +
                (settings.TrackTitles ? "• oyna sarlavhasi (admin yoqgan)\n" : "") +
                "\nYOZILMAYDI:\n" +
                "• bosilgan tugmalar matni va parollar\n• ekran rasmlari\n• yozishmalar mazmuni\n" +
                "• ish vaqtidan tashqari va tushlikdagi faollik\n\n" +
                "Bugun faol: " + FormatDur(todayActiveSec),
                "AutoHisob — nima yoziladi?", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }

        void StopTracking()
        {
            if (MessageBox.Show("Kuzatuv to'xtatilsinmi? Dastur o'chiriladi va admin buni ko'radi.",
                    "AutoHisob", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            Flush();
            Dictionary<string, object> d; string err;
            Api.Call("POST", settings.Server.TrimEnd('/') + "/api/workmon/agent/stop", settings.Token, "{}", out d, out err);
            Installer.RemoveAutostart();
            Settings.Delete();
            ExitApp();
        }

        void ExitApp()
        {
            sampleTimer.Stop(); sendTimer.Stop();
            tray.Visible = false;
            ExitThread();
        }

        static string DomainOf(string address)
        {
            if (string.IsNullOrEmpty(address)) return null;
            string a = address.Trim().ToLower();
            int i = a.IndexOf("://");
            if (i >= 0) a = a.Substring(i + 3);
            int cut = a.IndexOfAny(new char[] { '/', '?', '#', ' ' });
            if (cut >= 0) a = a.Substring(0, cut);
            int colon = a.IndexOf(':');
            if (colon >= 0) a = a.Substring(0, colon);
            if (a.StartsWith("www.")) a = a.Substring(4);
            return a.Contains(".") && !a.Contains(" ") ? a : null;
        }

        /// Brauzer manzil satridan domen (oyna yoki sarlavha o'zgarganda o'qiladi — keshlanadi)
        string BrowserDomain(IntPtr hwnd, string title)
        {
            if (hwnd == lastHwnd && title == lastTitle) return lastDomain;
            lastHwnd = hwnd; lastTitle = title; lastDomain = null;
            try
            {
                AutomationElement root = AutomationElement.FromHandle(hwnd);
                AutomationElement edit = root.FindFirst(TreeScope.Descendants,
                    new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Edit));
                if (edit != null)
                {
                    object p;
                    if (edit.TryGetCurrentPattern(ValuePattern.Pattern, out p))
                        lastDomain = DomainOf(((ValuePattern)p).Current.Value);
                }
            }
            catch { }
            return lastDomain;
        }

        void Sample()
        {
            DateTime now = DateTime.UtcNow;
            UpdateTrayText();

            string dayKey = now.AddHours(5).ToString("yyyy-MM-dd");
            if (dayKey != todayKey) { todayKey = dayKey; todayActiveSec = 0; }

            DateTime minute = new DateTime(now.Year, now.Month, now.Day, now.Hour, now.Minute, 0, DateTimeKind.Utc);
            if (bucket != null && bucket.Minute != minute) CloseBucket();
            if (!settings.IsWorkTime(now)) return; // shaxsiy vaqt — hech narsa yig'ilmaydi
            if (bucket == null) { bucket = new MinuteBucket(); bucket.Minute = minute; }

            string app = "unknown", title = "", domain = null;
            try
            {
                IntPtr h = Native.GetForegroundWindow();
                uint pid;
                Native.GetWindowThreadProcessId(h, out pid);
                if (pid != 0) { using (Process p = Process.GetProcessById((int)pid)) app = p.ProcessName.ToLower(); }
                StringBuilder sb = new StringBuilder(256);
                Native.GetWindowText(h, sb, 256);
                title = sb.ToString();
                if (Browsers.Contains(app)) domain = BrowserDomain(h, title);
            }
            catch { }

            bool locked = app == "lockapp" || app == "logonui";
            bool active = !locked && Native.IdleSeconds() < settings.IdleSec;
            string key = app + "|" + (domain ?? "");
            bucket.LastKey = key;
            if (settings.TrackTitles && title.Length > 0) bucket.Titles[key] = title.Length > 150 ? title.Substring(0, 150) : title;
            if (active)
            {
                int add = SampleMs / 1000;
                bucket.ActiveSec = Math.Min(60, bucket.ActiveSec + add);
                todayActiveSec += add;
                int cur;
                bucket.Usage.TryGetValue(key, out cur);
                bucket.Usage[key] = cur + add;
            }
        }

        void CloseBucket()
        {
            MinuteBucket b = bucket;
            bucket = null;
            if (b == null) return;
            string best = b.LastKey; int bestSec = -1;
            foreach (KeyValuePair<string, int> kv in b.Usage) if (kv.Value > bestSec) { best = kv.Key; bestSec = kv.Value; }
            if (best == null) return;
            string[] parts = best.Split('|');
            string title;
            b.Titles.TryGetValue(best, out title);
            string json = "{\"t\":" + Api.Esc(b.Minute.ToString("yyyy-MM-ddTHH:mm:00Z")) +
                          ",\"a\":" + b.ActiveSec +
                          ",\"app\":" + Api.Esc(parts[0]) +
                          ",\"domain\":" + (parts.Length > 1 && parts[1].Length > 0 ? Api.Esc(parts[1]) : "null") +
                          (settings.TrackTitles && title != null ? ",\"title\":" + Api.Esc(title) : "") + "}";
            lock (qLock)
            {
                queue.Add(json);
                if (queue.Count > 720) queue.RemoveRange(0, queue.Count - 720);
            }
        }

        void Flush()
        {
            if (Interlocked.CompareExchange(ref sending, 1, 0) != 0) return;
            List<string> batch;
            lock (qLock) { batch = new List<string>(queue); }
            string server = settings.Server.TrimEnd('/');
            string token = settings.Token;
            ThreadPool.QueueUserWorkItem(delegate
            {
                try
                {
                    Dictionary<string, object> d; string err;
                    int st;
                    if (batch.Count > 0)
                    {
                        string body = "{\"version\":" + Api.Esc(Settings.Version) + ",\"minutes\":[" + string.Join(",", batch.ToArray()) + "]}";
                        st = Api.Call("POST", server + "/api/workmon/agent/minutes", token, body, out d, out err);
                        if (st == 200) lock (qLock) { queue.RemoveRange(0, Math.Min(batch.Count, queue.Count)); }
                    }
                    else st = Api.Call("GET", server + "/api/workmon/agent/config", token, null, out d, out err);

                    if (st == 200 && d != null && d.ContainsKey("config"))
                    {
                        Dictionary<string, object> cfg = d;
                        try { BeginInvokeUi(delegate { settings.Apply(cfg["config"]); settings.Save(); }); } catch { }
                    }
                    else if (st == 401)
                    {
                        // Admin ulanishni bekor qilgan yoki xodim o'zi to'xtatgan
                        BeginInvokeUi(delegate
                        {
                            tray.ShowBalloonTip(8000, "AutoHisob", "Ulanish bekor qilingan. Kuzatuv to'xtatildi.", ToolTipIcon.Warning);
                            Installer.RemoveAutostart();
                            Settings.Delete();
                            System.Windows.Forms.Timer t = new System.Windows.Forms.Timer();
                            t.Interval = 8000; t.Tick += delegate { t.Stop(); ExitApp(); }; t.Start();
                        });
                    }
                    SaveQueue();
                }
                finally { Interlocked.Exchange(ref sending, 0); }
            });
        }

        // UI oqimiga qaytish (ApplicationContext'da Control yo'q — yashirin oyna orqali)
        static Control uiInvoker;
        public static void InitUi() { uiInvoker = new Control(); uiInvoker.CreateControl(); IntPtr h = uiInvoker.Handle; }
        static void BeginInvokeUi(MethodInvoker m) { if (uiInvoker != null) uiInvoker.BeginInvoke(m); }

        void LoadQueue()
        {
            try { if (File.Exists(Settings.QueuePath)) queue.AddRange(File.ReadAllLines(Settings.QueuePath, Encoding.UTF8)); } catch { }
        }
        void SaveQueue()
        {
            try
            {
                string[] lines;
                lock (qLock) { lines = queue.ToArray(); }
                File.WriteAllLines(Settings.QueuePath, lines, Encoding.UTF8);
            }
            catch { }
        }

        protected override void ExitThreadCore()
        {
            CloseBucket();
            SaveQueue();
            tray.Visible = false;
            base.ExitThreadCore();
        }
    }

    // ─── O'rnatish: %LOCALAPPDATA% ga nusxa + avtomatik ishga tushish (joriy foydalanuvchi) ──
    static class Installer
    {
        const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
        const string RunName = "AutoHisobMonitor";

        public static string InstalledPath
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AutoHisobMonitor", "AutoHisobMonitor.exe"); }
        }

        /// O'rnatilgan joydan ishlamayotgan bo'lsa — nusxalaydi va true qaytaradi (o'rnatilgan nusxani ishga tushirish kerak)
        public static bool EnsureInstalled()
        {
            string target = InstalledPath;
            string self = Application.ExecutablePath;
            bool copied = false;
            if (!string.Equals(Path.GetFullPath(self), Path.GetFullPath(target), StringComparison.OrdinalIgnoreCase))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                File.Copy(self, target, true);
                copied = true;
            }
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(RunKey)) { k.SetValue(RunName, "\"" + target + "\""); }
            return copied;
        }

        public static void RemoveAutostart()
        {
            try { using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey, true)) { if (k != null) k.DeleteValue(RunName, false); } } catch { }
        }
    }

    static class Program
    {
        [STAThread]
        static void Main(string[] args)
        {
            bool created;
            using (Mutex mutex = new Mutex(true, "AutoHisobMonitor_SingleInstance", out created))
            {
                if (!created) { MessageBox.Show("AutoHisob ish faolligi dasturi allaqachon ishlayapti (pastki o'ng burchakdagi belgi).", "AutoHisob"); return; }

                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                Settings s = Settings.Load();
                foreach (string a in args) if (a.StartsWith("--server=")) s.Server = a.Substring(9).TrimEnd('/');

                if (string.IsNullOrEmpty(s.Token))
                {
                    RegisterForm f = new RegisterForm(s);
                    Application.Run(f);
                    if (!f.Connected) return;
                }

                // O'rnatish va avtomatik ishga tushish
                try
                {
                    if (Installer.EnsureInstalled())
                    {
                        mutex.ReleaseMutex();
                        Process.Start(Installer.InstalledPath);
                        return;
                    }
                }
                catch (Exception ex)
                {
                    MessageBox.Show("O'rnatishda xato: " + ex.Message + "\nDastur shu joydan ishlashda davom etadi.", "AutoHisob");
                }

                TrayApp.InitUi();
                Application.Run(new TrayApp(s));
            }
        }
    }
}
