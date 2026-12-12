// Send one test login code to an email address and print the result.
// Usage: "$FREEBUFF_BUN" app/test-mail.js client@gmail.com
import { sendMail, mailConfigured } from "./mail.js";

const to = String(process.argv[2] || "").trim();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to)) {
  console.log("Pass an email address, for example: bun app/test-mail.js client@gmail.com");
  process.exit(1);
}

console.log("GMAIL_USER:", process.env.GMAIL_USER || "(not set)");
console.log("App password set:", process.env.GMAIL_APP_PASSWORD ? "YES" : "NO");
console.log("Mail configured:", mailConfigured() ? "YES" : "NO");

const code = String(Math.floor(100000 + Math.random() * 900000));
const out = await sendMail({
  to,
  subject: "TREASURY NOVA test code",
  text: `This is a test from TREASURY NOVA.\n\nYour test code is ${code}.\n`,
});

console.log("Email sent:", out.sent ? "YES" : "NO");
if (!out.sent) console.log("reason:", out.reason);
else console.log(`Check the inbox of ${to} (and the spam folder). Code: ${code}`);
