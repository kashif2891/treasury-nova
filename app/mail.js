// Small SMTP client for Gmail, built on node:tls. No dependencies.
// Gmail needs an App Password (Google account -> Security -> 2-Step Verification -> App passwords).
import tls from "node:tls";

export function mailConfigured() {
  return !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);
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

export async function sendMail({ to, subject, text }) {
  const user = process.env.GMAIL_USER;
  const pass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");
  if (!user || !pass)
    return { sent: false, reason: "Email not connected: set GMAIL_USER and GMAIL_APP_PASSWORD in .env" };
  if (!to) return { sent: false, reason: "This account has no email address" };

  const from = process.env.MAIL_FROM || `TREASURY NOVA <${user}>`;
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
