<p align="center">
  <img src="static/okapi.png" alt="Easy OKAPI" width="200" />
</p>

<h1 align="center">Easy OKAPI</h1>

<p align="center">
  <strong>Open-colorimeter Kinetics Analysis Platform — the desktop app.</strong>
</p>

<p align="center">
  Read a PyBadge colorimeter over USB. Fit a standard curve. Get a concentration. Local, single-user, no cloud.
</p>

<p align="center">
  <a href="https://github.com/Promethees/microalbumin-Flask/actions/workflows/main.yml"><img src="https://github.com/Promethees/microalbumin-Flask/actions/workflows/main.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/latest-1.5.15-blue" alt="Latest release 1.5.15">
  <img src="https://img.shields.io/badge/python-3.12.11-3776AB?logo=python&logoColor=white" alt="Python 3.12.11">
  <img src="https://img.shields.io/badge/flask-3.0.3-000000?logo=flask&logoColor=white" alt="Flask 3.0.3">
  <img src="https://img.shields.io/badge/WCAG_2.2-AA-green" alt="WCAG 2.2 AA">
  <img src="https://img.shields.io/badge/languages-7-brightgreen" alt="7 languages">
  <a href="legal/EULA.md"><img src="https://img.shields.io/badge/license-EULA-lightgrey" alt="License: EULA"></a>
</p>

<p align="center">
  <a href="https://www.easysensorkit.cbbiotec.vn/">Download</a> · <a href="Rule.md">Rules</a> · <a href="easyokapi-knowledge/EASY%20OKAPI.md">Architecture</a> · <a href="docs/accessibility/INSTALLERS.md">Accessibility</a> · <a href="BUILD_MAC.md">Build</a> · <a href="legal/PRIVACY.md">Privacy</a> · <a href="https://github.com/Promethees/microalbumin-Flask/tree/online">Web version</a>
</p>

```bash
pyenv install 3.12.11 && pyenv local 3.12.11
pip install -r requirements.txt
python main.py
# Open http://easyokapi.com:5099
```

**Or install a build:** sign in at <https://www.easysensorkit.cbbiotec.vn/>, download the
installer for your platform, and paste your token when asked.

