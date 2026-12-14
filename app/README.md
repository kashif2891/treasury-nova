# TREASURY NOVA — panel app

Bun server + SQLite database. One page plan site is `../index.html`.

## Run

```bash
"$FREEBUFF_BUN" app/server.js
```

Open http://127.0.0.1:3000

- Plan page: `/`
- Client login: `/login`
- Client signup: `/signup`
- Admin login: `/admin/login`
- Super admin login: `/superadmin/login`
- Admin panel: `/admin`
- Super admin panel: `/superadmin`
- Client panel: `/dashboard`

## Portals

Three separate OTP portals:

- Client: `/login` — public registration allowed.
- Admin: `/admin/login` — no public registration; authorized admins only.
- Super admin: `/superadmin/login` — OTP plus mandatory Authenticator App TOTP.

Super admin accounts must enroll TOTP on first login via `/superadmin/setup`. Recovery codes are shown once.

## First login

Login is by email only. The owner account gets the `ADMIN_EMAIL` address.
Open `/admin/login` (or `/superadmin/login`), enter that email, and press Send OTP. The code goes to that email.
If email is not set up yet, the code shows on the screen (development only).

A client can also make the account alone: open `/signup`, enter name, email and
mobile number, then the code from the mail opens the client panel.
The admin can still create a client from the admin panel.
Signup can carry a referral code: `/signup?ref=CODE`.

Signup always makes a client account. The admin panel opens only for the admin
emails in `.env` (`ADMIN_EMAIL` and `ADMIN_EMAIL_2`), so there are two admins at most.
Only the owner or super admin can create additional admin or super admin accounts.

## DEMO MODE

All wallet actions are simulated. There is no real money transfer.
Every screen shows DEMO MODE. Balances come from the `wallet_ledger` table only.
Admin approves or rejects deposit and withdrawal requests. A wallet balance
changes only inside a server transaction.

- Client dashboard tabs: Overview, Demo Wallet, Referral, Support, KYC, Profile, Notifications.
- Admin panel tabs: Overview, Wallet requests, Support, KYC, Packages, Users, Reports, Settings, Notifications, Health, Admins (super tier only).

## Money rules the server applies

- Subscription fee: 30% of the amount, company keeps it.
- Trading capital: 70% of the amount. No lock. Daily profit 0.16% to 0.40% of the trading capital.
- One time bonus: 1% of trading capital. The admin releases it.
- 3x target: trading capital x 3.
- Profit split: client 70%, company 20%, referral 10%. A loss day pays the client 0.
- When the client share reaches the 3x target, the package is marked completed and
  the panel refuses new trades for it.

## Environment variables

See `.env.example`.

| Env var | What it does |
| --- | --- |
| `ADMIN_MOBILE` | Admin contact number. Default `9000000000` |
| `TN_PORT` | Server port. Default `3000` |
| `MAIL_WEBHOOK_URL` | URL of a HTTPS mail relay (a Google Apps Script web app). Sends the code from your Gmail with no SMTP |
| `MAIL_WEBHOOK_SECRET` | Shared secret for `MAIL_WEBHOOK_URL`. Must match the `SECRET` value in the script |
| `BREVO_API_KEY` | Brevo API key. Sends the login code over HTTPS. Use this on Railway (SMTP is blocked on Hobby/Free) |
| `RESEND_API_KEY` | Resend API key. Another HTTPS option. Used when `BREVO_API_KEY` is empty |
| `GMAIL_USER` | Gmail address that sends the login code (SMTP) |
| `GMAIL_APP_PASSWORD` | Gmail App Password (16 letters). Not your normal password |
| `ADMIN_EMAIL` | Email that gets the admin login code (owner) |
| `ADMIN_EMAIL_2` | Optional second admin email |
| `ADMIN_MOBILE_2` | Contact number for the second admin. Default `9000000001` |
| `MAIL_FROM` | Optional sender line. Default `TREASURY NOVA <GMAIL_USER>` |
| `SMTP_HOST` | Optional. Default `smtp.gmail.com` |
| `SMTP_PORT` | Optional. Default `465` |
| `TOTP_ENCRYPTION_KEY` | Secret for encrypting TOTP secrets at rest |
| `OTP_SECRET` | Secret for HMAC hashing of OTP codes |
| `NODE_ENV` | Set to `production` on Railway to disable dev OTP exposure |

## Email OTP

Each client needs an email. The admin adds it when the client is created.
The code goes to that email. If email is not set up, the code shows on the screen (dev only).

Email goes out over an HTTPS API first (`MAIL_WEBHOOK_URL`, then `BREVO_API_KEY` or `RESEND_API_KEY`).
If no key is set, the server uses Gmail SMTP.

Railway blocks outbound SMTP on the Free, Trial and Hobby plans, so on Railway set `MAIL_WEBHOOK_URL` or `BREVO_API_KEY`.

The Google Apps Script relay is the free option: paste `tools/gmail-relay.gs` into a new Apps Script project, add a Script property `SECRET` (a long random string), deploy it as a web app (Execute as: Me, Access: Anyone), then put the web app URL in `MAIL_WEBHOOK_URL` and the same secret in `MAIL_WEBHOOK_SECRET`. It sends from your own Gmail, so no API key, IP allow list or domain is needed. The secret lives only in the Script properties and in the server env, never in the repo.

Brevo: make an account, verify the sender address (for example your Gmail), then copy the API key.

Gmail SMTP needs an App Password: Google account → Security → 2-Step Verification →
App passwords. Put the 16 letters in `GMAIL_APP_PASSWORD` with no spaces.
SMTP works only on the Railway Pro plan.

Test the mail setup:

```bash
"$FREEBUFF_BUN" app/test-mail.js your-address@gmail.com
```

## Database backup guidance

- The database file is `app/data.db` (override with `TN_DB_PATH`).
- To back up: stop the server, copy `data.db`, `data.db-wal`, `data.db-shm` to a safe place, then restart.
- On Railway the database lives on the mounted volume `/data`. Use Railway's volume snapshot or download the file with `railway ssh`.
- Never edit the database file while the server is running.
- Restore by replacing the files and restarting.

## Database

`app/data.db` (SQLite). Delete this file to start with an empty database.
`app/test-api.js` is a check script: start the server, then run
`"$FREEBUFF_BUN" app/test-api.js`.

## Security notes

- OTP codes are stored as HMAC-SHA256 hashes with a server secret.
- Session tokens are stored as SHA-256 hashes.
- Super admin TOTP secrets are encrypted at rest (AES-256-GCM).
- Recovery codes are stored as SHA-256 hashes and are one-time use.
- Role checks happen on the server for every protected request.
