// TREASURY NOVA mail relay.
// Paste this whole file into a new Google Apps Script project and deploy it as a web app.
// It sends OTP mail from the Gmail account that owns the script.
//
// Before you deploy, set the shared secret:
//   Project Settings (gear icon) -> Script properties -> Add property
//   Property: SECRET   Value: a long random string (same value as MAIL_WEBHOOK_SECRET on the server)
// The secret is never written in this file, so the repo stays safe to share.
//
// Deploy: Execute as "Me", Who has access: "Anyone". Copy the web app URL.

function doPost(e) {
  try {
    const secret = PropertiesService.getScriptProperties().getProperty("SECRET");
    if (!secret) {
      return json({ ok: false, error: "SECRET script property is not set" });
    }
    const data = JSON.parse(e.postData.contents || "{}");
    if (data.secret !== secret) {
      return json({ ok: false, error: "bad secret" });
    }
    if (!data.to) {
      return json({ ok: false, error: "no recipient" });
    }
    MailApp.sendEmail({
      to: data.to,
      subject: data.subject || "TREASURY NOVA code",
      body: data.text || "",
      name: "TREASURY NOVA",
    });
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