> This is the `main` branch — the desktop app. The hosted web application lives on the
> [`online` branch](https://github.com/Promethees/microalbumin-Flask/tree/online) and runs at
> <https://www.easysensorkit.cbbiotec.vn/>.

---

## The problem

An open colorimeter is cheap to build, but turning its readings into a concentration
is not. The raw stream is a column of numbers over a serial port. Somebody has to
capture it, pick the right part of the reaction curve, fit a standard curve against
known concentrations, and then apply that curve to every new sample — usually by hand,
in a spreadsheet, with a new chance to get it wrong each time.

Easy OKAPI does the whole chain in one place. Plug the PyBadge in, press Run, and the
reading lands as a CSV on disk. The same app computes the kinetics, fits the curve on
the server side, and turns the next measurement into a concentration. Files stay on
your machine; nothing needs an internet connection to run.

```
DEVICE                                YOU
PyBadge colorimeter                   Browser UI (charts, calibration,
  USB CDC serial, PING-probed           reports, virtual controller)
                                      Alt+key shortcuts, 7 languages
       |                                     |
     log_cdc_data.py  ──►  CSV files on disk (the data root)
       |                        |                   |
   SSE live stream        math_ops.py          report/<subject>/
   (session strip)        (5 fit models)       (HTML + Excel)
```

---

## Features

| | |
|---|---|
| **Four modes** | `kinetics` · `point` · `calibrate` · `report`. Each shows only the controls that apply to it. |
| **Live reading** | Capture from the PyBadge over USB serial (CDC). Timestamp or Turn axis, automatic or manual (**Measure now**) runs, Pause / Resume with a frozen device clock. |
| **Live session strip** | A chart-recorder trace of the run in progress, pushed over SSE rather than polled. |
| **Virtual controller** | The device's eight-button keypad on screen, each key labelled by what it does on the device's current screen. Sets channels, concentration and timing. |
| **Auto range** | The device picks its own gain and integration time against the blank (≤ 75 % full scale), re-blanks, and saves the result without restarting. |
| **Kinetics analysis** | `maxRate`, `Linear` slope, `Sat`, time to saturation — sliding-window regression with an R² threshold. |
| **Server-side calibration** | Linear · Polynomial · Logarithmic · Exponential · Michaelis-Menten, fitted in `math_ops.py`. Kinetics, point and Turn calibration. |
| **Export anywhere** | Calibration JSON, Excel with a native chart, or paste-ready Excel formulas. **Quick concentration** evaluates a saved curve at one value. |
| **Multiple sources** | Filter files by source count, plot them on a sequential colour ramp, export all sources or one. |
| **File management** | Browse, copy, move, rename, delete, merge and edit CSVs in place. Search on file *identity* — name, measurement, unit, concentration. |
| **Reports** | HTML reports organised by subject under `report/<subject>/`, with Excel export. |
| **AI assistant** | Groq-backed chat widget with an interactive spotlight user guide. |
| **Keyboard shortcuts** | Alt (⌥ on a Mac) + a key: 1–4 switch modes, R / X / P / M run, stop, pause and measure. `?` opens the full list. Can be switched off. |
| **7 languages** | English, Tiếng Việt, 中文, Français, 日本語, Русский, 한국어. |
| **Two interface styles** | `instrument` (default) and `classic`. |
| **Accessibility** | WCAG 2.2 Level AA — a published conformance claim. |
| **Auto-update** | In-app check and apply, no reinstall. |
| **Background music** | Optional radio / YouTube widget. Online only, off by default, metadata only. |

---

## Quickstart

Builds are distributed from <https://www.easysensorkit.cbbiotec.vn/>. Sign in, then
download the installer for your platform. Installation is token-gated; the token comes
from your account page, or email [Minh Thong](mailto:tqmthong@gmail.com).

> **Path constraint:** the install path must not contain special characters
> (e.g. Vietnamese diacritics `ạ ô ệ`). This bites on Windows in particular.

### macOS

Mount `EasyOKAPI_v<ver>.dmg` and drag the **EasyOKAPI folder** to `/Applications`
(the whole folder, not the bare `.app` — the app needs somewhere to put its code).
First launch runs the setup dialogs. To remove it, use `uninstall.command` from the DMG
or the install folder.

If Gatekeeper blocks the app, install from Terminal instead:

```bash
sudo bash /Applications/EasyOKAPI/EasyOKAPI.app/Contents/Resources/setup.sh <token>
```

### Windows

Run `EasyOKAPI_Setup_<ver>.exe`, paste your token when prompted, and launch from the
**Easy OKAPI** desktop icon. Uninstall with `Uninstall.exe` in the install folder, or
from Add/Remove Programs.

**No USB driver needed** — the PyBadge's CDC serial port is enumerated automatically by
Windows 10/11. No `libusbK`, no Zadig.

### Linux

```bash
./setup.sh --token <token>     # or --no-gui for a headless install
./uninstall.sh
```

`setup.sh` with no arguments opens a Tk window. Screen-reader users should prefer the
non-graphical route — see [`docs/accessibility/INSTALLERS.md`](docs/accessibility/INSTALLERS.md).

### From source (development)

```bash
pyenv install 3.12.11 && pyenv local 3.12.11
pip install -r requirements.txt -r requirements-dev.txt
python main.py                           # http://easyokapi.com:5099
pytest tests/ --ignore=venv
```

| Flag | Effect |
|---|---|
| `--port 5099` | Listen port (default 5099) |
| `--alias easyokapi.com` | Hostname alias |
| `--verbose` / `-v` | Show HTTP logs + backend prints |
| `--mem-monitor` | tracemalloc memory-growth tracking |
| `--no-browser` | Don't open a startup browser tab |

Per-platform helper scripts also exist for a scripted source install —
`setup-1-install-pyenv.command` → `setup-2-install-venv.command` → `setup-3-run.command`
on macOS, and `startwindow-1-git.bat` → `-2-pyenv` → `-3-python` → `-4-venv-run`
**one at a time, as Administrator** on Windows.

### Activation

Activation is **hardware-locked**: the licence binds to one machine, so copying an
install folder to another computer will not unlock it. The token is verified offline;
the app checks in with the licence service periodically and works through a grace
period when the network is down. Uninstalling releases the seat.

---

## A tour

### Reading from the device

Capture data sent by the PyBadge over USB serial. The host log is written to
`log/script_logs.txt`. Disabled in `calibrate` mode.

- **Timestamp or Turn axis.** Timestamp records elapsed seconds; **Record as Turns**
  records a 1,2,3… index instead — one row per point, which is what point-mode
  standards want.
- **Automatic or Manual run.** Automatic reads on an interval; Manual idles the device
  and records one Turn per **Measure now** press.
- **Pause / Resume** holds a run without ending it — the device freezes its session
  clock, so timestamps stay continuous and the timeout doesn't burn.

<div align="center"><img src="/images/logHID.png" width="600"></div>

### Virtual controller

The device's eight-button keypad, on screen — drawn as the board's own face, with each
key labelled by **what it does on the device's current screen**. Reads the device's
menu, concentration and timing screens, and can set active multiplexer channels.
Available only while no reading session is running (the serial port has exactly one
owner).

**Auto** (in *Sensor settings*) lets the device pick its own gain and integration time:
put the blank in the holder, press Auto, and the device chooses the most sensitive
setting that keeps the blank under 75% of full scale, then re-blanks. Needs firmware
with the `autorange` capability. The result is saved to the device's
`configuration.json` for you, without restarting it (App Settings → *Save auto-ranged
gain and integration time to the device*), and so is the range the device picks by
itself at power-on when its saved setting overflows.

### Browsing and file management

<div align="center"><img src="/images/browse.png" width="600"></div>
<div align="center"><img src="/images/fileselection.png" width="600"></div>

### Analysis and display

**Full Display** toggles `maxRate` (maximum reaction velocity), `Linear` (average speed
along the reaction stage) and `Sat` (value at saturation).

**Workbench layout** (App Settings → General → *Layout*): on a window at least 1200 × 680 px,
the controls and the chart sit side by side, each scrolling on its own, with the chart pinned at
the top so it stays in view while you start a run, press *Measure now* or change a parameter.
Drag the dividers to resize the side panel and the control panel, or hide either one with its
‹ button to give the chart the room. The default *Stacked* layout is unchanged, and smaller windows always use it.

### Calibration

Regression runs **server-side** in `src/math_ops.py`. In `calibrate` mode:

- **Kinetics calibration** fits against `maxRate`, `Linear` slope, `Sat`, or time to
  saturation.
- **Point calibration** fits against a chosen time point.
- **Turn calibration** treats each recorded Turn as one concentration standard.

<div align="center"><img src="/images/calKinetics.png" width="600"></div>
<div align="center"><img src="/images/calPoint.png" width="600"></div>
<div align="center"><img src="/images/exportC.png" width="600"></div>

### Multiple sources

<div align="center"><img src="/images/multi-meas-display.png" width="600"></div>
<div align="center"><img src="/images/exp-multi.png" width="600"></div>

---

## How it compares

| | Easy OKAPI (desktop) | Easy OKAPI (web) | Spreadsheet by hand |
|---|---|---|---|
| **Reads the device live** | USB serial, SSE live trace | No — upload CSVs | Copy-paste |
| **Kinetics** | `maxRate`, slope, `Sat`, time to `Sat` | Same | Manual formulas |
| **Standard curve** | 5 models, server-side | Same 5 models | Trendline |
| **Concentration from a curve** | Automatic, plus Quick calculator | Automatic | Manual |
| **Controls the device** | Virtual controller, auto range | No | No |
| **Works offline** | Yes | No | Yes |
| **Where data lives** | Your disk (relocatable data root) | Your account / Google Drive | Wherever you saved it |
| **Best for** | Lab bench with the device attached | Analysing files anywhere | One-off checks |

---

## Who this is for

**Bench scientists** — Run an assay, watch it live, and get a concentration without
leaving the app or opening a spreadsheet.

**Teaching labs** — A cheap open colorimeter plus a UI students can follow in their own
language, with a built-in spotlight guide and an AI assistant for "where is…" questions.

**Assay developers** — Compare five regression models on the same standards, export the
curve as JSON, Excel chart or paste-ready formula, and reuse it across sessions.

**Screen-reader and keyboard users** — WCAG 2.2 AA, chart data tables, accessible
installers, Alt+key shortcuts for every main action.

---

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│  Easy OKAPI                    Flask 3 · Python 3.12     │
│                                                          │
│  ┌────────────────────────────────────────────────────┐  │
│  │  Browser UI  (vanilla JS, no build step)           │  │
│  │  Chart.js · i18n · a11y · shortcuts · AI chat      │  │
│  └────────────────────┬───────────────────────────────┘  │
│                       │  HTTP + SSE                      │
│  ┌────────────────────▼───────────────────────────────┐  │
│  │  main.py — thin entry, registers 8 blueprints      │  │
│  │  core · file · report · hardware · math · ai ·     │  │
│  │  music · update                                    │  │
│  └────────────────────┬───────────────────────────────┘  │
│                       │                                  │
│  ┌────────────────────▼───────────────────────────────┐  │
│  │  Core (src/)                                       │  │
│  │  state · math_ops · live_stream · device_link ·    │  │
│  │  activation · update_service · data_root           │  │
│  └──────────┬─────────────────────────┬───────────────┘  │
│             │                         │                  │
│  ┌──────────▼──────────┐   ┌──────────▼───────────────┐  │
│  │  log_cdc_data.py    │   │  Data root (relocatable) │  │
│  │  subprocess, owns   │──►│  data/ json/ log/        │  │
│  │  the serial port    │   │  report/                 │  │
│  └──────────┬──────────┘   └──────────────────────────┘  │
└─────────────┼────────────────────────────────────────────┘
              │ USB CDC
        PyBadge colorimeter
```

### Repository layout

```
microalbumin-Flask/
├── main.py                  # Thin entry point — registers 8 blueprints, nothing else
├── log_cdc_data.py          # The host-side data logger (spawned as a subprocess)
├── src/
│   ├── state.py             # Global state singleton
│   ├── routes/              # All routes: core, file, report, hardware, math, ai, music, update
│   ├── math_ops.py          # Server-side regression (scipy/numpy)
│   ├── device_link.py       # Idle-time CDC control link (virtual controller)
│   ├── live_stream.py       # SSE tail of a live reading session
│   ├── ai_assistant.py      # Groq chat client + guide matcher
│   ├── activation.py        # Hardware-locked licence gate
│   └── update_service.py    # Auto-update: source overwrite or frozen binary swap
├── static/
│   ├── style.css            # Design tokens, then all UI styling
│   ├── fonts/               # Self-hosted IBM Plex — no Google Fonts request
│   └── script/              # Vanilla JS — no build step
├── templates/               # index.html + the standalone pages
├── ui_translations/         # UI catalogs, en.json is the baseline
├── guide_translations/      # User-guide step text per language
├── tests/                   # pytest suite
├── installer-mac/           # .dmg builders + SIGNING.md
├── installer-win/           # NSIS installers
├── installer-linux/         # setup.sh / uninstall.sh + tarball builders
├── tools/                   # package.py (PyInstaller freeze), gen_classic_style.py
├── legal/                   # EULA, Privacy Notice — rendered into the installers
└── docs/                    # publishing/ (code signing), accessibility/
```

User data (`data/`, `json/`, `log/`, `report/`) lives in a relocatable data root, not
necessarily beside the program — see `src/data_root.py`.

### Documentation

| Document | For |
|---|---|
| [`Rule.md`](Rule.md) | Hard constraints, coding rules, anti-patterns. Read before changing anything. |
| [`CLAUDE.md`](CLAUDE.md) | Orientation for AI coding agents |
| [`easyokapi-knowledge/EASY OKAPI.md`](easyokapi-knowledge/EASY%20OKAPI.md) | Architecture, file map, route table, data formats |
| [`ENCODE_BUILD_PLAN.md`](ENCODE_BUILD_PLAN.md) | The no-source frozen-binary build |
| [`BUILD_MAC.md`](BUILD_MAC.md) | Building the macOS DMGs |
| [`installer-mac/SIGNING.md`](installer-mac/SIGNING.md) | Codesigning + notarisation |
| [`docs/publishing/`](docs/publishing/) | Developer ID and Authenticode identity |
| [`docs/accessibility/INSTALLERS.md`](docs/accessibility/INSTALLERS.md) | Installing with assistive technology |

### Notes

- CSV `Timestamp` values are in **seconds**.
- The directory-picker API can only step to immediate parent/child directories at a
  time; type the path into the text box to jump.

---

## Inspired by

- **[IORodeo Open Colorimeter](https://iorodeo.com/products/open-colorimeter)** — open
  hardware you can build and understand. Easy OKAPI is the analysis platform around it.
- **Lab instrument software** — a chart-recorder trace, a session strip, a keypad on
  screen. The `instrument` interface style borrows the look of the bench, not of a website.

## License

Easy OKAPI is proprietary software licensed under the
[End User License Agreement](legal/EULA.md). Data handling is described in the
[Privacy Notice](legal/PRIVACY.md).

Publisher: Center for Bioscience and Biotechnology (CBBiotec), University of Science,
VNU-HCM. For licensing questions, [get in touch](mailto:tqmthong@gmail.com).

## Contributors

<a href="https://github.com/Promethees"><img src="https://github.com/Promethees.png" width="50" alt="Promethees"></a>
