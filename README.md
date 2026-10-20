<p align="center">
  <img src="static/okapi.png" alt="Easy OKAPI" width="200" />
</p>

<h1 align="center">Easy OKAPI Web</h1>

<p align="center">
  <strong>Open-colorimeter Kinetics Analysis Platform — in the browser.</strong>
</p>

<p align="center">
  Upload a CSV. Fit a standard curve. Get a concentration. Nothing to install.
</p>

<p align="center">
  <a href="https://github.com/Promethees/microalbumin-Flask/actions/workflows/build.yml"><img src="https://github.com/Promethees/microalbumin-Flask/actions/workflows/build.yml/badge.svg?branch=online" alt="CI"></a>
  <img src="https://img.shields.io/badge/python-3.12.11-3776AB?logo=python&logoColor=white" alt="Python 3.12.11">
  <img src="https://img.shields.io/badge/flask-3.0.3-000000?logo=flask&logoColor=white" alt="Flask 3.0.3">
  <img src="https://img.shields.io/badge/deploy-Heroku-430098?logo=heroku&logoColor=white" alt="Deployed on Heroku">
  <img src="https://img.shields.io/badge/WCAG_2.2-AA-green" alt="WCAG 2.2 AA">
  <img src="https://img.shields.io/badge/languages-7-brightgreen" alt="7 languages">
</p>

<p align="center">
  <a href="https://www.easysensorkit.cbbiotec.vn/">Website</a> · <a href="https://www.easysensorkit.cbbiotec.vn/webapp">Open the app</a> · <a href="Rule.md">Rules</a> · <a href="easyokapi-knowledge">Architecture</a> · <a href="https://www.easysensorkit.cbbiotec.vn/terms">Terms</a> · <a href="https://www.easysensorkit.cbbiotec.vn/privacy">Privacy</a> · <a href="https://github.com/Promethees/microalbumin-Flask/tree/main">Desktop version</a>
</p>

**Use it — nothing to install:** <https://www.easysensorkit.cbbiotec.vn/webapp>

**Or run it locally:**

```bash
pyenv install 3.12.11 && pyenv local 3.12.11
pip install -r requirements.txt
gunicorn -k eventlet -w 1 main:app --bind 0.0.0.0:5000
# Open http://localhost:5000
```

