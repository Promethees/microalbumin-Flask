# Codebase & Functional Flow (Online Branch)

This file serves as the primary orientation for any AI agent or developer regarding the **Online** branch of the `microalbumin-Flask` project. **Before writing code, study the relationships and file structures documented here.**

## 1. Project Overview
The `online` branch contains the **Cloud Hosted Web Application** (Easy OKAPI).
It is a Flask-based web application deployed on online hosts (e.g., Heroku via `gunicorn`). Unlike the `main` branch, this version is decoupled from physical hardware (PyBadge). 

Instead of reading a local USB port, the application gets its data through:
1. Direct User File Uploads (`.csv` and `.json` standard curves).
2. Google Drive Integration (syncing sessions and folders).

The application provides a Web GUI for users to:
1. Browse their uploaded data or Google Drive synced `.csv` data (kept in an in-memory or pseudo-virtual database instead of the server's local file system).
2. Conduct analysis and generate Standard Curves (`kinetics`, `point`, `calibrate`).
3. View dynamically generated HTML dashboard plots using Socket.IO updates for live responsiveness across sessions.

### 2. Architecture & Relationships
```mermaid
graph TD
    UI[Frontend HTML/JS] -->|WebSockets / SocketIO| WS(Socket.IO Event Hub)
    UI -->|HTTP Requests| API(Flask API Endpoints)
    
    API --> Main[[main.py]]
    WS --> Main
    
    Main --> Extensions[[src/extensions.py]]
    Main --> Routes[[src/routes/]]
    
    Routes --> Auth[[auth_routes.py]]
    Routes --> File[[file_routes.py]]
    Routes --> Data[[data_routes.py]]
    Routes --> Math[[math_routes.py]]
    Routes --> AI[[ai_routes.py]]
    Routes --> Account[[account_routes.py]]
    
    Main --> UserData[[src/user_data.py]]
    Main --> DriveSvc[[src/google_drive_service.py]]
    Main --> FileMerge[[src/file_merge.py]]
    Main --> ExpData[[src/export_data.py]]
    Main --> AccountMod[[src/account.py]]
    Main --> FirebaseSvc[[src/firebase_service.py]]
    
    UserData -->|guests| Redis[(Redis / LRU Cache)]
    UserData -->|account users| Firebase[(Firebase Firestore)]
    AccountMod --> Postgres[(PostgreSQL)]
    DriveSvc --> GoogleCloud[(Google Drive API)]
    AI --> Groq[(Groq API)]
```

### 2.1 Backend (`main.py` — entry point)

The Flask app is refactored using **Blueprints** to ensure maintainability:

| Component | Blueprint / Module | Responsibility |
|---|---|---|
| Core | `main.py` | App initialization, SocketIO setup, Base routes (`/`, `/ping`) |
| Auth | `src/routes/auth_routes.py` | Google Drive OAuth2 flow and sync operations |
| Account | `src/routes/account_routes.py` | User registration, login, password reset, account deletion, download, **AI activation** |
| File Ops | `src/routes/file_routes.py` | CSV/JSON CRUD operations (Edit, Delete, Copy, Upload, Merge) |
| Data API | `src/routes/data_routes.py` | Data fetching, Header parsing, CSV/JSON metadata export; `export_data`/`export_cal_coefs` record the concentration unit + curve identity; `get_csv`/`get_json_cal` return `files_identity` for the CSV↔JSON match (Rule.md §2.11) |
| AI | `src/routes/ai_routes.py` | AI assistant: chat, settings, guides, **desktop proxy** (`/ai/*`) |
| Community | `src/routes/community_routes.py` | Curated reviews + publication reference (`/api/testimonials`, `/api/publications`) and the review submission relay (`POST /api/testimonials/submit` → email to admin, never published directly; Rule.md §2.13) |
| Extensions | `src/extensions.py` | Centralized SocketIO instance to avoid circular imports |

### 2.2 Backend Modules (`src/`)

| Module                                                   | Purpose                                                                                   |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [[src/user_data.py\|user_data.py]]                       | In-memory per-session storage (`USER_DATA` dict), session management, Drive state helpers |
| [[src/google_drive_service.py\|google_drive_service.py]] | OAuth 2.0 flow, Drive CRUD operations (folders, files), session-to-Drive sync             |
| `config.py`                                              | Configuration class (`Config`): secret keys, Google/AI API settings, PRODUCTION_MODE      |
| `export_data.py`                                         | CSV metadata parsing, header writing, export utilities with thread locks; `write_metadata`/`is_metadata_consistent` carry the `# ConcenUnit` (concentration unit) — see Rule.md §2.11 |
| [[src/export_cal_json.py\|export_cal_json.py]]           | Standard curve coefficient processing, JSON export for calibration data (the JSON also records its identity — `for_meas`/`meas_unit`/`concen_unit` — written by `export_cal_coefs`) |
| [[src/file_merge.py\|file_merge.py]]                     | Merging CSV contents from two files                                                       |
| `community.py`                                           | Curated community content: `get_testimonials()` / `get_publications()` read `testimonials.json` / `publications.json` (cached); `validate_submission()` + `send_testimonial_submission()` relay a visitor's review to the admin inbox — see Rule.md §2.13 |
| `rate_limit.py`                                          | Shared Flask-Limiter singleton + per-endpoint limit constants (AI, activation, signup, review submission) |
| `file_path.py`                                           | File path utilities; CSV schema (`parse_csv_metadata`/`detect_csv_schema`, incl. the point-mode Turn schemas + `timeseries_x_column`, Rule.md §2.12) + concentration-unit (`CONCEN_UNITS` ng/µL·nM·%, `get_concen_unit`) + in-memory identity builders `build_csv_identity_from_store`/`build_json_identity_from_store` (powering the table badge + CSV↔JSON match, Rule.md §2.11) |
| `get_next_filename.py`                                   | Auto-naming duplicates (e.g., `file_1.csv`, `file_2.csv`)                                 |
| `mode.py`                                                | Returns available measurement modes: `kinetics`, `point`, `calibrate`, `report`           |
| `quantity.py`                                            | Returns available quantity options for kinetics analysis                                  |
| `range.py`                                               | Returns display range input configuration                                                 |
| `math_ops.py`                                            | Server-side math: regression via `scipy.optimize.curve_fit` (linear, polynomial, log, exp, Michaelis-Menten); sliding-window kinetics quantities (maxRate, slope, saturation, time-to-sat) |
| `validators.py`                                          | `@validate_json` decorator for route input validation                                     |
| `account.py`                                             | `User` SQLAlchemy model (bcrypt passwords, verification/reset tokens); `run_migrations()` |
| `firebase_service.py`                                    | Firebase Firestore persistence via REST API (not gRPC/firebase-admin, avoids eventlet conflicts); async background saves via `threading.Thread` |
| `email_service.py`                                       | SMTP transactional emails: verification and password-reset messages                       |
| `ai_assistant.py`                                        | Groq API client; `chat_stream()` generator (6-iteration agentic loop with tools-off retry, stable error codes, truncation notice); guide keyword matching + launch gate (`_match_guide_detail` / `resolve_guide`, shared with main); greeting/OOS fast-paths (skipped for grounded desktop calls); report clarification flow (pending marker); proxy hardening (local-only tool refusal, grounded tool allow-list, server scope rule); multilingual system prompts (translated prose + one English rules block) |
| `ai_settings.py`                                         | Per-session AI settings via Flask session (enabled, preferred_languages, first_run_shown) |
| `download_service.py`                                    | JWT helpers: generate/validate download tokens (30 min) and activation tokens (permanent) |

### 2.3 Frontend (`static/script/` — 19 JS files)

| File | Responsibility |
|---|---|
| `tooltip.js` | Styled hover-hint component. Any `[data-hint="…"]` element shows a single `#okapi-tooltip` bubble appended to `<body>` (so it escapes `overflow:hidden` collapsibles), positioned above/below the target on hover or keyboard focus. Replaces native `title=` tooltips; styling lives in `style.css` (`#okapi-tooltip`, light/dark themed); loaded first in the script block |
| `short-hands.js` | DOM utility helpers (`$id`, `$text`, `$hidden`, `fetchJSON`, etc.) plus the screen-reader announcements: `announce()` (polite) and `announceAlert()` (assertive) write into the `#a11y-live-region` / `#a11y-alert-region` pair that ships in `index.html`; `$showText` announces every error it displays |
| `skeleton.js` | Loading placeholders for regions waiting on the server: `showSkeleton(target, {kind:'rows'\|'cover'\|'cards'})` / `hideSkeleton(target)`, 200 ms delay before anything paints, `aria-busy` on the host. Loaded in `<head>` with `i18n.js`. Used by the file/JSON tables, the chart and the report item list — NOT by blocking operations, which keep `#global-spinner`. See Rule.md §2.7 |
| `a11y.js` | Accessibility behaviours no single feature owns: names each chart `<canvas>` and builds the data table that carries the same numbers (`buildChartDataTable` / `toggleChartDataTable`, called from `generate-chart.js`, built only when opened); gives an overflowing panel a tab stop so it can be scrolled from the keyboard (`enhanceScrollableRegions`, re-run on DOM changes). Loaded in `<head>` with `i18n.js` and `skeleton.js`. See Rule.md §2.15 |
| `init.js` | Page initialization, event listeners, mode/filter setup, socket.io connection |
| `index.js` | `AppState` global state object, mode switching logic, directory updates, `checkServerStatus` |
| [[static/script/navigation.js\|navigation.js]] | File table population (CSV and JSON), directory browsing, `browseSavingLocation` |
| `data-handling.js` | File select/deselect/delete/copy/upload/download, data fetching, export logic |
| `data-display.js` | Chart rendering orchestration, multi-source handling, calibration routines, analysis formatting |
| `generate-chart.js` | Chart.js chart creation, dataset construction, annotations, scales |
| `calculate.js` | Math: regression (linear, polynomial, logarithmic, exponential, Michaelis-Menten), kinetics quantities, R² |
| `edit-file.js` | SweetAlert2-based file editor modal (CSV and JSON), column operations, JSON graphic UI |
| `drive-integration.js` | Google Drive OAuth UI, folder selection, sync/load operations, auto-sync on close |
| `user-guide.js` | Interactive step-by-step user guide with spotlight overlay; `UserGuide` class with `startWorkflow(id)` and `startCustomSteps(steps)` |
| `ai-chat.js` | Floating AI chat widget; language dropdown (`toggleLangMenu`/`setLang`); SSE consumer; dispatches `guide_action` events to `window.userGuide` |
| `shortcuts.js` | Keyboard shortcuts + the ⌨️ booklet (`#shortcuts-btn`, `?`): Alt+key on `event.code`, each action clicks its real control and is omitted when absent (shared verbatim with `main`). Off switch in the booklet, stored per browser. `window.OkapiShortcuts` — used by `/shortcuts` in the chat. Rule.md §2.16 |
| `report.js` | Report management UI: subject CRUD, item ordering, Excel/HTML export (`finalizeReportExcel`, `finalizeReport`) |
| `community.js` | Collapsible user-reviews banner (top of page, state in `localStorage`) + publication-reference interactions: `toggleReviewsBanner`, `openReviewForm` (submission dialog → `/api/testimonials/submit`), `copyCitation` |

### 2.4 Templates (`templates/`)

| File | Purpose |
|---|---|
| [[templates/index.html\|index.html]] | Main SPA template. Jinja2-rendered with server-side data. Contains all UI sections. |
| `login.html` | Account login page |
| `signup.html` | Account registration page |
| `forgot_password.html` | Forgot password page |
| `reset_password.html` | Password reset form (receives `token` + `valid` from server) |
| `verify_email.html` | Email verification result page (success/failure) |
| `callback.html` | Google Drive OAuth callback result page |
| `accessibility.html` | The published accessibility statement (WCAG 2.2 AA conformance claim, known limitations, installer clauses, feedback route). Extends `legal_base.html`, served by `main.py:accessibility`, versioned by `A11Y_VERSION` / `A11Y_EFFECTIVE`, localized like the other legal documents |
| `_a11y_head.html` | Focus ring, `.sr-only` and the reduced-motion opt-out for the account pages, which carry their own inline CSS and load neither `style.css` nor `landing.css`. Included last in their `<head>` |

---

## 2.5 Data Storage Layer (`src/user_data.py`)

All user data (CSV files, JSON calibrations, Drive state, reports) is held in a per-user dict. Storage tiers:

| Tier | Users | Implementation | TTL |
|---|---|---|---|
| Redis (`REDIS_URL`) | All | Primary; key `user:{uid}` | 24 h |
| Bounded LRU dict (`_BoundedDict`, max 100) | All | Fallback when Redis unavailable | Process lifetime |
| Firebase Firestore (REST) | Account users only | Persistent; field `working_data` (JSON string) | Permanent |
| PostgreSQL (SQLAlchemy) | Account users only | Account metadata only (no CSV/JSON data) | Permanent |

**User identity:**
- Guests: random UUID in `session['user_id']` → uid = UUID
- Logged-in: `session['account_user_id']` → uid = `account_{id}`

Account users' data loads from Firebase on cache miss and writes back asynchronously via a background thread on every save. Demo CSV/JSON files (`csv/multi.csv`, `csv/single.csv`, `json/exp_kinetics.json`, `json/exp_point.json`) are loaded only for guests with empty sessions — never for account users.

**User data dict top-level keys:** `csv`, `json` (`kinetics` / `point` sub-dicts), `metadata_cache`, `drive`, `report`, `reports`.

> **Note:** `firebase_service.py` uses `google-auth` + `requests` (not `firebase-admin` / gRPC) to stay compatible with eventlet's monkey-patched sockets and avoid cold-start hangs.

---

## 2.6 Account System (User Login & Registration)

The app includes a persistent account system backed by a **PostgreSQL** database (Heroku Postgres in production, SQLite locally). Users register to gain a time-limited download token for the Easy OKAPI desktop application.

### Data Model — `users` table (`src/account.py`)

| Column | Type | Notes |
|---|---|---|
| `id` | Integer PK | |
| `email` | String(255), unique | Lowercased on write |
| `name` | String(255) | Display name |
| `password_hash` | String(255) | bcrypt hash |
| `is_verified` | Boolean | Must be `TRUE` before login is allowed |
| `verification_token` | String(128) | Expires in 24 hours |
| `verification_expires` | DateTime | |
| `reset_token` | String(128) | Expires in 1 hour |
| `reset_expires` | DateTime | |
| `created_at` | DateTime | UTC |
| `last_download` | DateTime | Updated on each `/api/download` call |

### User Flows & Routes (`src/routes/account_routes.py`)

| Flow | Method | Route | Notes |
|---|---|---|---|
| Sign-up page | GET | `/account/signup` | Renders `signup.html` |
| Register | POST | `/api/account/register` | Creates user, sends verification email |
| Verify email | GET | `/api/account/verify/<token>` | Token expires in 24 h; sets `is_verified = TRUE` |
| Login page | GET | `/account/login` | Renders `login.html` |
| Login | POST | `/api/account/login` | Returns JWT download token (30 min); sets `account_user_id` in session |
| Forgot password | GET/POST | `/account/forgot-password`, `/api/account/forgot-password` | Sends reset email if account is verified |
| Reset password | GET | `/account/reset-password/<token>` | Renders reset form; token expires in 1 h |
| Reset password | POST | `/api/account/reset-password` | Updates password hash |
| Get token | POST | `/api/account/token` | Refreshes download token for logged-in user |
| **Activate AI** | POST | `/api/activate` | Exchanges a 30-min download token for a permanent activation token |
| Logout | POST | `/api/account/logout` | Clears session keys |
| Delete account | POST | `/api/account/delete` | Requires password; wipes Firebase data, Redis cache, DB row |
| Download | GET | `/api/download` | Validates JWT token; proxies GitHub release tarball to user |

### Admin kill-switch (shared-secret `X-Admin-Key`)

Machine-to-machine surface for the local admin tool (`offline` branch). All require the `X-Admin-Key` header (matched against `ADMIN_API_KEY`); unconfigured server → `503`.

| Action | Method | Path | Notes |
|---|---|---|---|
| List/search users | GET | `/api/admin/users?q=&limit=` | Each row carries `banned` + `revoked` flags |
| Lookup account | GET | `/api/admin/lookup?email=` | User (incl. `banned`/`banned_at`) + machine seats |
| Revoke license | POST | `/api/admin/revoke` | `{email, revoked}` → flips every **seat** (`LicenseMachine.revoked`); seat-level only |
| **Ban account** | POST | `/api/admin/ban` | `{email, banned}` → sets account-level `User.banned`; blocks **login, download, activation, and software usage on every machine** (even with zero seats); also mirrors the flag onto every seat; emails the user once on ban |

**Revoke vs Ban**: revoke disables a machine *seat* (license transfer / per-machine) but a revoked user can still sign in and re-download. Ban is account-wide and a strict superset — enforced wherever a `User` is resolved (`/api/account/login`, `/api/account/token`, `/api/activate`, `/api/download`, the idle-guard) and routed through `_machine_is_licensed()` so `/api/license/check` reports `revoked` and the desktop client's existing gate locks the app (no client change needed).

### Session Keys

When a user logs in, three keys are written to the Flask `session`:
- `account_user_id` — integer DB primary key
- `account_user_name` — display name
- `account_user_email` — email address

The `index` route checks `session['account_user_id']` to pass an `account_user` dict to the template.

### Email Service

Transactional emails are sent via SMTP (configured through `SMTP_*` env vars). Two templates are used:
- **Verification email** — sent on registration; links to `/api/account/verify/<token>`
- **Password reset email** — sent on forgot-password; links to `/account/reset-password/<token>`

### Useful Database Commands (Heroku)

```bash
# List all users
heroku pg:psql --app easysensor-kit -c "SELECT id, email, name, is_verified, created_at, last_download FROM users;"

# Check a specific user
heroku pg:psql --app easysensor-kit -c "SELECT * FROM users WHERE email = 'user@example.com';"

# Manually verify a user (e.g. when verification email was missed)
heroku pg:psql --app easysensor-kit -c "UPDATE users SET is_verified = TRUE WHERE email = 'user@example.com';"

# Count registered users
heroku pg:psql --app easysensor-kit -c "SELECT COUNT(*) FROM users;"

# Check database connection and plan info
heroku addons:info heroku-postgresql --app easysensor-kit
```

---

## 3. Build & Deployment Pipeline

### 3.1 Build Process (`npm run build` → `node build.js`)

The build script performs:
1. **Copy static assets** (images, fonts) to `static/dist/`
2. **Obfuscate + minify JS** using `javascript-obfuscator` + `terser` → output as `*.min.js` in `static/dist/`
3. **Minify CSS** using `clean-css` → output as `*.min.css` in `static/dist/`

> The obfuscator auto-detects reserved function names from HTML `onclick` attributes, `data-action` attributes, and inline `<script>` blocks to avoid breaking references.

### 3.2 Heroku Deployment

```bash
# Build is triggered automatically via heroku-postbuild
npm run build

# Deploy
git push heroku online:main
```

- [[Procfile]]: `web: gunicorn -k eventlet --workers 1 main:app`
- [[runtime.txt]]: `python-3.12.11`
- [[package.json]] includes `"heroku-postbuild": "npm run build"` to run obfuscation on deploy

### 3.3 Environment Variables Required

| Variable | Purpose |
|---|---|
| `SECRET_KEY` | Flask session encryption |
| `DATABASE_URL` | PostgreSQL URL (Heroku Postgres add-on sets this automatically) |
| `REDIS_URL` | Redis connection URL for session data caching (Heroku Redis add-on) |
| `FIREBASE_CREDENTIALS_JSON` | Service account JSON string for Firestore persistence (account users) |
| `GOOGLE_ENCRYPTION_KEY` | Decrypts `credentials.enc` for Google Drive OAuth |
| `GOOGLE_REDIRECT_URI` | OAuth callback URL (defaults to `http://localhost:5003/auth/google/callback`) |
| `GROQ_API_KEY` | Groq API key for the AI assistant |
| `SMTP_HOST` | SMTP server for sending emails (default: `smtp.gmail.com`) |
| `SMTP_PORT` | SMTP port (default: `587`) |
| `SMTP_USER` | Sender email address |
| `SMTP_PASS` | SMTP app password |
| `APP_BASE_URL` | Public URL used in verification/reset emails |
| `GITHUB_PAT` | GitHub Personal Access Token for proxying the release tarball |

---

## 4. Directory Structure (Online Branch)

```
microalbumin-Flask/
├── main.py                     # Flask app entry point + GitHub artifact download routes
├── Procfile                    # Heroku: gunicorn -k eventlet --workers 1 main:app
├── gunicorn.conf.py            # Gunicorn config (worker_exit hook calls firebase_service.shutdown)
├── runtime.txt                 # python-3.12.11
├── requirements.txt            # Python dependencies
├── package.json                # Node.js build config (heroku-postbuild: npm run build)
├── build.js                    # Obfuscation + minification build script
├── credentials.enc             # Encrypted Google OAuth credentials (Fernet)
├── guide_training.json         # English master guide definitions (57 guides)
├── guide_translations/         # Step description overlays by language
│   ├── vi.json
│   ├── zh.json
│   ├── fr.json
│   ├── ja.json
│   ├── ru.json
│   └── ko.json
├── easyokapi-knowledge/        # AI agent knowledge base
│   └── EASY OKAPI.md
├── src/
│   ├── config.py               # Config class: all env vars + PRODUCTION_MODE auto-detection
│   ├── extensions.py           # Centralized SocketIO instance (avoids circular imports)
│   ├── user_data.py            # Per-session data store: Redis + LRU + Firebase
│   ├── account.py              # User SQLAlchemy model (bcrypt, tokens, migrations)
│   ├── firebase_service.py     # Firestore REST persistence (no gRPC)
│   ├── email_service.py        # SMTP verification + reset emails
│   ├── download_service.py     # JWT download/activation token helpers
│   ├── google_drive_service.py # Google Drive OAuth + CRUD
│   ├── ai_assistant.py         # Groq chat_stream, guide matching, tool execution
│   ├── ai_settings.py          # Flask session-based AI settings
│   ├── math_ops.py             # scipy regression + sliding-window kinetics
│   ├── validators.py           # @validate_json decorator
│   ├── export_data.py          # CSV metadata parsing + export with thread locks
│   ├── export_cal_json.py      # Calibration JSON coefficient processing
│   ├── file_merge.py           # Multi-source CSV merge logic
│   ├── file_path.py            # Path utilities
│   ├── get_next_filename.py    # Auto-naming duplicates (file_1.csv, file_2.csv …)
│   ├── mode.py                 # 4 measurement modes: kinetics, point, calibrate, report
│   ├── quantity.py             # Quantity options for kinetics
│   ├── range.py                # Display range input config
│   └── routes/
│       ├── __init__.py
│       ├── auth_routes.py      # Google Drive OAuth + folder/sync ops
│       ├── file_routes.py      # CSV/JSON CRUD, merge, report management, Excel export
│       ├── data_routes.py      # Data fetching, export measurement + cal coefficients
│       ├── math_routes.py      # /calculate_coef_and_rsquared, /calculate_kinetics_quantities
│       ├── ai_routes.py        # /ai/chat, /ai/proxy/chat, /ai/guides, /ai/settings
│       └── account_routes.py   # Register/login/verify/reset/delete/download/activate
├── static/
│   ├── style.css               # Source CSS
│   ├── script/                 # Source JS (15 files)
│   │   ├── tooltip.js           # Styled [data-hint] hover tooltips
│   │   ├── skeleton.js          # showSkeleton/hideSkeleton loading placeholders
│   │   ├── short-hands.js
│   │   ├── init.js
│   │   ├── index.js            # AppState global singleton
│   │   ├── navigation.js
│   │   ├── data-handling.js
│   │   ├── data-display.js
│   │   ├── generate-chart.js
│   │   ├── calculate.js
│   │   ├── edit-file.js
│   │   ├── drive-integration.js
│   │   ├── user-guide.js       # UserGuide class with spotlight overlay
│   │   ├── ai-chat.js          # AI chat widget + SSE consumer
│   │   ├── shortcuts.js        # Alt+key shortcuts + ⌨️ booklet (§2.16)
│   │   ├── report.js           # Report subject/item management + Excel/HTML export
│   │   └── community.js       # Reviews banner + publication reference
│   └── dist/                   # Built/minified assets (auto-generated by npm run build)
├── templates/
│   ├── index.html              # Main SPA template (Jinja2)
│   ├── login.html
│   ├── signup.html
│   ├── forgot_password.html
│   ├── reset_password.html
│   ├── verify_email.html
│   └── callback.html           # Google Drive OAuth result
├── tests/                      # pytest test suite
├── csv/                        # Default sample CSV data (guests only)
├── json/                       # Default sample JSON calibration data (guests only)
└── images/                     # README screenshots
```

---

---

## 5. AI Proxy Architecture (Desktop → Heroku → Groq)

### 5.1 Purpose

The `GROQ_API_KEY` lives **only** on the Heroku server. Desktop app packages never contain it. A verified Easy OKAPI account holder exchanges a short-lived download token for a permanent activation token stored locally. Every AI request from the desktop is routed through Heroku, which validates the token against the database before calling Groq.

### 5.2 Token Lifecycle

```
User registers & verifies email
          │
          ▼
    POST /api/account/login
    ◄── { download_token }      ← JWT, 30-min TTL
    payload: { sub, email, purpose:"app_download", iat, exp }
          │
          │  (installer or in-app form)
          ▼
    POST /api/activate  { token: <download_token> }
          │  server validates expiry + DB lookup
    ◄── { status:"success", license_token }
    payload: same as above but exp STRIPPED — permanent
          │
          ▼
    Saved to  activation.json  on the user's local machine
```

**Key rules:**
- Download token: 30-minute expiry, validated with `validate_download_token()` (checks `exp`).
- Activation token: no expiry, re-signed with the same `SECRET_KEY`, validated with `validate_activation_token()` (`options={'verify_exp': False}`).
- Both tokens carry `purpose: "app_download"` — a wrong-purpose token is rejected even if the signature is valid.
- The activation token is **not stored on the server**; the server only keeps the DB row.

### 5.3 Chat Proxy Flow

```
Desktop app
  │
  │  POST /ai/proxy/chat
  │  body: { license_token, hwid, messages, language, ui_context, client_grounding? }
  │  (model is ignored; limiter keyed on the licence sub)
  ▼
Heroku  (src/routes/ai_routes.py  →  proxy_chat())
  │
  ├─ 1. validate_activation_token(license_token)
  │      → checks JWT signature + purpose field
  │      → raises InvalidTokenError → 401
  │
  ├─ 2. User.query.get(payload['sub'])
  │      → account missing or is_verified=False → 403
  │
  ├─ 3. messages filtered/capped (413), client_grounding capped at 16 KB (413),
  │      language validated
  │
  ├─ 4. Config.GROQ_API_KEY present?
  │      → missing → 503
  │
  └─ 5. ai_assistant.chat_stream(..., proxy_request=True)
         → local-only tools refused (not_available_via_proxy)
         → grounded + ui_context.pending: no server fast paths
         → streams SSE events back to desktop
         → each event: data: {"type":"chunk","content":"..."}\n\n
         → terminated with: data: [DONE]\n\n
```

The desktop's `proxy_chat_stream()` (`src/ai_assistant.py`) makes the HTTP POST with `stream=True`, iterates `iter_lines()`, and re-yields parsed event dicts. The SSE format is identical to the direct Groq path so the frontend renders both the same way.

### 5.4 Files Involved

| File | Branch | Role |
|---|---|---|
| `src/download_service.py` | online | `generate_download_token`, `validate_download_token`, `issue_activation_token`, `validate_activation_token` |
| `src/routes/account_routes.py` | online | `POST /api/activate` — exchanges download token for activation token |
| `src/routes/ai_routes.py` | online | `POST /ai/proxy/chat` — validates token + streams Groq response |
| `src/config.py` | online | `Config.GROQ_API_KEY`, `Config.AI_MODEL` |
| `src/activation.py` | main | Reads/writes `activation.json`; exposes `get_license_token()`, `AI_SERVICE_URL` |
| `src/routes/ai_routes.py` | main | `POST /ai/activate` (calls online `/api/activate`); `/ai/chat` dispatches proxy vs dev mode |
| `src/ai_assistant.py` | main | `proxy_chat_stream()` — HTTP client that calls `/ai/proxy/chat` and re-yields SSE |
| `activation.json` | main (runtime) | `{ "license_token": "..." }` — written on first activation, gitignored |

### 5.5 Access Mode Decision (`main` branch)

`_get_api_mode()` in `src/routes/ai_routes.py`:

```
activation.json  →  license_token present?
    YES  →  mode = "proxy"   (credential = license_token)
    NO   →  GROQ_API_KEY in .env?
                YES  →  mode = "dev"    (credential = api_key, dev machines only)
                NO   →  mode = None     (503 — AI not activated)
```

### 5.6 Security Properties

| Property | Mechanism |
|---|---|
| Key never shipped with app | `GROQ_API_KEY` is a Heroku config var; absent from all git branches |
| Signature tamper-proof | HS256 signed with `SECRET_KEY`; forged tokens fail `validate_activation_token` |
| Revocable per-user | DB lookup on every proxy request; deleting or unverifying the account blocks the next call |
| Token reuse across reinstalls | Activation token has no expiry; user pastes the same token after reinstalling |
| Dev override | `.env` `GROQ_API_KEY` bypasses activation — only works on developer machines |

---

## 6. Key Differences from `main` Branch (Summary)

| Aspect | `online` branch | `main` branch (expected) |
|---|---|---|
| Data storage | Redis (primary) + LRU in-memory (fallback) + Firebase (account users) | Local filesystem |
| Directory browsing | N/A (upload-based) | OS directory picker |
| HID logging | Disabled | Enabled (PyBadge USB) |
| Users | Multi-user with sessions | Single user |
| Google Drive | Integrated (OAuth 2.0) | Not needed |
| Static serving | From `static/dist/` (obfuscated) | From `static/` (source) |
| Build step | Required (`npm run build`) | Not required |
| Deployment | Heroku | Local machine |
| `static_folder` | `'static'` (dist files served from `static/dist/` path) | `'static'` |
| Shutdown endpoint | Not applicable | Present |
| `PRODUCTION_MODE` | `True` | `False` |
| AI backend | Direct Groq call (`chat_stream`) | Proxy to Heroku (`proxy_chat_stream`), falls back to direct if `GROQ_API_KEY` in `.env` |
| AI key location | `GROQ_API_KEY` Heroku config var | Never stored locally; accessed via activation token |
| AI activation | N/A — always direct | `POST /ai/activate` → exchanges download token → writes `activation.json` |
