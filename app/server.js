import { Database } from "bun:sqlite";
import { join } from "node:path";
import { sendMail, mailConfigured } from "./mail.js";

const DIR = import.meta.dir;
const ROOT = join(DIR, "..");
const PUB = join(DIR, "public");
const PORT = Number(process.env.PORT || process.env.TN_PORT || 3000);
const HOST = process.env.HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const ADMIN_MOBILE = process.env.ADMIN_MOBILE || "9000000000";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "";
const ADMIN_MOBILE_2 = process.env.ADMIN_MOBILE_2 || "9000000001";
const ADMIN_EMAIL_2 = process.env.ADMIN_EMAIL_2 || "";

const PACKAGES = { Starter: 10000, Silver: 24000, Gold: 49000, Platinum: 99000 };
const SESSION_COOKIE = "tn_session";

const DB_PATH = process.env.TN_DB_PATH || join(DIR, "data.db");
const db = new Database(DB_PATH);
db.exec("PRAGMA journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS otps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mobile TEXT NOT NULL,
  code TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS signups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  mobile TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER,
  is_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  pkg TEXT NOT NULL,
  amount REAL NOT NULL,
  fee REAL NOT NULL,
  trading REAL NOT NULL,
  bonus REAL NOT NULL,
  bonus_paid INTEGER NOT NULL DEFAULT 0,
  target REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  sub_id INTEGER NOT NULL,
  trade_date TEXT NOT NULL,
  pnl REAL NOT NULL,
  customer REAL NOT NULL,
  company REAL NOT NULL,
  referral REAL NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_profiles (
  user_id INTEGER PRIMARY KEY,
  full_name TEXT,
  address TEXT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  PRIMARY KEY (user_id, role)
);
CREATE TABLE IF NOT EXISTS demo_wallets (
  user_id INTEGER PRIMARY KEY,
  balance REAL NOT NULL DEFAULT 0,
  locked_balance REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wallet_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  amount REAL NOT NULL,
  balance_after REAL NOT NULL,
  ref_type TEXT,
  ref_id INTEGER,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS demo_deposits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reference_id TEXT UNIQUE NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL,
  reviewed_by INTEGER,
  reviewed_at INTEGER
);
CREATE TABLE IF NOT EXISTS demo_withdrawals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  reference_id TEXT UNIQUE NOT NULL,
  note TEXT,
  created_at INTEGER NOT NULL,
  reviewed_by INTEGER,
  reviewed_at INTEGER
);
CREATE TABLE IF NOT EXISTS packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  price REAL NOT NULL,
  description TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS referral_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE NOT NULL,
  code TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referrer_id INTEGER NOT NULL,
  referee_id INTEGER UNIQUE NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS demo_commissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referral_id INTEGER NOT NULL,
  trade_id INTEGER,
  amount REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'credited',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'info',
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS support_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general',
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS support_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  sender_role TEXT NOT NULL,
  sender_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS kyc_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  address TEXT NOT NULL,
  document_type TEXT NOT NULL,
  document_name TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  note TEXT,
  created_at INTEGER NOT NULL,
  reviewed_by INTEGER,
  reviewed_at INTEGER
);
CREATE TABLE IF NOT EXISTS admin_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  details TEXT,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS application_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
`);

// email column was added later: add it to an old database
for (const table of ["users", "admins"]) {
  const cols = db.query(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes("email")) db.exec(`ALTER TABLE ${table} ADD COLUMN email TEXT`);
}
// login moved from mobile to email: otps keeps the email that asked for the code
{
  const cols = db.query("PRAGMA table_info(otps)").all().map((c) => c.name);
  if (!cols.includes("email")) db.exec("ALTER TABLE otps ADD COLUMN email TEXT");
}
// referral tracking on signup
{
  const cols = db.query("PRAGMA table_info(signups)").all().map((c) => c.name);
  if (!cols.includes("referrer_code")) db.exec("ALTER TABLE signups ADD COLUMN referrer_code TEXT");
}

if (!db.query("SELECT id FROM admins LIMIT 1").get()) {
  db.query("INSERT INTO admins (mobile, name, email, created_at) VALUES (?, ?, ?, ?)").run(
    ADMIN_MOBILE,
    "Admin",
    ADMIN_EMAIL || null,
    Date.now()
  );
  console.log(`[seed] admin mobile: ${ADMIN_MOBILE}`);
}
if (ADMIN_EMAIL) {
  db.query("UPDATE admins SET email = ? WHERE mobile = ?").run(ADMIN_EMAIL, ADMIN_MOBILE);
}
// only two admin accounts exist: the panel is never given out by signup
if (ADMIN_EMAIL_2 && !db.query("SELECT id FROM admins WHERE lower(email) = ?").get(ADMIN_EMAIL_2.toLowerCase())) {
  db.query("INSERT INTO admins (mobile, name, email, created_at) VALUES (?, ?, ?, ?)").run(
    ADMIN_MOBILE_2,
    "Admin 2",
    ADMIN_EMAIL_2.toLowerCase(),
    Date.now()
  );
  console.log(`[seed] second admin: ${ADMIN_EMAIL_2}`);
}

// seed packages catalog
if (!db.query("SELECT id FROM packages LIMIT 1").get()) {
  const seedPkgs = [
    ["Starter", "Starter", 10000, "Basic package. 30% subscription, 70% trading, 5% one time bonus, 3x target."],
    ["Silver", "Basic", 24000, "Basic package. 30% subscription, 70% trading, 5% one time bonus, 3x target."],
    ["Gold", "Premium", 49000, "Premium package. 30% subscription, 70% trading, 5% one time bonus, 3x target."],
    ["Platinum", "Elite", 99000, "Elite package. 30% subscription, 70% trading, 5% one time bonus, 3x target."],
  ];
  for (const [code, name, price, desc] of seedPkgs) {
    db.query("INSERT INTO packages (code, name, price, description, active, created_at) VALUES (?,?,?,?,?,?)").run(code, name, price, desc, 1, Date.now());
  }
}

// seed application settings
const defaultSettings = {
  deposit_min: "100", withdrawal_min: "100", commission_rate: "0.10",
  support_email: ADMIN_EMAIL || "", demo_mode: "true",
  otp_rate_limit_seconds: "45", otp_expiry_minutes: "5",
};
for (const [k, v] of Object.entries(defaultSettings)) {
  if (!db.query("SELECT key FROM application_settings WHERE key = ?").get(k))
    db.query("INSERT INTO application_settings (key, value, updated_at) VALUES (?,?,?)").run(k, v, Date.now());
}

// ensure wallets exist for existing users
for (const u of db.query("SELECT id FROM users").all()) {
  if (!db.query("SELECT user_id FROM demo_wallets WHERE user_id = ?").get(u.id))
    db.query("INSERT INTO demo_wallets (user_id, balance, locked_balance, updated_at) VALUES (?,?,?,?)").run(u.id, 0, 0, Date.now());
}
for (const a of db.query("SELECT id FROM admins").all()) {
  if (!db.query("SELECT user_id FROM demo_wallets WHERE user_id = ?").get(-a.id)) {
    /* admin wallet stored under negative id space to avoid clash with users */
  }
}

/* ---------------- helpers ---------------- */
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });

const html = (body, status = 200, headers = {}) =>
  new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", ...headers } });

const redirect = (to, headers = {}) => html("", 302, { location: to, ...headers });

const money = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

function readCookie(req, name) {
  const raw = req.headers.get("cookie") || "";
  const m = raw.match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : null;
}

function getSession(req) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const s = db.query("SELECT * FROM sessions WHERE token = ?").get(token);
  if (!s) return null;
  if (s.is_admin) {
    const admin = db.query("SELECT * FROM admins WHERE id = ?").get(s.user_id);
    return admin ? { role: "admin", admin, token } : null;
  }
  const user = db.query("SELECT * FROM users WHERE id = ?").get(s.user_id);
  return user ? { role: "user", user, token } : null;
}

/* ---------------- money rules ---------------- */
const SPLIT = { customer: 0.7, company: 0.2, referral: 0.1 };

function subView(sub) {
  const t = db
    .query(
      `SELECT COALESCE(SUM(customer),0) AS customer,
              COALESCE(SUM(company),0)  AS company,
              COALESCE(SUM(referral),0) AS referral,
              COALESCE(SUM(pnl),0)      AS pnl,
              SUM(CASE WHEN pnl < 0 THEN 1 ELSE 0 END) AS lossDays,
              COUNT(*) AS tradeCount
       FROM trades WHERE sub_id = ?`
    )
    .get(sub.id);

  const earned = money(t.customer);
  const stopped = sub.status === "completed" || earned >= sub.target;
  const progress = sub.target > 0 ? Math.min(100, (earned / sub.target) * 100) : 0;

  return {
    id: sub.id,
    package: sub.pkg,
    amount: sub.amount,
    fee: sub.fee,
    trading: sub.trading,
    bonus: sub.bonus,
    bonusPaid: !!sub.bonus_paid,
    bonusDate: sub.created_at + 30 * 86400000,
    target: sub.target,
    status: stopped ? "completed" : "active",
    stopped,
    earned,
    company: money(t.company),
    referral: money(t.referral),
    netPnl: money(t.pnl),
    lossDays: t.lossDays || 0,
    tradeCount: t.tradeCount || 0,
    remaining: money(Math.max(0, sub.target - earned)),
    progress: money(progress),
    createdAt: sub.created_at,
    unlockAt: sub.created_at + 182 * 86400000,
  };
}

function userView(user) {
  const subs = db.query("SELECT * FROM subscriptions WHERE user_id = ? ORDER BY id DESC").all(user.id).map(subView);
  const active = subs.find((s) => !s.stopped) || null;
  const totals = subs.reduce(
    (a, s) => {
      a.invested += s.amount;
      a.earned += s.earned;
      a.company += s.company;
      a.referral += s.referral;
      a.lossDays += s.lossDays;
      a.trades += s.tradeCount;
      if (s.bonusPaid) a.bonus += s.bonus;
      return a;
    },
    { invested: 0, earned: 0, company: 0, referral: 0, lossDays: 0, trades: 0, bonus: 0 }
  );
  return {
    user: {
      id: user.id,
      name: user.name,
      mobile: user.mobile,
      email: user.email || "",
      createdAt: user.created_at,
    },
    active,
    subscriptions: subs,
    totals: {
      invested: money(totals.invested),
      earned: money(totals.earned),
      company: money(totals.company),
      referral: money(totals.referral),
      bonus: money(totals.bonus),
      lossDays: totals.lossDays,
      trades: totals.trades,
    },
    trades: db
      .query("SELECT * FROM trades WHERE user_id = ? ORDER BY trade_date DESC, id DESC LIMIT 60")
      .all(user.id),
  };
}

/* ---------------- helpers: wallet, referral, notifications, logs ---------------- */
const DEMO = true;

function logAdmin(adminId, action, targetType, targetId, details) {
  try {
    db.query("INSERT INTO admin_logs (admin_id, action, target_type, target_id, details, created_at) VALUES (?,?,?,?,?,?)").run(
      adminId, action, targetType || null, targetId || null, details ? JSON.stringify(details) : null, Date.now()
    );
  } catch (e) { console.error("logAdmin", e); }
}

function notify(userId, title, body, type = "info") {
  try {
    db.query("INSERT INTO notifications (user_id, title, body, type, read, created_at) VALUES (?,?,?,?,0,?)").run(
      userId, title, body, type, Date.now()
    );
  } catch (e) { console.error("notify", e); }
}

function ensureWallet(userId) {
  let w = db.query("SELECT * FROM demo_wallets WHERE user_id = ?").get(userId);
  if (!w) {
    db.query("INSERT INTO demo_wallets (user_id, balance, locked_balance, updated_at) VALUES (?,?,?,?)").run(userId, 0, 0, Date.now());
    w = db.query("SELECT * FROM demo_wallets WHERE user_id = ?").get(userId);
  }
  return w;
}

function walletView(userId) {
  const w = ensureWallet(userId);
  const ledger = db.query("SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 50").all(userId);
  const deposits = db.query("SELECT * FROM demo_deposits WHERE user_id = ? ORDER BY id DESC LIMIT 50").all(userId);
  const withdrawals = db.query("SELECT * FROM demo_withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 50").all(userId);
  return {
    balance: money(w.balance),
    locked: money(w.locked_balance),
    available: money(w.balance - w.locked_balance),
    ledger,
    deposits,
    withdrawals,
  };
}

function genRefCode() {
  return "TN" + crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
}

function ensureReferralCode(userId) {
  let r = db.query("SELECT * FROM referral_codes WHERE user_id = ?").get(userId);
  if (!r) {
    let code = genRefCode();
    while (db.query("SELECT id FROM referral_codes WHERE code = ?").get(code)) code = genRefCode();
    db.query("INSERT INTO referral_codes (user_id, code, created_at) VALUES (?,?,?)").run(userId, code, Date.now());
    r = db.query("SELECT * FROM referral_codes WHERE user_id = ?").get(userId);
  }
  return r;
}

function referralView(userId) {
  const code = ensureReferralCode(userId);
  const refLink = `${process.env.PUBLIC_URL || ""}/signup?ref=${code.code}`;
  const given = db.query("SELECT r.*, u.name AS referee_name, u.email AS referee_email FROM referrals r LEFT JOIN users u ON u.id = r.referee_id WHERE r.referrer_id = ? ORDER BY r.id DESC").all(userId);
  const commissions = db.query("SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS cnt FROM demo_commissions WHERE referral_id IN (SELECT id FROM referrals WHERE referrer_id = ?)").get(userId);
  const referredBy = db.query("SELECT r.*, u.name AS referrer_name FROM referrals r LEFT JOIN users u ON u.id = r.referrer_id WHERE r.referee_id = ?").get(userId);
  return {
    code: code.code,
    link: refLink,
    referrals: given,
    count: given.length,
    commissionTotal: money(commissions.total || 0),
    commissionCount: commissions.cnt || 0,
    referredBy: referredBy || null,
  };
}

function creditWallet(userId, amount, type, refType, refId, note) {
  const w = ensureWallet(userId);
  const newBal = money(w.balance + amount);
  db.query("UPDATE demo_wallets SET balance = ?, updated_at = ? WHERE user_id = ?").run(newBal, Date.now(), userId);
  db.query("INSERT INTO wallet_ledger (user_id, type, amount, balance_after, ref_type, ref_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)").run(
    userId, type, money(amount), newBal, refType || null, refId || null, note || null, Date.now()
  );
  return newBal;
}

function rateLimitMap() { return rateLimitMap._m || (rateLimitMap._m = new Map()); }
function rateLimit(key, windowMs, max) {
  const now = Date.now();
  const m = rateLimitMap();
  const entry = m.get(key) || { count: 0, reset: now + windowMs };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + windowMs; }
  entry.count++;
  m.set(key, entry);
  return entry.count <= max;
}

/* ---------------- OTP delivery: email only ---------------- */
function maskEmail(email) {
  if (!email) return "";
  const [name, domain] = String(email).split("@");
  if (!domain) return email;
  const head = name.slice(0, 1);
  return `${head}${name.length > 1 ? "***" : ""}@${domain}`;
}

async function sendOtp(email, code) {
  if (!mailConfigured())
    return {
      channel: "none",
      sent: false,
      reason: "Email is not connected yet. Set GMAIL_USER and GMAIL_APP_PASSWORD in .env",
      masked: "",
    };

  const result = await sendMail({
    to: email,
    subject: "TREASURY NOVA login code",
    text:
      `Your TREASURY NOVA login code is ${code}.\n\n` +
      `It works for 5 minutes. Do not share this code with anyone.\n` +
      `If you did not ask for this code, ignore this mail.\n`,
  });
  if (result.sent) return { channel: "email", sent: true, reason: null, masked: maskEmail(email) };
  return { channel: "none", sent: false, reason: result.reason || "Email could not be sent", masked: "" };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function findAccount(email) {
  const admin = db.query("SELECT * FROM admins WHERE lower(email) = ?").get(email);
  const user = admin ? null : db.query("SELECT * FROM users WHERE lower(email) = ?").get(email);
  return { admin, user };
}

/* ---------------- API ---------------- */
async function api(req, url) {
  const path = url.pathname;
  const method = req.method;
  const body = method === "POST" ? await req.json().catch(() => ({})) : {};
  const session = getSession(req);

  const needAdmin = () => (session && session.role === "admin" ? null : json({ error: "Admin login required" }, 401));
  const needUser = () => (session && session.role === "user" ? null : json({ error: "Login required" }, 401));

  /* --- signup: client makes the account with their own Gmail --- */
  if (path === "/api/signup" && method === "POST") {
    const emailKey = String(body.email || "").trim().toLowerCase();
    if (!rateLimit("signup:" + emailKey, 60000, 5)) return json({ error: "Too many requests. Try again later." }, 429);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const mobile = String(body.mobile || "").replace(/\D/g, "");
    const refCode = String(body.ref || "").trim().toUpperCase();
    if (name.length < 2) return json({ error: "Enter your name" }, 400);
    if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email address" }, 400);
    if (mobile.length !== 10) return json({ error: "Enter a 10 digit mobile number" }, 400);

    const { admin, user } = findAccount(email);
    if (admin || user) return json({ error: "This email already has an account. Login instead." }, 400);
    if (db.query("SELECT id FROM users WHERE mobile = ?").get(mobile))
      return json({ error: "This mobile number is already used. Enter another number." }, 400);
    if (db.query("SELECT id FROM admins WHERE mobile = ?").get(mobile))
      return json({ error: "This mobile number is already used. Enter another number." }, 400);

    const recent = db.query("SELECT created_at FROM otps WHERE email = ? ORDER BY id DESC LIMIT 1").get(email);
    if (recent && Date.now() - recent.created_at < 45000)
      return json({ error: "Please wait 45 seconds before you ask for a new OTP" }, 429);

    db.query(
      `INSERT INTO signups (email, name, mobile, referrer_code, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET name = excluded.name, mobile = excluded.mobile, referrer_code = excluded.referrer_code, created_at = excluded.created_at`
    ).run(email, name, mobile, refCode || null, Date.now());

    const code = String(Math.floor(100000 + Math.random() * 900000));
    db.query("INSERT INTO otps (mobile, email, code, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").run(
      mobile,
      email,
      code,
      Date.now() + 5 * 60 * 1000,
      Date.now()
    );

    const otp = await sendOtp(email, code);
    console.log(`[signup] ${email} -> ${code}${otp.sent ? " (email accepted)" : ` (not sent: ${otp.reason})`}`);
    return json({
      ok: true,
      channel: otp.channel,
      sent: otp.sent,
      emailSent: otp.channel === "email",
      sentTo: otp.masked,
      devCode: otp.sent ? null : code,
      note: otp.sent ? `Code sent to ${otp.masked}` : "Email did not go out, so the code is shown on screen",
      sendError: otp.reason,
    });
  }

  /* --- OTP --- */
  if (path === "/api/otp" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    if (!rateLimit("otp:" + email, 60000, 5)) return json({ error: "Too many requests. Try again later." }, 429);
    if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email address" }, 400);

    const { admin, user } = findAccount(email);
    if (!admin && !user)
      return json({ error: "No account found with this email. Create an account first." }, 404);
    if (user && !user.active) return json({ error: "This account is blocked. Contact the admin." }, 403);

    const recent = db.query("SELECT created_at FROM otps WHERE email = ? ORDER BY id DESC LIMIT 1").get(email);
    if (recent && Date.now() - recent.created_at < 45000)
      return json({ error: "Please wait 45 seconds before you ask for a new OTP" }, 429);

    const code = String(Math.floor(100000 + Math.random() * 900000));
    db.query("INSERT INTO otps (mobile, email, code, expires_at, created_at) VALUES (?, ?, ?, ?, ?)").run(
      (admin || user).mobile,
      email,
      code,
      Date.now() + 5 * 60 * 1000,
      Date.now()
    );

    const otp = await sendOtp(email, code);
    console.log(`[otp] ${email} -> ${code}${otp.sent ? " (email accepted)" : ` (not sent: ${otp.reason})`}`);
    return json({
      ok: true,
      channel: otp.channel,
      sent: otp.sent,
      emailSent: otp.channel === "email",
      sentTo: otp.masked,
      devCode: otp.sent ? null : code,
      note: otp.sent ? `Code sent to ${otp.masked}` : "Email did not go out, so the code is shown on screen",
      sendError: otp.reason,
    });
  }

    if (path === "/api/verify" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const code = String(body.code || "").trim();
    if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email address" }, 400);
    const row = db
      .query("SELECT * FROM otps WHERE email = ? AND used = 0 ORDER BY id DESC LIMIT 1")
      .get(email);

    if (!row) return json({ error: "Ask for a new OTP" }, 400);
    if (row.expires_at < Date.now()) return json({ error: "OTP expired. Ask for a new one." }, 400);
    if (row.code !== code) return json({ error: "Wrong OTP" }, 400);

    db.query("UPDATE otps SET used = 1 WHERE id = ?").run(row.id);

    let { admin, user } = findAccount(email);

    if (!admin && !user) {
      const signup = db.query("SELECT * FROM signups WHERE email = ?").get(email);
      if (!signup) return json({ error: "No account found with this email. Create an account first." }, 403);
      const info = db
        .query("INSERT INTO users (mobile, name, email, created_at) VALUES (?, ?, ?, ?)")
        .run(signup.mobile, signup.name, email, Date.now());
      db.query("DELETE FROM signups WHERE id = ?").run(signup.id);
      user = db.query("SELECT * FROM users WHERE id = ?").get(info.lastInsertRowid);
      // ensure wallet
      ensureWallet(user.id);
      // referral tracking
      if (signup.referrer_code) {
        const rc = db.query("SELECT * FROM referral_codes WHERE code = ?").get(signup.referrer_code);
        if (rc && rc.user_id !== user.id) {
          try {
            db.query("INSERT INTO referrals (referrer_id, referee_id, created_at) VALUES (?,?,?)").run(rc.user_id, user.id, Date.now());
            notify(rc.user_id, "New referral", `A new user joined using your referral code.`, "referral");
          } catch (e) { /* duplicate referee ignored */ }
        }
      }
      console.log(`[signup] client account created: ${email}`);
    }
    if (user && !user.active) return json({ error: "This account is blocked. Contact the admin." }, 403);

    const token = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
    db.query("INSERT INTO sessions (token, user_id, is_admin, created_at) VALUES (?, ?, ?, ?)").run(
      token,
      admin ? admin.id : user.id,
      admin ? 1 : 0,
      Date.now()
    );
    return json(
      { ok: true, role: admin ? "admin" : "user", redirect: admin ? "/admin" : "/dashboard" },
      200,
      { "set-cookie": `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 86400}` }
    );
  }

  if (path === "/api/logout" && method === "POST") {
    if (session) db.query("DELETE FROM sessions WHERE token = ?").run(session.token);
    return json({ ok: true }, 200, { "set-cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0` });
  }

  if (path === "/api/me" && method === "GET") {
    if (!session) return json({ error: "Login required" }, 401);
    if (session.role === "admin") return json({ role: "admin", admin: session.admin });
    return json({ role: "user", ...userView(session.user) });
  }

  /* --- user data --- */
  if (path === "/api/user/me" && method === "GET") {
    const deny = needUser();
    if (deny) return deny;
    return json({ role: "user", ...userView(session.user) });
  }

  /* --- admin --- */
  if (path === "/api/admin/overview" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const users = db.query("SELECT * FROM users ORDER BY id DESC").all();
    const views = users.map(userView);
    const sum = views.reduce(
      (a, v) => {
        a.invested += v.totals.invested;
        a.company += v.totals.company;
        a.referral += v.totals.referral;
        a.earned += v.totals.earned;
        return a;
      },
      { invested: 0, company: 0, referral: 0, earned: 0 }
    );
    return json({
      role: "admin",
      admin: session.admin,
      packages: PACKAGES,
      stats: {
        users: users.length,
        active: views.filter((v) => v.active).length,
        completed: views.filter((v) => v.subscriptions.some((s) => s.stopped)).length,
        invested: money(sum.invested),
        earned: money(sum.earned),
        company: money(sum.company),
        referral: money(sum.referral),
      },
      users: views.map((v) => ({
        id: v.user.id,
        name: v.user.name,
        mobile: v.user.mobile,
        email: v.user.email,
        createdAt: v.user.createdAt,
        package: v.active ? v.active.package : (v.subscriptions[0] ? v.subscriptions[0].package : "—"),
        trading: v.active ? v.active.trading : 0,
        earned: v.totals.earned,
        target: v.active ? v.active.target : 0,
        progress: v.active ? v.active.progress : 0,
        status: v.active ? "active" : v.subscriptions.length ? "completed" : "no package",
        subscriptions: v.subscriptions,
        totals: v.totals,
      })),
    });
  }

  if (path === "/api/admin/users" && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const mobile = String(body.mobile || "").replace(/\D/g, "");
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    if (mobile.length !== 10) return json({ error: "Enter a 10 digit mobile number" }, 400);
    if (!name) return json({ error: "Enter the client name" }, 400);
    if (!email) return json({ error: "Enter the client email. The login code goes to this mail." }, 400);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
    if (db.query("SELECT id FROM users WHERE mobile = ?").get(mobile))
      return json({ error: "This mobile number already has a user" }, 400);
    if (db.query("SELECT id FROM admins WHERE mobile = ?").get(mobile))
      return json({ error: "This mobile number belongs to an admin" }, 400);
    const info = db
      .query("INSERT INTO users (mobile, name, email, created_at) VALUES (?, ?, ?, ?)")
      .run(mobile, name, email, Date.now());
    ensureWallet(info.lastInsertRowid);
    return json({ ok: true, id: info.lastInsertRowid });
  }

  if (path.startsWith("/api/admin/users/") && path.endsWith("/email") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const userId = Number(path.split("/")[4]);
    const user = db.query("SELECT * FROM users WHERE id = ?").get(userId);
    if (!user) return json({ error: "User not found" }, 404);
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "Enter a valid email address" }, 400);
    db.query("UPDATE users SET email = ? WHERE id = ?").run(email, userId);
    return json({ ok: true, email });
  }

  if (path.startsWith("/api/admin/users/") && path.endsWith("/subscription") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const userId = Number(path.split("/")[4]);
    const user = db.query("SELECT * FROM users WHERE id = ?").get(userId);
    if (!user) return json({ error: "User not found" }, 404);

    const pkg = String(body.package || "Custom");
    const amount = Number(body.amount || PACKAGES[pkg] || 0);
    if (!(amount > 0)) return json({ error: "Enter a valid amount" }, 400);

    const fee = money(amount * 0.3);
    const trading = money(amount * 0.7);
    const bonus = money(trading * 0.05);
    const target = money(trading * 3);

    const info = db
      .query(
        `INSERT INTO subscriptions (user_id, pkg, amount, fee, trading, bonus, target, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(userId, pkg, money(amount), fee, trading, bonus, target, Date.now());
    return json({ ok: true, id: info.lastInsertRowid, fee, trading, bonus, target });
  }

  if (path.startsWith("/api/admin/subs/") && path.endsWith("/trade") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const subId = Number(path.split("/")[4]);
    const sub = db.query("SELECT * FROM subscriptions WHERE id = ?").get(subId);
    if (!sub) return json({ error: "Subscription not found" }, 404);

    const view = subView(sub);
    if (view.stopped) return json({ error: "Trading is stopped. This account already reached 3x." }, 400);

    const pnl = Number(body.pnl);
    if (!Number.isFinite(pnl) || pnl === 0) return json({ error: "Enter a profit or a loss amount" }, 400);
    const date = String(body.date || new Date().toISOString().slice(0, 10));

    const profit = pnl > 0;
    const customer = profit ? money(pnl * SPLIT.customer) : 0;
    const company = profit ? money(pnl * SPLIT.company) : money(pnl);
    const referral = profit ? money(pnl * SPLIT.referral) : 0;

    db.query(
      `INSERT INTO trades (user_id, sub_id, trade_date, pnl, customer, company, referral, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(sub.user_id, subId, date, money(pnl), customer, company, referral, Date.now());
    const tradeId = db.query("SELECT last_insert_rowid() AS id").get().id;

    // referral commission: credit referrer wallet when profit posted
    if (profit && referral > 0) {
      const refRow = db.query("SELECT * FROM referrals WHERE referee_id = ?").get(sub.user_id);
      if (refRow) {
        db.query("INSERT INTO demo_commissions (referral_id, trade_id, amount, status, created_at) VALUES (?,?,?,?,?)").run(refRow.id, tradeId, referral, "credited", Date.now());
        creditWallet(refRow.referrer_id, referral, "referral_commission", "trade", tradeId, "Referral commission from user " + sub.user_id);
        notify(refRow.referrer_id, "Referral commission", `You earned ₹${money(referral)} referral commission.`, "referral");
      }
    }

    const after = subView(sub);
    if (after.earned >= sub.target) {
      db.query("UPDATE subscriptions SET status = 'completed' WHERE id = ?").run(subId);
    }
    return json({ ok: true, after: subView(db.query("SELECT * FROM subscriptions WHERE id = ?").get(subId)) });
  }

  if (path.startsWith("/api/admin/subs/") && path.endsWith("/bonus") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const subId = Number(path.split("/")[4]);
    const sub = db.query("SELECT * FROM subscriptions WHERE id = ?").get(subId);
    if (!sub) return json({ error: "Subscription not found" }, 404);
    if (sub.bonus_paid) return json({ error: "Bonus is already released" }, 400);
    db.query("UPDATE subscriptions SET bonus_paid = 1 WHERE id = ?").run(subId);
    return json({ ok: true, bonus: sub.bonus });
  }

  /* --- wallet: user --- */
  if (path === "/api/wallet" && method === "GET") {
    const deny = needUser();
    if (deny) return deny;
    const deny2 = null;
    return json({ ok: true, demo: DEMO, ...walletView(session.user.id) });
  }

  if (path === "/api/wallet/deposit" && method === "POST") {
    const deny = needUser();
    if (deny) return deny;
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount < Number(db.query("SELECT value FROM application_settings WHERE key='deposit_min'").get()?.value || 100))
      return json({ error: "Enter a valid amount (minimum " + (db.query("SELECT value FROM application_settings WHERE key='deposit_min'").get()?.value || 100) + ")" }, 400);
    const clientRef = String(body.reference || "").trim();
    if (clientRef && db.query("SELECT id FROM demo_deposits WHERE reference_id = ?").get(clientRef))
      return json({ error: "This request was already submitted" }, 409);
    const ref = clientRef || ("DEP-" + crypto.randomUUID().slice(0, 8).toUpperCase());
    const info = db.query("INSERT INTO demo_deposits (user_id, amount, status, reference_id, note, created_at) VALUES (?,?,?,?,?,?)").run(
      session.user.id, money(amount), "pending", ref, String(body.note || "").trim() || null, Date.now()
    );
    notify(session.user.id, "Demo deposit requested", `Demo deposit request of ₹${money(amount)} submitted. Reference ${ref}.`, "deposit");
    notify(null, "New demo deposit request", `User ${session.user.id} requested demo deposit ₹${money(amount)}.`, "deposit");
    logAdmin(0, "deposit_request", "deposit", info.lastInsertRowid, { userId: session.user.id, amount });
    return json({ ok: true, id: info.lastInsertRowid, reference: ref, status: "pending" });
  }

  if (path === "/api/wallet/withdraw" && method === "POST") {
    const deny = needUser();
    if (deny) return deny;
    const amount = Number(body.amount);
    const minW = Number(db.query("SELECT value FROM application_settings WHERE key='withdrawal_min'").get()?.value || 100);
    if (!Number.isFinite(amount) || amount < minW) return json({ error: "Enter a valid amount (minimum " + minW + ")" }, 400);
    const w = ensureWallet(session.user.id);
    const available = money(w.balance - w.locked_balance);
    if (amount > available) return json({ error: "Not enough available demo balance" }, 400);
    const clientRef = String(body.reference || "").trim();
    if (clientRef && db.query("SELECT id FROM demo_withdrawals WHERE reference_id = ?").get(clientRef))
      return json({ error: "This request was already submitted" }, 409);
    const ref = clientRef || ("WD-" + crypto.randomUUID().slice(0, 8).toUpperCase());
    // reserve balance
    db.query("UPDATE demo_wallets SET locked_balance = locked_balance + ?, updated_at = ? WHERE user_id = ?").run(money(amount), Date.now(), session.user.id);
    const info = db.query("INSERT INTO demo_withdrawals (user_id, amount, status, reference_id, note, created_at) VALUES (?,?,?,?,?,?)").run(
      session.user.id, money(amount), "pending", ref, String(body.note || "").trim() || null, Date.now()
    );
    notify(session.user.id, "Demo withdrawal requested", `Demo withdrawal request of ₹${money(amount)} submitted. Reference ${ref}.`, "withdrawal");
    notify(null, "New demo withdrawal request", `User ${session.user.id} requested demo withdrawal ₹${money(amount)}.`, "withdrawal");
    return json({ ok: true, id: info.lastInsertRowid, reference: ref, status: "pending" });
  }

  /* --- wallet: admin approve/reject --- */
  if (path.startsWith("/api/admin/deposits/") && path.endsWith("/approve") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const id = Number(path.split("/")[4]);
    const dep = db.query("SELECT * FROM demo_deposits WHERE id = ?").get(id);
    if (!dep) return json({ error: "Deposit not found" }, 404);
    if (dep.status !== "pending") return json({ error: "Already processed" }, 400);
    db.transaction(() => {
      db.query("UPDATE demo_deposits SET status='approved', reviewed_by=?, reviewed_at=? WHERE id=?").run(session.admin.id, Date.now(), id);
      creditWallet(dep.user_id, dep.amount, "deposit_approved", "deposit", id, "Demo deposit approved " + dep.reference_id);
    })();
    notify(dep.user_id, "Demo deposit approved", `Your demo deposit of ₹${money(dep.amount)} was approved.`, "deposit");
    logAdmin(session.admin.id, "deposit_approve", "deposit", id, { amount: dep.amount, userId: dep.user_id });
    return json({ ok: true });
  }
  if (path.startsWith("/api/admin/deposits/") && path.endsWith("/reject") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const id = Number(path.split("/")[4]);
    const dep = db.query("SELECT * FROM demo_deposits WHERE id = ?").get(id);
    if (!dep) return json({ error: "Deposit not found" }, 404);
    if (dep.status !== "pending") return json({ error: "Already processed" }, 400);
    db.query("UPDATE demo_deposits SET status='rejected', reviewed_by=?, reviewed_at=?, note=? WHERE id=?").run(session.admin.id, Date.now(), String(body.note || "").trim() || null, id);
    notify(dep.user_id, "Demo deposit rejected", `Your demo deposit of ₹${money(dep.amount)} was rejected.`, "deposit");
    logAdmin(session.admin.id, "deposit_reject", "deposit", id, { amount: dep.amount, userId: dep.user_id });
    return json({ ok: true });
  }
  if (path.startsWith("/api/admin/withdrawals/") && path.endsWith("/approve") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const id = Number(path.split("/")[4]);
    const wd = db.query("SELECT * FROM demo_withdrawals WHERE id = ?").get(id);
    if (!wd) return json({ error: "Withdrawal not found" }, 404);
    if (wd.status !== "pending") return json({ error: "Already processed" }, 400);
    db.transaction(() => {
      db.query("UPDATE demo_withdrawals SET status='approved', reviewed_by=?, reviewed_at=? WHERE id=?").run(session.admin.id, Date.now(), id);
      // deduct from balance and release lock
      const w = ensureWallet(wd.user_id);
      const newBal = money(w.balance - wd.amount);
      const newLock = money(w.locked_balance - wd.amount);
      db.query("UPDATE demo_wallets SET balance=?, locked_balance=?, updated_at=? WHERE user_id=?").run(newBal, newLock, Date.now(), wd.user_id);
      db.query("INSERT INTO wallet_ledger (user_id, type, amount, balance_after, ref_type, ref_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)").run(
        wd.user_id, "withdrawal_approved", -money(wd.amount), newBal, "withdrawal", id, "Demo withdrawal approved " + wd.reference_id, Date.now()
      );
    })();
    notify(wd.user_id, "Demo withdrawal approved", `Your demo withdrawal of ₹${money(wd.amount)} was approved.`, "withdrawal");
    logAdmin(session.admin.id, "withdrawal_approve", "withdrawal", id, { amount: wd.amount, userId: wd.user_id });
    return json({ ok: true });
  }
  if (path.startsWith("/api/admin/withdrawals/") && path.endsWith("/reject") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const id = Number(path.split("/")[4]);
    const wd = db.query("SELECT * FROM demo_withdrawals WHERE id = ?").get(id);
    if (!wd) return json({ error: "Withdrawal not found" }, 404);
    if (wd.status !== "pending") return json({ error: "Already processed" }, 400);
    db.transaction(() => {
      db.query("UPDATE demo_withdrawals SET status='rejected', reviewed_by=?, reviewed_at=?, note=? WHERE id=?").run(session.admin.id, Date.now(), String(body.note || "").trim() || null, id);
      // release lock
      db.query("UPDATE demo_wallets SET locked_balance = locked_balance - ?, updated_at = ? WHERE user_id = ?").run(money(wd.amount), Date.now(), wd.user_id);
      db.query("INSERT INTO wallet_ledger (user_id, type, amount, balance_after, ref_type, ref_id, note, created_at) VALUES (?,?,?,?,?,?,?,?)").run(
        wd.user_id, "withdrawal_rejected", 0, ensureWallet(wd.user_id).balance, "withdrawal", id, "Demo withdrawal rejected " + wd.reference_id, Date.now()
      );
    })();
    notify(wd.user_id, "Demo withdrawal rejected", `Your demo withdrawal of ₹${money(wd.amount)} was rejected.`, "withdrawal");
    logAdmin(session.admin.id, "withdrawal_reject", "withdrawal", id, { amount: wd.amount, userId: wd.user_id });
    return json({ ok: true });
  }

  /* --- admin lists --- */
  if (path === "/api/admin/wallet/requests" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const deposits = db.query("SELECT d.*, u.name AS user_name, u.email AS user_email FROM demo_deposits d LEFT JOIN users u ON u.id = d.user_id ORDER BY d.id DESC").all();
    const withdrawals = db.query("SELECT w.*, u.name AS user_name, u.email AS user_email FROM demo_withdrawals w LEFT JOIN users u ON u.id = w.user_id ORDER BY w.id DESC").all();
    return json({ ok: true, deposits, withdrawals });
  }

  /* --- referral --- */
  if (path === "/api/referral" && method === "GET") {
    const deny = needUser();
    if (deny) return deny;
    return json({ ok: true, demo: DEMO, ...referralView(session.user.id) });
  }
  if (path === "/api/admin/referrals" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const rows = db.query("SELECT r.*, u1.name AS referrer_name, u2.name AS referee_name FROM referrals r LEFT JOIN users u1 ON u1.id = r.referrer_id LEFT JOIN users u2 ON u2.id = r.referee_id ORDER BY r.id DESC").all();
    const comms = db.query("SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS cnt FROM demo_commissions").get();
    return json({ ok: true, referrals: rows, commissionTotal: money(comms.total || 0), commissionCount: comms.cnt || 0 });
  }

  /* --- notifications --- */
  if (path === "/api/notifications" && method === "GET") {
    if (!session) return json({ error: "Login required" }, 401);
    const rows = db.query("SELECT * FROM notifications WHERE user_id IS NULL OR user_id = ? ORDER BY id DESC LIMIT 50").all(session.role === "admin" ? null : session.user.id);
    // admin sees all (user_id null or any); above covers broadcast + own; for admin also show all user notifs? keep broadcast+own
    return json({ ok: true, notifications: rows });
  }
  if (path === "/api/notifications/read" && method === "POST") {
    if (!session) return json({ error: "Login required" }, 401);
    const id = Number(body.id);
    if (id) db.query("UPDATE notifications SET read=1 WHERE id=? AND (user_id IS NULL OR user_id=?)").run(id, session.role === "admin" ? null : session.user.id);
    else db.query("UPDATE notifications SET read=1 WHERE user_id IS NULL OR user_id=?").run(session.role === "admin" ? null : session.user.id);
    return json({ ok: true });
  }

  /* --- support tickets --- */
  if (path === "/api/support/tickets" && method === "GET") {
    if (!session) return json({ error: "Login required" }, 401);
    if (session.role === "admin") {
      const rows = db.query("SELECT t.*, u.name AS user_name FROM support_tickets t LEFT JOIN users u ON u.id=t.user_id ORDER BY t.id DESC").all();
      return json({ ok: true, tickets: rows });
    }
    const rows = db.query("SELECT * FROM support_tickets WHERE user_id = ? ORDER BY id DESC").all(session.user.id);
    return json({ ok: true, tickets: rows });
  }
  if (path === "/api/support/tickets" && method === "POST") {
    if (!session) return json({ error: "Login required" }, 401);
    const subject = String(body.subject || "").trim();
    const category = String(body.category || "general").trim();
    const message = String(body.message || "").trim();
    if (subject.length < 3) return json({ error: "Enter a subject" }, 400);
    if (message.length < 3) return json({ error: "Enter a message" }, 400);
    const userId = session.role === "admin" ? Number(body.userId || 0) : session.user.id;
    if (!userId) return json({ error: "User required" }, 400);
    const now = Date.now();
    const info = db.query("INSERT INTO support_tickets (user_id, subject, category, status, created_at, updated_at) VALUES (?,?,?,?,?,?)").run(userId, subject, category, "open", now, now);
    db.query("INSERT INTO support_messages (ticket_id, sender_role, sender_id, body, created_at) VALUES (?,?,?,?,?)").run(info.lastInsertRowid, session.role, session.role === "admin" ? session.admin.id : session.user.id, message, now);
    notify(userId, "Support ticket created", `Ticket #${info.lastInsertRowid}: ${subject}`, "support");
    return json({ ok: true, id: info.lastInsertRowid });
  }
  if (path.startsWith("/api/support/tickets/") && path.endsWith("/messages") && method === "GET") {
    if (!session) return json({ error: "Login required" }, 401);
    const id = Number(path.split("/")[4]);
    const t = db.query("SELECT * FROM support_tickets WHERE id = ?").get(id);
    if (!t) return json({ error: "Ticket not found" }, 404);
    if (session.role !== "admin" && t.user_id !== session.user.id) return json({ error: "Not allowed" }, 403);
    const msgs = db.query("SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY id ASC").all(id);
    return json({ ok: true, ticket: t, messages: msgs });
  }
  if (path.startsWith("/api/support/tickets/") && path.endsWith("/reply") && method === "POST") {
    if (!session) return json({ error: "Login required" }, 401);
    const id = Number(path.split("/")[4]);
    const t = db.query("SELECT * FROM support_tickets WHERE id = ?").get(id);
    if (!t) return json({ error: "Ticket not found" }, 404);
    if (session.role !== "admin" && t.user_id !== session.user.id) return json({ error: "Not allowed" }, 403);
    const bodyMsg = String(body.message || "").trim();
    if (bodyMsg.length < 1) return json({ error: "Enter a message" }, 400);
    const now = Date.now();
    db.query("INSERT INTO support_messages (ticket_id, sender_role, sender_id, body, created_at) VALUES (?,?,?,?,?)").run(id, session.role, session.role === "admin" ? session.admin.id : session.user.id, bodyMsg, now);
    const newStatus = body.status ? String(body.status) : t.status;
    db.query("UPDATE support_tickets SET status=?, updated_at=? WHERE id=?").run(newStatus, now, id);
    notify(t.user_id, "Support reply", `New reply on ticket #${id}.`, "support");
    if (session.role === "admin") logAdmin(session.admin.id, "support_reply", "ticket", id, {});
    return json({ ok: true });
  }

  /* --- KYC --- */
  if (path === "/api/kyc" && method === "GET") {
    const deny = needUser();
    if (deny) return deny;
    const k = db.query("SELECT * FROM kyc_submissions WHERE user_id = ?").get(session.user.id);
    return json({ ok: true, kyc: k || null });
  }
  if (path === "/api/kyc" && method === "POST") {
    const deny = needUser();
    if (deny) return deny;
    const fullName = String(body.fullName || "").trim();
    const address = String(body.address || "").trim();
    const docType = String(body.documentType || "").trim();
    const docName = String(body.documentName || "").trim();
    if (fullName.length < 2) return json({ error: "Enter your full name" }, 400);
    if (address.length < 5) return json({ error: "Enter your address" }, 400);
    if (docType.length < 2) return json({ error: "Select a document type" }, 400);
    const existing = db.query("SELECT id, status FROM kyc_submissions WHERE user_id = ?").get(session.user.id);
    if (existing && existing.status === "approved") return json({ error: "KYC already approved" }, 400);
    if (existing) {
      db.query("UPDATE kyc_submissions SET full_name=?, address=?, document_type=?, document_name=?, status='pending', note=NULL, created_at=?, reviewed_by=NULL, reviewed_at=NULL WHERE user_id=?").run(fullName, address, docType, docName || null, Date.now(), session.user.id);
    } else {
      db.query("INSERT INTO kyc_submissions (user_id, full_name, address, document_type, document_name, status, created_at) VALUES (?,?,?,?,?,?,?)").run(session.user.id, fullName, address, docType, docName || null, "pending", Date.now());
    }
    notify(session.user.id, "KYC submitted", "Your KYC submission is pending review.", "kyc");
    notify(null, "New KYC submission", `User ${session.user.id} submitted KYC.`, "kyc");
    return json({ ok: true, status: "pending" });
  }
  if (path === "/api/admin/kyc" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const rows = db.query("SELECT k.*, u.name AS user_name, u.email AS user_email FROM kyc_submissions k LEFT JOIN users u ON u.id = k.user_id ORDER BY k.id DESC").all();
    return json({ ok: true, submissions: rows });
  }
  if (path.startsWith("/api/admin/kyc/") && (path.endsWith("/approve") || path.endsWith("/reject")) && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const id = Number(path.split("/")[4]);
    const k = db.query("SELECT * FROM kyc_submissions WHERE id = ?").get(id);
    if (!k) return json({ error: "Submission not found" }, 404);
    const approve = path.endsWith("/approve");
    db.query("UPDATE kyc_submissions SET status=?, note=?, reviewed_by=?, reviewed_at=? WHERE id=?").run(
      approve ? "approved" : "rejected", String(body.note || "").trim() || null, session.admin.id, Date.now(), id
    );
    notify(k.user_id, "KYC " + (approve ? "approved" : "rejected"), "Your KYC was " + (approve ? "approved" : "rejected") + ".", "kyc");
    logAdmin(session.admin.id, "kyc_" + (approve ? "approve" : "reject"), "kyc", id, { userId: k.user_id });
    return json({ ok: true });
  }

  /* --- profile --- */
  if (path === "/api/profile" && method === "GET") {
    if (!session) return json({ error: "Login required" }, 401);
    if (session.role === "admin") return json({ ok: true, role: "admin", admin: session.admin });
    const p = db.query("SELECT * FROM user_profiles WHERE user_id = ?").get(session.user.id);
    return json({ ok: true, role: "user", user: session.user, profile: p || null });
  }
  if (path === "/api/profile" && method === "POST") {
    const deny = needUser();
    if (deny) return deny;
    const fullName = String(body.fullName || session.user.name).trim();
    const address = String(body.address || "").trim();
    const existing = db.query("SELECT user_id FROM user_profiles WHERE user_id = ?").get(session.user.id);
    if (existing) db.query("UPDATE user_profiles SET full_name=?, address=?, updated_at=? WHERE user_id=?").run(fullName, address || null, Date.now(), session.user.id);
    else db.query("INSERT INTO user_profiles (user_id, full_name, address, updated_at) VALUES (?,?,?,?)").run(session.user.id, fullName, address || null, Date.now());
    if (fullName) db.query("UPDATE users SET name = ? WHERE id = ?").run(fullName, session.user.id);
    return json({ ok: true });
  }

  /* --- admin: users management enhancements --- */
  if (path === "/api/admin/users/list" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const users = db.query("SELECT * FROM users ORDER BY id DESC").all();
    return json({ ok: true, users });
  }
  if (path.startsWith("/api/admin/users/") && path.endsWith("/status") && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const userId = Number(path.split("/")[4]);
    const active = body.active ? 1 : 0;
    db.query("UPDATE users SET active = ? WHERE id = ?").run(active, userId);
    logAdmin(session.admin.id, "user_status", "user", userId, { active });
    notify(userId, "Account status updated", active ? "Your account has been activated." : "Your account has been suspended.", "account");
    return json({ ok: true });
  }
  if (path.startsWith("/api/admin/users/") && path.endsWith("/wallet") && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const userId = Number(path.split("/")[4]);
    return json({ ok: true, ...walletView(userId) });
  }

  /* --- packages admin --- */
  if (path === "/api/admin/packages" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    return json({ ok: true, packages: db.query("SELECT * FROM packages ORDER BY id ASC").all() });
  }
  if (path === "/api/admin/packages" && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const code = String(body.code || "").trim();
    const name = String(body.name || "").trim();
    const price = Number(body.price);
    const description = String(body.description || "").trim();
    if (!code || !name || !(price > 0)) return json({ error: "Enter code, name and price" }, 400);
    if (db.query("SELECT id FROM packages WHERE code = ?").get(code)) return json({ error: "Package code already exists" }, 400);
    const info = db.query("INSERT INTO packages (code, name, price, description, active, created_at) VALUES (?,?,?,?,?,?)").run(code, name, price, description || null, body.active === false ? 0 : 1, Date.now());
    logAdmin(session.admin.id, "package_create", "package", info.lastInsertRowid, { code, name, price });
    return json({ ok: true, id: info.lastInsertRowid });
  }
  if (path.startsWith("/api/admin/packages/") && method === "PATCH") {
    const deny = needAdmin();
    if (deny) return deny;
    const id = Number(path.split("/")[4]);
    const p = db.query("SELECT * FROM packages WHERE id = ?").get(id);
    if (!p) return json({ error: "Package not found" }, 404);
    const name = body.name !== undefined ? String(body.name).trim() : p.name;
    const price = body.price !== undefined ? Number(body.price) : p.price;
    const description = body.description !== undefined ? String(body.description).trim() : p.description;
    const active = body.active !== undefined ? (body.active ? 1 : 0) : p.active;
    db.query("UPDATE packages SET name=?, price=?, description=?, active=? WHERE id=?").run(name, price, description || null, active, id);
    logAdmin(session.admin.id, "package_update", "package", id, { name, price, active });
    return json({ ok: true });
  }

  /* --- settings --- */
  if (path === "/api/admin/settings" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    return json({ ok: true, settings: db.query("SELECT * FROM application_settings ORDER BY key ASC").all() });
  }
  if (path === "/api/admin/settings" && method === "POST") {
    const deny = needAdmin();
    if (deny) return deny;
    const key = String(body.key || "").trim();
    const value = String(body.value ?? "").trim();
    if (!key) return json({ error: "Enter a key" }, 400);
    const existing = db.query("SELECT key FROM application_settings WHERE key = ?").get(key);
    if (existing) db.query("UPDATE application_settings SET value=?, updated_at=? WHERE key=?").run(value, Date.now(), key);
    else db.query("INSERT INTO application_settings (key, value, updated_at) VALUES (?,?,?)").run(key, value, Date.now());
    logAdmin(session.admin.id, "setting_update", "setting", null, { key, value });
    return json({ ok: true });
  }

  /* --- admin logs --- */
  if (path === "/api/admin/logs" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    return json({ ok: true, logs: db.query("SELECT * FROM admin_logs ORDER BY id DESC LIMIT 100").all() });
  }

  /* --- reports --- */
  if (path === "/api/admin/reports/users" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const users = db.query("SELECT id, name, mobile, email, active, created_at FROM users ORDER BY id ASC").all();
    return json({ ok: true, users });
  }
  if (path === "/api/admin/reports/wallets" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const rows = db.query("SELECT w.*, u.name, u.email FROM demo_wallets w LEFT JOIN users u ON u.id = w.user_id ORDER BY w.user_id ASC").all();
    return json({ ok: true, wallets: rows });
  }
  if (path === "/api/admin/reports/deposits" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const rows = db.query("SELECT * FROM demo_deposits ORDER BY id DESC").all();
    return json({ ok: true, deposits: rows });
  }
  if (path === "/api/admin/reports/withdrawals" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const rows = db.query("SELECT * FROM demo_withdrawals ORDER BY id DESC").all();
    return json({ ok: true, withdrawals: rows });
  }
  if (path === "/api/admin/reports/packages" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    const rows = db.query("SELECT * FROM subscriptions ORDER BY id DESC").all();
    return json({ ok: true, subscriptions: rows });
  }

  /* --- DB health --- */
  if (path === "/api/admin/health" && method === "GET") {
    const deny = needAdmin();
    if (deny) return deny;
    let ok = true, msg = "ok";
    try { db.query("SELECT 1").get(); } catch (e) { ok = false; msg = String(e.message); }
    const tables = db.query("SELECT COUNT(*) c FROM sqlite_master WHERE type='table'").get().c;
    return json({ ok, message: msg, tables, dbPath: DB_PATH, demo: DEMO });
  }

  /* --- modify trade post to credit referral commission --- */
  /* (handled by wrapping below? we patch separately) */

  return json({ error: "Not found" }, 404);
}