> This is the `online` branch — the hosted web application, and the account, download
> and licence service the desktop app talks to. The desktop app that reads the
> colorimeter over USB lives on the
> [`main` branch](https://github.com/Promethees/microalbumin-Flask/tree/main).

---

## The problem

An open colorimeter is cheap to build, but turning its readings into a concentration is
not. Somebody has to pick the right part of the reaction curve, fit a standard curve
against known concentrations, and apply that curve to every new sample — usually by hand,
in a spreadsheet, on whichever computer has the right file.

Easy OKAPI Web does that chain in a browser tab. Upload the CSV the device produced, and
the app computes the kinetics, fits the curve on the server side, and turns the next
measurement into a concentration. Sign in and your files follow you; connect Google Drive
and they sync there too.

```
YOU (any browser)                     DESKTOP APP (main branch)
/        landing page                 activation, licence check,
/webapp  the application                updates, AI proxy
       |                                     |
     Flask + Flask-SocketIO (eventlet) on Heroku
       |              |              |               |
   math_ops.py    per-user files   accounts +      Groq
   (5 fit models) Redis + Firebase licences (SQL)  (AI assistant)
                  + Google Drive
```

---

## Features

| | |
|---|---|
| **Four modes** | `kinetics` · `point` · `calibrate` · `report`, selectable from the sidebar. |
| **File management** | Upload, edit, delete, copy and merge `.csv` data files and `.json` calibration files in your browser session. Stored per user; persists across sessions for registered users. |
| **Data display** | Absorbance vs. time with **Full Display** annotations (max-rate window, linear progression, saturation), **Display Range** zoom and a **Window Size** for the sliding-window regression. |
| **Multiple sources** | Each channel in its own chart. **Split by Sources**, **Filter by source count**, and **Normalize** to subtract each source's baseline. |
| **Kinetics analysis** | **Max Rate** (highest ΔAbs/s by sliding-window regression), **Slope**, **Sat** (plateau), **Time To Sat**. |
| **Calibration** | Linear · Polynomial · Logarithmic · Exponential · Michaelis-Menten, with an R² threshold. Fit against any kinetics quantity or a time point. |
| **Concentration derivation** | Load a saved standard-curve JSON and measured values convert to concentrations automatically. |
| **Export** | Analysis to CSV, coefficients to JSON, or the current snapshot into a named report subject. |
| **Reports** | Organise snapshots into subjects; reorder, rename, copy, merge. Output as a printable HTML report or an Excel workbook with embedded charts. |
| **Google Drive** | Sync session files (CSV + JSON) to a Drive folder. Push, pull, or auto-sync on page close. |
| **AI assistant** | Groq-backed chat widget. Answers questions about your data and coefficients, or launches an interactive spotlight guide. |
| **Keyboard shortcuts** | Alt (⌥ on a Mac) + a key for the main actions; `?` opens the full list. |
| **7 languages** | English, Tiếng Việt, 中文 (简体), Français, 日本語, Русский, 한국어. |
| **Accounts + sign-in** | Email + password, or Google / GitHub OAuth. Email verification, password reset, account deletion. |
| **Desktop distribution** | Token-gated installer downloads, hardware-locked activation, licence check / release, and a Revoke + Ban kill-switch. |
| **Community** | Reviews and a citation block on the landing page; a review form inside the app. |

Supported data formats:
[`Kinetics JSON`](json/exp_kinetics.json) ·
[`Points JSON`](json/exp_point.json) ·
[`Single Source CSV`](csv/single.csv) ·
[`Multiple Source CSV`](csv/multi.csv)

---

## Quickstart

### Use it

Open <https://www.easysensorkit.cbbiotec.vn/webapp>. No account is needed to analyse a
file; sign up to keep files across sessions and to download the desktop app.

### Run it locally

```bash
pyenv install 3.12.11 && pyenv local 3.12.11   # or ./setup-install-pyenv.command
pip install -r requirements.txt
gunicorn -k eventlet -w 1 main:app --bind 0.0.0.0:5000
# Open http://localhost:5000
```

Without `DATABASE_URL` the account store falls back to a local SQLite file
(`accounts.db`), which is fine for development.

### Pages

| Path | Page | Template |
|---|---|---|
| `/` | Product landing page — what Easy OKAPI is, how to get it, how to cite it | `templates/landing.html` + `static/landing.css` |
| `/webapp` | The application itself (all four modes, files, charts, reports) | `templates/index.html` |
| `/terms`, `/privacy` | Terms of Service and Privacy Notice | `templates/terms.html`, `templates/privacy.html` |
| `/accessibility` | Accessibility conformance statement | `templates/accessibility.html` |
| `/contact` | Contact form | `templates/contact.html` |

The landing page opens no session storage and does not refresh the account idle-timeout
stamp, so a visitor who never enters the app costs nothing.

The two main pages do not duplicate each other. Everything product-facing lives on `/`
only: the reviews, the citation block (`testimonials.json`, `publications.json`, both
read through `src/community.py`), the intro video, and the installer download buttons.
`/webapp` keeps what you need while working — account controls and the download token
in the left column, and a page-bottom community strip holding the review submission form
plus links to `/#reviews` and `/#cite`.

---

## Deploy (Heroku)

```bash
heroku login

# Buildpacks — only needed once
heroku buildpacks:clear -a easysensor-kit
heroku buildpacks:add heroku/nodejs -a easysensor-kit   # automated obfuscation
heroku buildpacks:add heroku/python -a easysensor-kit   # the Flask app

# Deploy: push the online branch to Heroku's main
git push heroku online:main
```

The `heroku-postbuild` script in `package.json` runs the JS/CSS obfuscation on every
deployment, so `npm run build` is not needed locally.

> [!NOTE]
> **Local obfuscation** (testing, other platforms): install Node.js, run `npm install`,
> then `npm run build` to generate the `.min` files in `static/dist/`. To refresh
> `package.json` from scratch:
> `npm init -y && npm pkg set scripts.build="node build.js" scripts.start="gunicorn main:app" && npm install --save-dev javascript-obfuscator terser clean-css`

### Environment variables

Set with `heroku config:set VAR=value -a easysensor-kit`.

| Variable | Required | Description |
|---|---|---|
| `SECRET_KEY` | Yes | Flask session encryption key |
| `DATABASE_URL` | Yes | PostgreSQL URL (set by the Heroku Postgres add-on); SQLite fallback locally |
| `APP_BASE_URL` | Yes | Public URL, e.g. `https://www.easysensorkit.cbbiotec.vn` |
| `GROQ_API_KEY` | Yes | Groq API key for the AI assistant (`AI_MODEL` overrides the model) |
| `SMTP_HOST` / `SMTP_PORT` | No | SMTP server (defaults `smtp.gmail.com` / `587`) |
| `SMTP_USER` / `SMTP_PASS` | Yes | Sender address and app password |
| `GOOGLE_ENCRYPTION_KEY` | Yes | Decrypts `credentials.enc` for Google Drive |
| `GOOGLE_REDIRECT_URI` | Yes | Drive OAuth callback, e.g. `https://www.easysensorkit.cbbiotec.vn/auth/google/callback` |
| `GOOGLE_OAUTH_CLIENT_ID` / `_SECRET` | For Google sign-in | Google OAuth app |
| `GITHUB_OAUTH_CLIENT_ID` / `_SECRET` | For GitHub sign-in | GitHub OAuth app |
| `GITHUB_PAT` | Yes | Personal access token for proxying the source release |
| `ACTIVATION_PRIVATE_KEY` | Yes | RS256 signing key for desktop activation tokens (full PEM armour) |
| `ADMIN_API_KEY` | Yes | Authenticates the admin console |
| `REDIS_URL` | No | Per-user session cache |
| `FIREBASE_CREDENTIALS_JSON` | No | Persistent per-user file store |

### Account system

Accounts live in the SQL database (`DATABASE_URL`). An account is needed to download the
desktop app.

| Flow | URL | Notes |
|---|---|---|
| Sign up | `/account/signup` | Name, email, password (≥ 8 chars), or Google / GitHub. Sends a verification email. |
| Email verification | `/api/account/verify/<token>` | Link in the registration email; expires in 24 hours. |
| Log in | `/account/login` | Returns a 30-minute download token on success. |
| Forgot password | `/account/forgot-password` | Sends a reset link. |
| Reset password | `/account/reset-password/<token>` | Expires in 1 hour. |
| Delete account | Account settings in the app | Requires password confirmation; wipes all user data. |

- Email must be verified before a user can log in and download.
- Sessions persist for **30 days** (`PERMANENT_SESSION_LIFETIME`).
- Passwords are hashed with **bcrypt** — never stored in plaintext.
- `/api/download` requires a valid JWT download token.
- The desktop app calls `/api/license/check` and `/api/license/release`.

```bash
# List all registered users
heroku pg:psql --app easysensor-kit -c "SELECT * FROM users;"

# Check a specific user
heroku pg:psql --app easysensor-kit -c "SELECT id, email, name, is_verified, created_at, last_download FROM users WHERE email = 'user@example.com';"

# Manually verify a user (if the verification email was missed)
heroku pg:psql --app easysensor-kit -c "UPDATE users SET is_verified = TRUE WHERE email = 'user@example.com';"

# Count total registered users
heroku pg:psql --app easysensor-kit -c "SELECT COUNT(*) FROM users;"
```

> [!TIP]
> `heroku addons:info heroku-postgresql --app easysensor-kit` shows the database plan
> and connection status.

---

## How it compares

| | Easy OKAPI (web) | Easy OKAPI (desktop) | Spreadsheet by hand |
|---|---|---|---|
| **Install** | None — a browser tab | Installer + activation | None |
| **Reads the device live** | No — upload CSVs | USB serial, SSE live trace | Copy-paste |
| **Kinetics** | `maxRate`, slope, `Sat`, time to `Sat` | Same | Manual formulas |
| **Standard curve** | 5 models, server-side | Same 5 models | Trendline |
| **Concentration from a curve** | Automatic | Automatic, plus Quick calculator | Manual |
| **Where data lives** | Your account / Google Drive | Your disk | Wherever you saved it |
| **Works offline** | No | Yes | Yes |
| **Best for** | Analysing files anywhere | Lab bench with the device attached | One-off checks |

---

## Who this is for

**Researchers away from the bench** — Analyse yesterday's run from any computer, with
your files and curves already in your account.

**Teaching labs** — Students open a link, not an installer. The UI speaks their language
and the spotlight guide walks them through each mode.

**Desktop users** — Your account here is where the installer, the activation token and
the licence live.

---

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│  Easy OKAPI Web          Flask 3 · Python 3.12 · Heroku  │
│                                                          │
│  ┌────────────────────────────────────────────────────┐  │
│  │  Browser UI  (obfuscated + minified at deploy)     │  │
│  │  landing · webapp · account · legal pages          │  │
│  └────────────────────┬───────────────────────────────┘  │
│                       │  HTTP + Socket.IO                │
│  ┌────────────────────▼───────────────────────────────┐  │
│  │  Blueprints (src/routes/)                          │  │
│  │  file · data · math · ai · auth · oauth · account  │  │
│  │  community · contact                               │  │
│  └────────────────────┬───────────────────────────────┘  │
│                       │                                  │
│  ┌────────────────────▼───────────────────────────────┐  │
│  │  Core (src/)                                       │  │
│  │  math_ops · user_data · ai_assistant · rate_limit  │  │
│  └──────┬──────────────┬───────────────┬──────────────┘  │
│         │              │               │                 │
│   Redis + Firebase   SQL (accounts,   Groq · Google      │
│   (user files)       licences)        Drive · SMTP       │
└──────────────────────────────────────────────────────────┘
```

Read [`Rule.md`](Rule.md) before changing anything, and
[`easyokapi-knowledge/`](easyokapi-knowledge) for the file map and route table.

---

## Inspired by

- **[IORodeo Open Colorimeter](https://iorodeo.com/products/open-colorimeter)** — open
  hardware you can build and understand. Easy OKAPI is the analysis platform around it.

## License

Use of the hosted service is governed by the
[Terms of Service](https://www.easysensorkit.cbbiotec.vn/terms) and the
[Privacy Notice](https://www.easysensorkit.cbbiotec.vn/privacy).

Publisher: Center for Bioscience and Biotechnology (CBBiotec), University of Science,
VNU-HCM. For licensing questions, [get in touch](mailto:tqmthong@gmail.com).

## Contributors

<a href="https://github.com/Promethees"><img src="https://github.com/Promethees.png" width="50" alt="Promethees"></a>
