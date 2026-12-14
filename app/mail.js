// Small SMTP client for Gmail, built on node:tls. No dependencies.
// Gmail needs an App Password (Google account -> Security -> 2-Step Verification -> App passwords).
import tls from "node:tls";

export function mailConfigured() {
  return !!(
    process.env.MAIL_WEBHOOK_URL ||
    process.env.BREVO_API_KEY ||
    process.env.RESEND_API_KEY ||
    (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)
  );
}

function connect({ host, port, timeout = 20000 }) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port, servername: host }, () => resolve(socket));
    socket.setTimeout(timeout, () => {
      socket.destroy();
      reject(new Error("Email server did not answer in time"));
    });
    socket.once("error", reject);
  });
}

// Returns a function that waits for one complete SMTP reply (code + text).
function makeReader(socket) {
  let buf = "";
  let pending = null;

  function pump() {
    if (!pending) return;
    const lines = buf.split("\r\n");
    for (let i = 0; i < lines.length; i++) {
      if (/^\d{3}(?: |$)/.test(lines[i])) {
        const code = Number(lines[i].slice(0, 3));
        const text = lines.slice(0, i + 1).join(" ");
        buf = lines.slice(i + 1).join("\r\n");
        const p = pending;
        pending = null;
        p.resolve({ code, text });
        return;
      }
    }
  }

  socket.on("data", (chunk) => {
    buf += chunk.toString("utf8");
    pump();
  });

  return function next() {
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      socket.once("error", reject);
      pump();
    });
  };
}

function header(subject, from, to) {
  const lines = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@treasury-nova>`,
  ];
  return lines.join("\r\n");
}

function body(text) {
  return Buffer.from(text, "utf8")
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");
}

async function smtpSend({ host, port, user, pass, from, to, subject, text }) {
  const socket = await connect({ host, port });
  const next = makeReader(socket);
  const write = (line) => socket.write(line + "\r\n");
  const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

  async function step(codes, what) {
    const r = await next();
    if (!codes.includes(r.code)) throw new Error(`${what}: ${r.text}`);
    return r;
  }

  try {
    await step([220], "Connect failed");
    write("EHLO treasury-nova");
    await step([250], "Hello failed");
    write("AUTH LOGIN");
    await step([334], "AUTH LOGIN failed");
    write(b64(user));
    await step([334], "Email rejected");
    write(b64(pass));
    await step([235], "Gmail refused the App Password");
    write(`MAIL FROM:<${user}>`);
    await step([250], "Sender rejected");
    write(`RCPT TO:<${to}>`);
    await step([250, 251], "Recipient rejected");
    write("DATA");
    await step([354], "DATA rejected");
    socket.write(header(subject, from, to) + "\r\n\r\n" + body(text) + "\r\n.\r\n");
    await step([250], "Message rejected");
    write("QUIT");
    return true;
  } finally {
    socket.destroy();
  }
}

// Gmail SMTP is blocked on Railway Hobby/Free plans, so an HTTPS email API is used when its key is set.
async function httpsSend(provider, key, { from, to, subject, text }) {
  const fromEmail = process.env.MAIL_FROM_EMAIL || process.env.GMAIL_USER || from;
  const fromName = process.env.MAIL_FROM_NAME || "TREASURY NOVA";
  if (provider === "brevo") {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: { email: fromEmail, name: fromName },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
    });
    if (res.ok) return { sent: true };
    const detail = await res.text().catch(() => "");
    return { sent: false, reason: `Brevo refused the mail (${res.status}): ${detail.slice(0, 300)}` };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from: `${fromName} <${fromEmail}>`, to: [to], subject, text }),
  });
  if (res.ok) return { sent: true };
  const detail = await res.text().catch(() => "");
  return { sent: false, reason: `Resend refused the mail (${res.status}): ${detail.slice(0, 300)}` };
}

// A HTTPS web hook (for example a Google Apps Script web app) that sends the mail from a Gmail mailbox.
async function webhookSend(url, secret, { to, subject, text }) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ secret, to, subject, text }),
  });
  const body = await res.text().catch(() => "");
  let ok = res.ok;
  try {
    const parsed = JSON.parse(body);
    if (parsed && parsed.ok === false) ok = false;
  } catch {}
  if (ok) return { sent: true };
  return { sent: false, reason: `Email relay refused the mail (${res.status}): ${body.slice(0, 300)}` };
}

export async function sendMail({ to, subject, text }) {
  const user = process.env.GMAIL_USER;
  const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  const brevo = process.env.BREVO_API_KEY;
  const resend = process.env.RESEND_API_KEY;
  const hook = process.env.MAIL_WEBHOOK_URL;
  if (!to) return { sent: false, reason: "This account has no email address" };

  const from = process.env.MAIL_FROM || `TREASURY NOVA <${user}>`;

  if (hook) {
    try {
      return await webhookSend(hook, process.env.MAIL_WEBHOOK_SECRET || "", { to, subject, text });
    } catch (e) {
      return { sent: false, reason: String(e && e.message ? e.message : e) };
    }
  }

  if (brevo || resend) {
    try {
      return await httpsSend(brevo ? "brevo" : "resend", brevo || resend, { from, to, subject, text });
    } catch (e) {
      return { sent: false, reason: String(e && e.message ? e.message : e) };
    }
  }

  if (!user || !pass)
    return {
      sent: false,
      reason:
        "Email not connected: set BREVO_API_KEY (or RESEND_API_KEY) in the server settings. Gmail SMTP also needs GMAIL_USER and GMAIL_APP_PASSWORD and a Railway Pro plan",
    };

  try {
    await smtpSend({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      user,
      pass,
      from,
      to,
      subject,
      text,
    });
    return { sent: true };
  } catch (e) {
    return { sent: false, reason: String(e && e.message ? e.message : e) };
  }
}
