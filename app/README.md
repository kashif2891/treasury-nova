# TREASURY NOVA — panel app

Bun server + SQLite database. One page plan site is `../index.html`.

## Run

```bash
"$FREEBUFF_BUN" app/server.js
```

Open http://127.0.0.1:3000

- Plan page: `/`
- Login (client and admin): `/login`
- Admin panel: `/admin`
- Client panel: `/dashboard`

## First login

The admin account is created from the `ADMIN_MOBILE` value, default `9000000000`.
Open `/login`, enter that number, and press Send OTP.
Until an SMS provider is connected, the OTP shows on the screen.

The admin creates each client account from the admin panel. Then the client logs in
with their own mobile number and OTP.

## Settings

| Env var | What it does |
| --- | --- |
| `ADMIN_MOBILE` | Admin login number. Default `9000000000` |
| `TN_PORT` | Server port. Default `3000` |
| `GMAIL_USER` | Gmail address that sends the login code |
| `GMAIL_APP_PASSWORD` | Gmail App Password (16 letters). Not your normal password |
| `ADMIN_EMAIL` | Email that gets the admin login code |
| `MAIL_FROM` | Optional sender line. Default `TREASURY NOVA <GMAIL_USER>` |
| `SMTP_HOST` | Optional. Default `smtp.gmail.com` |
| `SMTP_PORT` | Optional. Default `465` |
| `SENT_API_KEY` | API key from sent.dm (SMS fallback) |
| `SENT_TEMPLATE_ID` | Template UUID from sent.dm. Set this and the key to send OTP by SMS |
| `SENT_TEMPLATE_PARAM` | Template variable that holds the code. Default `code` |
| `SENT_SENDER` | Optional sender number from your Sent account |

### Login code by email

Each client needs an email. The admin adds it when the client is created.
The code goes to that email. If email is not set up, the code falls back to
SMS, and if that is not set up either, the code shows on the screen.

Gmail needs an App Password: Google account → Security → 2-Step Verification →
App passwords. Put the 16 letters in `GMAIL_APP_PASSWORD` with no spaces.

Test the mail setup:

```bash
"$FREEBUFF_BUN" app/test-mail.js your-address@gmail.com
```

Set them in your shell, for example:

```bash
ADMIN_MOBILE=9876543210 SENT_API_KEY=xxx SENT_TEMPLATE_ID=yyy "$FREEBUFF_BUN" app/server.js
```

## Money rules the server applies

- Subscription fee: 30% of the amount, company keeps it.
- Trading capital: 70% of the amount, locked for 6 months minimum.
- One time bonus: 5% of trading capital. The admin releases it.
- 3x target: trading capital x 3.
- Profit split: client 70%, company 20%, referral 10%. A loss day pays the client 0.
- When the client share reaches the 3x target, the package is marked completed and
  the panel refuses new trades for it.

## Database

`app/data.db` (SQLite). Delete this file to start with an empty database.
`app/test-api.js` is a check script: start the server, then run
`"$FREEBUFF_BUN" app/test-api.js`.
