// Send one test OTP to a number and print the result.
// Usage: "$FREEBUFF_BUN" app/test-sms.js 9876543210
const mobile = String(process.argv[2] || "").replace(/\D/g, "");
if (mobile.length !== 10) {
  console.log("Pass your 10 digit mobile number, for example: bun app/test-sms.js 9876543210");
  process.exit(1);
}

const res = await fetch("http://127.0.0.1:3000/api/otp", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ mobile }),
});
const data = await res.json();

console.log("status:", res.status);
console.log("SMS sent:", data.smsSent ? "YES" : "NO");
if (data.smsError) console.log("reason:", data.smsError);
if (data.devCode) console.log("code shown on screen instead:", data.devCode);