/* ---------------- pages ---------------- */
const staticFiles = {
  "/login": [join(PUB, "login.html"), "text/html; charset=utf-8"],
  "/signup": [join(PUB, "signup.html"), "text/html; charset=utf-8"],
  "/admin": [join(PUB, "admin.html"), "text/html; charset=utf-8"],
  "/dashboard": [join(PUB, "user.html"), "text/html; charset=utf-8"],
  "/app.css": [join(PUB, "app.css"), "text/css; charset=utf-8"],
  "/logo.jpg": [join(PUB, "logo.jpg"), "image/jpeg"],
  "/logo-mark.png": [join(PUB, "logo-mark.png"), "image/png"],
  "/logo-icon.png": [join(PUB, "logo-icon.png"), "image/png"],
};

Bun.serve({
  port: PORT,
  hostname: HOST,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    try {
      if (path.startsWith("/api/")) return await api(req, url);

      if (path === "/" || path === "/index.html") {
        return new Response(Bun.file(join(ROOT, "index.html")), {
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      }

      if (path === "/logout") {
        const session = getSession(req);
        if (session) db.query("DELETE FROM sessions WHERE token = ?").run(session.token);
        return redirect("/login", { "set-cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0` });
      }

      const file = staticFiles[path];
      if (file) {
        // page guards
        if (path === "/admin") {
          const s = getSession(req);
          if (!s) return redirect("/login");
          if (s.role !== "admin") return redirect("/dashboard");
        }
        if (path === "/dashboard") {
          const s = getSession(req);
          if (!s) return redirect("/login");
          if (s.role === "admin") return redirect("/admin");
        }
        if (path === "/login" || path === "/signup") {
          const s = getSession(req);
          if (s) return redirect(s.role === "admin" ? "/admin" : "/dashboard");
        }
        return new Response(Bun.file(file[0]), { headers: { "content-type": file[1] } });
      }

      return new Response("Not found", { status: 404 });
    } catch (err) {
      console.error(err);
      return json({ error: "Server error" }, 500);
    }
  },
});

console.log(`TREASURY NOVA running at http://127.0.0.1:${PORT}`);
console.log(`Admin panel: http://127.0.0.1:${PORT}/admin  (login email: ${ADMIN_EMAIL || "not set"})`);
