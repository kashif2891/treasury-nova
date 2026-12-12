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

Login is by email only. The admin account gets the `ADMIN_EMAIL` address.
Open `/login`, enter that email, and press Send OTP. The code goes to that email.
If email is not set up yet, the code shows on the screen.

A client can also make the account alone: open `/signup`, enter name, email and
mobile number, then the code from the mail opens the client panel.
The admin can still create a client from the admin panel.

Signup always makes a client account. The admin panel opens only for the admin
emails in `.env` (`ADMIN_EMAIL` and `ADMIN_EMAIL_2`), so there are two admins at most.

## Settings

| Env var | What it does |
| --- | --- |
| `ADMIN_MOBILE` | Admin contact number. Default `9000000000` |
| `TN_PORT` | Server port. Default `3000` |
| `GMAIL_USER` | Gmail address that sends the login code |
| `GMAIL_APP_PASSWORD` | Gmail App Password (16 letters). Not your normal password |
| `ADMIN_EMAIL` | Email that gets the admin login code |
| `ADMIN_EMAIL_2` | Optional second admin email |
| `ADMIN_MOBILE_2` | Contact number for the second admin. Default `9000000001` |
| `MAIL_FROM` | Optional sender line. Default `TREASURY NOVA <GMAIL_USER>` |
| `SMTP_HOST` | Optional. Default `smtp.gmail.com` |
| `SMTP_PORT` | Optional. Default `465` |
### Login code by email

Each client needs an email. The admin adds it when the client is created.
The code goes to that email. If email is not set up, the code shows on the screen.

Gmail needs an App Password: Google account → Security → 2-Step Verification →
App passwords. Put the 16 letters in `GMAIL_APP_PASSWORD` with no spaces.

Test the mail setup:

```bash
"$FREEBUFF_BUN" app/test-mail.js your-address@gmail.com
```

Set them in your shell, for example:

```bash
ADMIN_EMAIL=you@gmail.com GMAIL_USER=you@gmail.com GMAIL_APP_PASSWORD=xxxxxxxxxxxxxxxx "$FREEBUFF_BUN" app/server.js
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
