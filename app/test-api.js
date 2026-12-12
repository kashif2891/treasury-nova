// Temporary end to end check of the panel API. Run: bun app/test-api.js
const BASE = "http://127.0.0.1:3000";
let fails = 0;

function ok(cond, label, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}${extra ? "  " + extra : ""}`);
  if (!cond) fails++;
}

async function post(path, body, cookie) {
  const res = await fetch(BASE + path, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body || {}),
  });
  return { res, data: await res.json().catch(() => ({})) };
}

async function get(path, cookie) {
  const res = await fetch(BASE + path, { headers: cookie ? { cookie } : {} });
  return { res, data: await res.json().catch(() => ({})) };
}

async function login(email) {
  const { data } = await post("/api/otp", { email });
  await new Promise((r) => setTimeout(r, 0));
  const v = await post("/api/verify", { email, code: data.devCode });
  const setCookie = v.res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  return { ...v, cookie, setCookie };
}

const adminLogin = await login(process.env.ADMIN_EMAIL || "kashifmulla10@gmail.com");
ok(adminLogin.data.role === "admin", "admin OTP login gives admin role", JSON.stringify(adminLogin.data));
const adminCookie = adminLogin.cookie;

const created = await post(
  "/api/admin/users",
  { name: "Test Client", mobile: "9123456789", email: "client@example.com" },
  adminCookie
);
ok(created.res.ok, "admin creates client", JSON.stringify(created.data));
const userId = created.data.id;

const dup = await post("/api/admin/users", { name: "Dup", mobile: "9123456789" }, adminCookie);
ok(dup.res.status === 400, "duplicate mobile rejected");

const sub = await post(`/api/admin/users/${userId}/subscription`, { package: "Starter", amount: 10000 }, adminCookie);
ok(sub.res.ok && sub.data.fee === 3000 && sub.data.trading === 7000 && sub.data.bonus === 350 && sub.data.target === 21000,
  "10,000 split: 3000 / 7000 / 350 / 21000", JSON.stringify(sub.data));
const subId = sub.data.id;

const p1 = await post(`/api/admin/subs/${subId}/trade`, { date: "2026-12-01", pnl: 500 }, adminCookie);
ok(p1.res.ok && p1.data.after.earned === 350 && p1.data.after.company === 100 && p1.data.after.referral === 50,
  "profit 500 -> client 350 / company 100 / referral 50", JSON.stringify(p1.data.after && { e: p1.data.after.earned }));

const p2 = await post(`/api/admin/subs/${subId}/trade`, { date: "2026-12-02", pnl: -200 }, adminCookie);
ok(p2.res.ok && p2.data.after.earned === 350 && p2.data.after.lossDays === 1,
  "loss day pays client 0 and counts the loss day");

const p3 = await post(`/api/admin/subs/${subId}/trade`, { date: "2026-12-03", pnl: 30000 }, adminCookie);
ok(p3.res.ok && p3.data.after.stopped && p3.data.after.earned >= 21000,
  "client share reaches 3x -> trading stopped", JSON.stringify({ earned: p3.data.after?.earned, stopped: p3.data.after?.stopped }));

const p4 = await post(`/api/admin/subs/${subId}/trade`, { date: "2026-12-04", pnl: 100 }, adminCookie);
ok(p4.res.status === 400, "trade after 3x is refused", p4.data.error);

const bonus = await post(`/api/admin/subs/${subId}/bonus`, {}, adminCookie);
ok(bonus.res.ok && bonus.data.bonus === 350, "bonus release", JSON.stringify(bonus.data));

const userLogin = await login("client@example.com");
ok(userLogin.data.role === "user", "client OTP login works");
const me = await get("/api/user/me", userLogin.cookie);
ok(me.res.ok && me.data.user.name === "Test Client" && me.data.active === null && me.data.subscriptions.length === 1,
  "client sees own data, no active package after 3x");
ok(me.data.totals.earned >= 21000, "client total profit shown", String(me.data.totals.earned));

const signup = await post("/api/signup", { name: "Signup Client", email: "signup@example.com", mobile: "9123456780", terms: true });
ok(signup.res.ok, "client signs up with own email", JSON.stringify(signup.data));
const signupVerify = await post("/api/verify", { email: "signup@example.com", code: signup.data.devCode });
ok(signupVerify.data.role === "user", "signup OTP opens the client panel", JSON.stringify(signupVerify.data));
const signupCookie = (signupVerify.res.headers.get("set-cookie") || "").split(";")[0];
const signupMe = await get("/api/user/me", signupCookie);
ok(signupMe.res.ok && signupMe.data.user.email === "signup@example.com" && signupMe.data.active === null,
  "new account has no package yet");
const signupAdmin = await get("/api/admin/overview", signupCookie);
ok(signupAdmin.res.status === 401, "signup never gives the admin panel");
const signupAgain = await post("/api/signup", { name: "Dup", email: "signup@example.com", mobile: "9123456781" });
ok(signupAgain.res.status === 400, "same email cannot sign up twice");

const unknown = await post("/api/otp", { email: "nobody@example.com" });
ok(unknown.res.status === 404, "unknown email cannot login", JSON.stringify(unknown.data));

const noAdmin = await get("/api/admin/overview", userLogin.cookie);
ok(noAdmin.res.status === 401, "client cannot open admin API");

console.log(fails === 0 ? "\nALL CHECKS PASSED" : `\n${fails} CHECK(S) FAILED`);
process.exit(fails === 0 ? 0 : 1);
