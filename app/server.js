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
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const mobile = String(body.mobile || "").replace(/\D/g, "");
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
      `INSERT INTO signups (email, name, mobile, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET name = excluded.name, mobile = excluded.mobile, created_at = excluded.created_at`
    ).run(email, name, mobile, Date.now());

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
