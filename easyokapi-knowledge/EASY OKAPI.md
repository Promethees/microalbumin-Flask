# Codebase & Functional Flow (Main Branch)

This file serves as the primary orientation for any AI agent or developer regarding the **Main** branch of the `microalbumin-Flask` project. **Before writing code, study the relationships and file structures documented here.**

## 1. Project Overview
The `main` branch contains the **Local Desktop/Web Application** (Easy OKAPI) — version **1.5.1**.
It is a Flask-based web application meant to run locally on a user's machine (Windows or Mac). It communicates with a physical colorimeter device (powered by a PyBadge with CircuitPython) over a USB CDC serial connection (with an HID-keyboard fallback the device triggers via its Left button). 

The application provides a Web GUI (via Flask templates and vanilla JavaScript) for users to:
1. Log raw measurement data directly from the PyBadge into local `.csv` files.
2. Browse local directories to view recorded `.csv` data.
3. Conduct analysis and generate Standard Curves based on measurement modes (`kinetics`, `point`, `calibrate`).
4. Perform local file operations (copy, edit, delete `.csv` and `.json` standard curve files).
5. Generate, save, and manage HTML analysis reports organized by subject.

## 2. Architecture Overview

```mermaid
graph TD
    Device((PyBadge/Colorimeter)) -->|USB CDC serial| Logger[[log_cdc_data.py]]
    Device -. HID keyboard fallback Left-button: types into any text field .-> Editor[Text editor]
    Logger -->|Logs to CSV via Subprocess| FileSys[(Local Filesystem)]
    
    UI[Frontend HTML/JS] -->|AJAX HTTP| API(Flask Blueprints)
    
    API --> Main[[main.py]]
    
    Main --> CoreBP[[routes/core_routes.py]]
    Main --> FileBP[[routes/file_routes.py]]
    Main --> HardBP[[routes/hardware_routes.py]]
    Main --> MathBP[[routes/math_routes.py]]

    CoreBP --> State[[src/state.py]]
    FileBP --> State
    HardBP --> State
    MathBP --> MathOps[[src/math_ops.py]]

    FileBP --> FileSys
    CoreBP --> PathMgmt[[src/file_path.py]]
    HardBP --> Hardware[[src/send_command.py]]
    Hardware --> Device
    Main -->|Dispatches Subprocess| Logger
```

### 2.1 Backend (`main.py` — 417-line thin entry point)

`main.py` handles only: imports, startup progress reporting, CLI argument parsing, blueprint registration, browser launch, atexit cleanup, signal handlers, and `app.run()`.

**All routes live in Flask blueprints under `src/routes/`:**

| Blueprint | File | Routes | Frontend Consumer |
|---|---|---|---|
| `core_bp` | `core_routes.py` | `/ping`, `/clear_cache`, `/clear_logs`, `/`, `/shutdown`, `/browse`, `/browse_export`, `/get_data_folders`, `/get_json_cal`, `/get_report_subjects`, `/settings` (GET+POST), `/data_root` (GET+POST, POST = preview), `/data_root/restart` (POST, commit+relaunch), `/browse_dirs` (GET), `/event_log` (GET+POST), `/list_event_log_files` (GET), `/download_event_logs` (GET all / POST selected, max 5) | `index.js`, `navigation.js`, `report.js`, `init.js`, `event-tracker.js`, `bug-report.js` |
| `file_bp` | `file_routes.py` | `/get_json_content`, `/get_csv_headers`, `/api/current_output`, `/acquire_edit_lock`, `/refresh_edit_lock`, `/release_edit_lock`, `/edit_file`, `/delete_file`, `/copy_file`, `/create_data_folder`, `/create_csv_file`, `/merge_csv`, `/remove_columns`, `/get_num_sources`, `/get_data`, `/get_file_content`, `/export_data`, `/export_cal_coefs`, `/export_cal_excel_formula`, `/get_calibration_json_list`, `/delete_data_folder`, `/rename_data_folder`, `/move_file`, `/save_range_csv`, `/save_normalized_csv`, `/convert_timestamp_to_turn` | `navigation.js`, `data-handling.js`, `edit-file.js`, `data-display.js` |
| `report_bp` | `report_routes.py` | `/save_report`, `/export_to_report`, `/get_report_items`, `/delete_report_subject`, `/copy_report_subject`, `/rename_report_subject`, `/merge_report_subjects`, `/save_report_item_order`, `/delete_report_item`, `/export_report_excel` | `report.js`, `data-handling.js` |
| `hardware_bp` | `hardware_routes.py` | **Session:** `/run_script`, `/measure_point`, `/pause_reading`, `/resume_reading`, `/stream_session` (GET — SSE stream), `/check_status`, `/terminate_script`, `/get_logs`. **Virtual controller (CDC link, all 409 while a session runs):** `/device/state` (GET), `/device/button`, `/device/channels`, `/device/uvchannel` (GET+POST), `/device/menu` (GET+POST), `/device/concentration` (GET+POST), `/device/timing` (GET+POST), `/device/calibration` (GET+POST), `/device/disconnect`. **Persist to CIRCUITPY (`device_config.py`):** `/device/channels/save`, `/device/uvchannel/save`, `/device/calibration/save`, `/device/sensor-settings` (GET) + `/device/sensor-settings/save`, `/device/config/saved` (GET). **Auto range:** `/device/sensor-settings/auto` (POST — `AUTORANGE`, the device picks gain + itime on the holder's blank and re-blanks, then saves it in place when `device_autorange_autosave`), `/device/sensor-settings/save-boot-range` (POST — saves a power-on auto range, `STATE arboot=1`; both restart-free via `HOLDRELOAD:`; §2.35) | `cdc-logging.js`, `live-stream.js`, `device-control.js` |
| `math_bp` | `math_routes.py` | `/calculate_coef_and_rsquared`, `/calculate_kinetics_quantities`, `/calculate_kinetics_quantities_batch`, `/calculate_concentration` | `calculate.js`, `data-display.js` |
| `ai_bp` | `ai_routes.py` | `/ai/status`, `/ai/chat`, `/ai/settings` (GET+POST), `/ai/activate`, `/ai/guides`, `/ai/match`, `/ai/feedback` (POST), `/ai/feedback/stats` (GET), `/ai/feedback/reset` (POST), `/ai/feedback/export` (GET) | `ai-chat.js`, `init.js` |
| `update_bp` | `update_routes.py` | `/update/check` (GET), `/update/apply` (POST — SSE stream), `/update/finalize` (POST — shutdown for relaunch) | `init.js` |
| `music_bp` | `music_routes.py` | `/music/stations` (GET — catalogue + online verdict + saved queue/modes), `/music/resolve` (POST — parse+name a pasted YouTube link), `/music/queue` (GET, POST — replace wholesale), `/music/queue/add` (POST — resolve + append) | `music.js`, `init.js` |
| `devtools_bp` **(dev only)** | `devtools/routes.py` — **not** under `src/routes/` | `/__dev/monitor` + `/__dev/monitor/` (GET — page), `/__dev/monitor/metrics` (GET — JSON snapshot), `/__dev/monitor/memory` (GET — memory-escalation series + trend; `?window=`/`?points=`), `/__dev/monitor/control` (POST — `reset` / `trace_on` / `trace_off` / `memory_clear`), `/__dev/monitor/assets/<file>` (GET). **All 404 unless `--monitor` attached the monitor**; never registered otherwise, and absent from every shipped build | `devtools/static/monitor.js` |

**Cross-tab edit lock** (`file_routes.py` `_edit_locks` registry + `acquire`/`refresh`/`release_edit_lock`): a file opened in the editor of one browser tab is locked from being edited in any other tab. The registry is an in-memory `{abs_path → {token, ts}}` map guarded by a `threading.Lock` (all tabs share one Flask process). `edit-file.js` acquires the lock before loading a file's content (a 423 shows "being edited in another tab"), heartbeats every 30 s to keep it fresh, and releases it when the modal closes or on `beforeunload` (via `navigator.sendBeacon`). A tab that dies without releasing lets the lock go stale after `_EDIT_LOCK_TTL` (120 s). `edit_file` enforces the lock server-side too: a save carries the holder's `edit_token` and is refused (423) if another tab holds the lock. This is separate from the per-write `FileLock` in `edit_file`, which only guards the atomicity of a single save.

* **Filesystem-based data storage**: All CSV and JSON files are read/written to the local filesystem.
* **Auto-browser launch**: `browser_mgt.py` opens the default browser on server init — suppressed by `--no-browser` (set on restart relaunches so a second tab doesn't steal the one-shot reset-display marker).
* **Single-user process**: No isolation, no sessions, straight port serving.
* **Startup progress reporter**: Writes `pct label\n` lines to `/tmp/easyokapi_progress.pipe` (Mac) or `%TEMP%\easyokapi_progress.txt` (Windows) for launch-script progress bars.
* **CLI flags**: `--port` (default 5099), `--alias` (default `easyokapi.com`), `--verbose` / `-v`, `--mem-monitor`, `--no-browser` (skip the startup browser tab; auto-applied by restart relaunches), `--monitor` (**developer only** — attach the live performance monitor from the top-level `devtools/` package at `/__dev/monitor`; the import sits inside the flag, a missing `devtools/` is a warning not a failure, and `attach_monitor()` refuses a frozen build. See Rule.md §2.38 and `devtools/README.md`).

### 2.2 Backend Modules (`src/`)

| Module | Purpose |
|---|---|
| `state.py` | **Global state singleton**: `process`, `monitor_thread`, `args`, `script_dir`, `default_data_root` (where the `.dataroot` pointer lives — see `data_root.py`), `log_file`, `json_root_path`, `report_root_path`, `os_name`, `delimiter`, `PRODUCTION_MODE`, `IS_FROZEN`. Also `mark_reset_display_pending()` / `consume_reset_display_pending()` — a one-shot sentinel (`_RESET_DISPLAY_MARKER`, in `default_data_root` so it survives a relocation restart) set before a restart and consumed on the next index render so the app comes up in the default display (kinetics mode, fresh UI state) — see Rule.md §2.20 |
| `i18n.py` | UI localization: `load_catalog(lang)` (English baseline `ui_translations/en.json` overlaid by `<lang>.json`, missing keys fall back to English; cached, best-effort), `normalize_lang(lang)`, `SUPPORTED_UI_LANGUAGES` (from `user_settings.SUPPORTED_LANGUAGES`). Catalogs resolved from `state.bundle_dir` (with `_search_dirs()` also checking the executable's folder and `state.script_dir` — recovery for frozen builds ≤ v1.5.1 that shipped without the catalogs; `ui_translations` is now in `easyokapi.spec` `datas`). Drives the `ui_language` user setting + the `index()` `UI_STRINGS` injection — see Rule.md §2.22 |
| `validators.py` | `@validate_json(schema)` decorator — validates and coerces JSON request payloads; injects `validated_data` kwarg into route handlers |
| `security.py` | `init_request_guard(app)` — one `before_request` guard (registered first, in `main.py`) that protects state-changing methods (POST/PUT/PATCH/DELETE) against **CSRF** and **DNS rebinding** on this token-less localhost app. Requires the `Host` the browser addressed to be a known hostname (loopback + the `--alias`, default `easyokapi.com`) and, when present, the `Origin` (else `Referer`) to match — by hostname only, so the port/scheme and the Flask test client's `localhost` all work. See Rule.md §2.24 |
| `math_ops.py` | Server-side regression: `calculate_coef_and_rsquared`, `calculate_kinetics_quantities`, `map_duplicates`, `get_rsquared_threshold`, `evaluate_curve` (evaluate a fitted curve at a single `x` → concentration; powers `/calculate_concentration` and the quick-concentration calculator) — uses `scipy.optimize.curve_fit` and `numpy` |
| `file_path.py` | Data-folder constants and helpers: `DATA_ROOT`, `validate_in_data_root(path)`, `validate_in_allowed_roots(path)` (confines a client-supplied path to the data **or** report **or** calibration-JSON root — `os.path.abspath` resolves `..` first, so both traversal and a bare absolute path outside every root return `None`; used by the file read/edit/delete/copy routes instead of a weak `'..' in normpath` check, which an absolute path like `/etc/passwd` slips through), `validate_in_json_root(path)`, `get_data_subfolders()`, `is_multi_value_timeseries_csv_header()`, `RESERVED_ARCHIVE_FOLDER` (`"root"`) + `is_reserved_data_folder_name(name)` (the `data/root/` archive staging folder is reserved — see Rule.md §2.16). CSV schema utilities: `parse_csv_metadata(lines)` (canonical `# Key: Value` parser), `detect_csv_schema(header_line)` (returns `CSV_SCHEMA_TIMESERIES / TIMESERIES_TURN / KINETICS_CAL / POINT_CAL / POINT_CAL_TURN` — the last is `Concentration,Value`, the turn-based point calibration table with each Turn a standard and no TimePoint, Rule §2.27), `is_multi_value_turn_csv_header()` + `timeseries_x_column(header)` (`'Turn'`/`'Timestamp'`/`None`). A `Turn,Value:1[..]` file is the point-mode variant whose X column is a 1,2,3… turn index (no Timestamp column); `file.get_dynamic_data()` renames the `Turn` key → `Timestamp` on read and returns `x_axis:'turn'` so the `"Timestamp"`-keyed pipeline is untouched (Rule.md §2.27). Concentration-unit: `CONCEN_UNITS` (`ng/µL`, `nM`), `DEFAULT_CONCEN_UNIT` (`ng/µL`), `get_concen_unit(meta)` (default when `# ConcenUnit` absent — see Rule.md §2.10). No mutable state. |
| `file.py` | File operations: `get_file_list` (glob), `build_meta` (stat arbitrary names — files *or* report-subject directories — into a `{mtime, display}` map; `display` rendered via the `time_format` key → `TIME_TAG_FORMATS`), `get_file_meta` (glob files → `build_meta`; powers the Modified-date column on the File Selection + calibration-JSON tables), `sort_file_names` (order names by `name_asc`/`name_desc`/`date_asc`/`date_desc`), `_read_csv_raw` (shared CSV reader: returns meta lines + headers + rows), `get_dynamic_data` (parse CSV/JSON from disk), `merge_csv_files`, `replace_empty`, `ensure_concen_unit_in_dir` (back-fill a `# ConcenUnit: ng/µL` line into recognized legacy CSVs lacking it — idempotent, best-effort; called by `/browse` when a data folder is selected, see Rule.md §2.10), `build_csv_identity` / `build_json_identity` (per-file `{measurement, unit, concen_unit, axis}` identity maps powering the table identity badge + the CSV↔JSON pairing match — `axis` is `turn`/`time`/`None` and blocks pairing a Turn data file with a time-series calibration, Rule §2.27; surfaced as `files_identity` on `/browse` + `/get_json_cal` and `FILE_IDENTITY`/`CAL_JSON_IDENTITY` on the index; `"NONE"`/blank normalized to a wildcard), `ensure_cal_units_in_dir` (back-fill missing `meas_unit`=`"NONE"` / `concen_unit`=`ng/µL` into legacy calibration JSONs on `/get_json_cal` — idempotent, the JSON analogue of `ensure_concen_unit_in_dir`) |
| `file_operations.py` | `remove_csv_columns` — removes columns from CSV files on disk, renumbers `Value:` columns |
| `measure.py` | `sort_csv_file` — sorts calibration CSV data on disk by concentration |
| `browser_mgt.py` | `open_browser`, `close_port`, `cleanup`, `ensure_host_mapping` — browser/process lifecycle |
| `script_monitor.py` | `check_log_for_errors` — scans `log/script_logs.txt` for PyBadge errors |
| `send_command.py` | `connect_to_device` (find the PyBadge CDC **data** port by `PING`-probing every vid/pid candidate — the console port is indistinguishable by USB metadata), `send_command_and_wait_ack` (serial protocol; skips non-ACK noise, drains + stops the device between retries), `LineReader` (buffered line assembly — mandatory at the short `PORT_TIMEOUT`, since `readline()` would return fragments) |
| `ai_assistant.py` | Groq chat (`_groq_chat_stream` token streaming, `chat_stream`), MCP tool engine, multilingual system prompts, `proxy_chat_stream()` for desktop proxy mode, `deterministic_events()` (shared no-LLM greeting/out-of-scope/report-clarify turns applied to both paths; the report clarify turn emits a `{"type":"pending","pending":"report_type"}` marker the frontend echoes back in `ui_context`); guide matcher + launch gate (`_match_guide_detail` / `resolve_guide`, scoring shared verbatim with `online`); `_proxy_system_prompt` / `_proxy_tools` (proxy grounding generated from `_PROXY_TOOL_NAMES`, ending with a `[Local context: …]` snapshot); `_custom_step_whitelist` for LLM-written guide steps |
| `ai_feedback.py` | Answer 👍/👎: append-only `ai_feedback.jsonl` log + learned per-guide matcher weights (`ai_guide_weights.json`); `record_feedback()`, `learned_bonus()`/`learned_terms()` consumed by `_match_guide_example`; `is_enabled()` (opt-out), `stats()`, `clear()` (reset), `file_paths()` (export). LLM answers logged only |
| `user_settings.py` | Load/save `user_settings.json`; owns `SUPPORTED_LANGUAGES` (the seven UI/AI-chat languages, source of truth for `i18n.py` + `routes/ai_routes.py`); user UI preferences: `theme`, `ui_language` (interface language, one of `en`/`vi`/`zh`/`fr`/`ja`/`ru`/`ko`, default `en`; App Settings → General — drives `i18n.load_catalog` for the page, see Rule.md §2.22), `time_tag_format` (date/time tag format for file modified-date tags: `iso`/`iso_sec`/`us`/`eu`/`date_only`, default `iso`; App Settings → General), `default_mode`, `default_window_size`, `default_subfolder`, `file_sort_order` (default File Selection sort: `name_asc`/`name_desc`/`date_asc`/`date_desc`, default `date_desc`), `default_concentration_unit` (unit selected for new calibration exports: `ng/µL`/`nM`, default `ng/µL`; the legacy back-fill always uses `ng/µL` regardless — see Rule.md §2.10), `event_log_retention_days`, `merge_directory_picker` (opt-in folder-browser step for the merge dialog; the accordion lists the data root itself plus subfolders, with a global Select all / Deselect all toggle and a per-folder "Select all in this folder" checkbox), `disable_popups` (suppress confirmation/alert popups; lives in App Settings → General, mirrored onto the hidden `#no-swal-checkbox`), `y_axis_scale_mode` (chart vertical-axis scale: `auto` fits to data, `custom` pins a fixed range, default `auto`; App Settings → Data Display) + `y_axis_custom_min`/`y_axis_custom_max` (the fixed bounds used when `custom`, defaults `0.0`/`0.6`; `findYDimension` in `data-display.js` honours them verbatim), `ui_layout` (`stacked`/`workbench`, default `stacked`; closed choice, Rule.md §2.41) + the Workbench pane geometry `workbench_controls_width` (px 320–720, default 420), `workbench_rail_width` (px 200–480 or null), `workbench_rail_collapsed` / `workbench_controls_collapsed` (bools; sanitised on load), … |
| `data_root.py` | User-selectable data root (frozen builds, Rule.md §2.19): `get_info()` → `{current, default, is_custom}`, `set_data_root(parent)` → `(path, moved)` (copies the whole root into `<parent>/EasyOKAPI`, writes the pointer, then **moves** = removes the original **unless** it is the default, which is kept as a fallback), `reset_to_default()` → `(path, moved)`, plus dry-run previews `preview_data_root(parent)` / `preview_reset()` → `(target, moved)` that validate **without** touching the filesystem (the move is deferred until the user accepts the restart). The `.easyokapi_dataroot` pointer lives **beside** the default folder (`state._dataroot_pointer_path()`, i.e. in `<Documents>`/`<home>`) so it survives the default folder being deleted; resolution is in `state._read_dataroot_override()` (import-time, so a change needs an app restart). `POST /data_root` previews; `POST /data_root/restart` commits the move then relaunches in place via `update_service.restart_after_delay()` and serves `restarting.html`, which polls `/ping` and reloads the tab once the new instance is up. A data root inside `bundle_dir` (the EasyOKAPI program folder) is rejected. The folder is chosen via the `/browse_dirs` navigator. The Windows installer (`setup-frozen.nsi`) Data Folder page lets the user pick the location at install time, and the uninstaller reads the same pointer. |
| `event_logger.py` | Append/read user interaction events; logs go to `log/events/YYYY-MM-DD/HH-MM-SS.jsonl` (one file per app launch per day); `cleanup_old_logs()` keeps only the `event_log_retention_days` most recent date folders (today = day 1; 0 = keep forever); runs on index render and after `POST /settings` |
| `hwid.py` | Stable per-machine fingerprint `get_hwid()` (SHA-256 of an OS machine id); basis of the hardware lock. Recipe mirrored by the Windows installer PowerShell |
| `activation_pubkey.py` | Embedded RS256 public key (`ACTIVATION_PUBLIC_KEY_PEM`) for verifying permanent tokens offline |
| `activation.py` | Reads/writes `activation.json`; `get_license_token()`, `AI_SERVICE_URL`; `verify_token()` = RS256 signature + `hwid`-claim check; `is_activated()`/`needs_activation()` gate; `get_hwid()`; `_ALLOW_LEGACY_HS256` grandfather toggle |
| `update_service.py` | Auto-update: `check_for_update()` (calls `/api/version`, compares against the running `state.APP_VERSION`). `download_and_apply(progress_cb)` branches on `sys.frozen`: **source build** downloads a `.py` tarball via `/api/download`, overwrites files in place (preserving user data), `_install_requirements()`, then `restart_after_delay()` (Unix: `os.execv`; Windows: detached PowerShell relauncher that waits for the port to free, then relaunches hidden). **Frozen build** (no `.py` on disk) downloads the platform onedir bundle via `/api/download?platform=&kind=bundle`, stages + verifies it in app-data, and `apply_pending_swap_and_exit()` (driven by `/update/finalize`) spawns a detached PowerShell/`sh` helper that waits for the port, swaps the install dir (rollback on failure), and relaunches the new binary — no pip step. Windows PowerShell spawns resolve the absolute interpreter via `_powershell_exe()` (`%SystemRoot%\System32\…\powershell.exe`) so a stripped frozen `PATH` can't fail the spawn, and use `CREATE_NO_WINDOW \| CREATE_NEW_PROCESS_GROUP` (NOT `DETACHED_PROCESS`, which leaves the console-app `powershell.exe` with no console so it exits before running — see Rule.md §2.18); a handoff failure is logged to `log\update_swap.txt` by `update_routes._delayed_shutdown` rather than swallowed. The coordinator is spawned with `cwd=state.script_dir` (NOT the install dir — a running process holding `$live` as its cwd blocks the rename), and the elevated swap script sets `$ErrorActionPreference='Stop'` so a failed move rolls back instead of nesting the new build inside the old one — see Rule.md §2.18 |
| `export_data.py` | CSV metadata parsing, header writing, sort by concentration |
| `export_cal_json.py` | Standard curve coefficient processing, JSON export for calibration data. The exported JSON also records its **identity** — `for_meas` (Measurement), `meas_unit`, `concen_unit` — so a measurement CSV can be matched against it before deriving concentration (see Rule.md §2.10) |
| `excel_formula.py` | Build Excel formula strings from fitted standard-curve coefficients: `excel_formula(regress_algo, coef_dict, cell)` (one of the 5 models → a `quantity → concentration` formula, coefficients parenthesised so negatives stay valid) + `formulas_from_content(content, algo, cell)` (walk a `processJSONCoef` result into labelled per-source formulas). Consumed by `/export_cal_excel_formula` |
| `get_next_filename.py` | Auto-naming duplicates (e.g., `file_1.csv`) |
| `mode.py` | Returns available measurement modes: `kinetics`, `point`, `calibrate` |
| `quantity.py` | Returns available quantity options for kinetics analysis |
| `range.py` | Returns display range input configuration |
| `live_stream.py` | SSE tail of a live reading session — follows the log and the active CSV (path from `log/current_output.txt`) **by byte offset** and pushes `meta`/`rows`/`log`/`end` to `GET /stream_session`. Replaces a 500 ms full-file chart poll and a 2 s whole-log poll; both survive as the fallback, gated on `liveStreamCarrying()`. `/check_status` keeps sole ownership of *why* a run ended. Setting: `live_stream_enabled`. See Rule.md §2.31 |
| `device_link.py` | Idle-time CDC control link for the virtual controller — `STATE?` / `BTN:` / `CHANNELS:` / `MENU?` / `CONC?` / `TIMING?`. Opens the port **only while no reading session is running** (one owner, Rule.md §2.28/§2.29); every route answers 409 while `state.process` is alive. Holds the port between commands with a 30 s idle reaper. See Rule.md §2.35 |
| `device_config.py` | Reads and edits the colorimeter's `configuration.json` on its mounted CIRCUITPY drive — the host is the side that *can* write it, because CircuitPython mounts its own filesystem read-only. Writing restarts the device into the new calibration, so the routes allow it only while no session is in progress; it never writes a file it did not first recognise as a colorimeter's (`boot_out.txt`), and never rewrites more than the one key asked for |
| `sentinels.py` | The non-numeric tokens a value column can carry (`OVFL` saturated, `NONE` un-blanked, `INF`/`inf` fully attenuated). A row is validated whole, so an unrecognised token drops the healthy channels with it; and `float("INF")` does **not** raise — it poisons fits, JSON and Excel cells, so sentinels must never reach `float()` |
| `music.py` | Radio-station catalogue + cached TCP connectivity probe + YouTube link parsing (allow-listed hosts) and keyless oEmbed naming. **Metadata only — no audio passes through Flask.** See Rule.md §2.32 |
| `music_queue.py` | Persisted YouTube play queue (`music_queue.json`, in `state.script_dir`) — not `localStorage`, which a restart clears (Rule.md §2.20) |
| `routes/__init__.py` | Empty package marker |

### 2.3 Data Collection (`log_cdc_data.py` — the only host logger)
**CDC / USB serial:** `log_cdc_data.py` is spawned by `/run_script` and owns the single serial port for the whole session — it connects, sends `1`/`TIMEOUT:x`/`AXIS:time|turn`/`INTERVAL:x`, waits for ACKs (`AXIS` picks the first-column axis — `--axis`, default from the `cdc_axis` setting), then reads clean UTF-8 data lines on the same connection and writes the CSV (+ `log/current_output.txt`). No `sudo`/admin, no keycode decoding, no `hidapi`/`pyusb`/`libusbK`, cross-platform. On SIGINT/SIGTERM it sends `0` so the device leaves talking mode.

**Start-up notice:** `/run_script` returns as soon as the logger process survives 0.5 s — the device has not been reached yet. Port probing, the 3×5 s command handshake and the firmware settle all happen after that, silently, so `#reading-startup` shows a phase notice (*Looking for the colorimeter… → Device found. Starting the session… → Waiting for the first reading…*) with a live elapsed counter, driven off the logger's own log lines via `fetchLogs()`. If the run has not gone live within `reading_start_timeout_sec` (user setting, default 60 s, clamped 10–600) the client reports a timeout and stops the run. See **Rule.md §2.30**.

**Port selection + read cadence:** the board can expose **two** identical-looking CDC ports (console + data), so `connect_to_device()` probes each with `PING` and keeps whichever answers `ACK_PING`/`ERR_UNKNOWN`. The port timeout is 0.15 s so the manual-measure trigger is picked up promptly, and all reading goes through `LineReader` so the short timeout never yields a partial line. See **Rule.md §2.28**.

**Live session streaming (SSE):** while a run is in progress the browser holds `GET /stream_session` open and the server pushes what changed. `src/live_stream.py` tails the log (`state.log_file`) and the active CSV (path from `log/current_output.txt`) by byte offset, emitting `meta` (file identity + metadata/`num_sources`/`x_axis`, once per CSV when the header lands), `rows` (newly appended rows, normalised exactly as `file.get_dynamic_data` normalises them), `log` (appended log text) and `end`. `static/script/live-stream.js` accumulates rows and re-renders through the same `processResponse()` a full fetch uses, and calls `onNewDataPoint()` once per row — so manual point mode's **Measure now** re-arms when its row lands rather than up to 2 s later. This replaces the old 500 ms `/get_data` chart poll and 2 s `/get_logs` poll, which both still exist as the fallback: `index.js` runs them only while `liveStreamCarrying()` is false (no `EventSource`, stream not open, reconnect gap, or `live_stream_enabled: false`). `/check_status` keeps sole ownership of the run-end transition. See Rule §2.31.

**Manual (on-demand) point-mode capture:** with `--manual` (from `/run_script` `manual:true`, only offered in point mode with **Record as Turns** on; forces the turn axis) the start chunk inserts `MANUAL:1` (ACK `ACK_MANUAL`) between `AXIS:` and `INTERVAL:`, and the device idles instead of streaming — it emits one row per `MEASURE` command. Since the logger owns the port, `POST /measure_point` drops a `log/measure_trigger.txt` file that the logger's read loop consumes and forwards as `MEASURE`. No interval/timeout; the session ends on Stop. Scrolled away from the control panel, the manual run gets the same floating transport bar as an automatic one (`#measure-point-fab`: `READY`/`MEASURING` readout + Measure now + Stop) — see Rule §2.29. Firmware `serial_manager.py` is in lockstep (`session_manual`, `_emit_row`/`_emit_manual_row`). See Rule §2.27.

**Pause / Resume a live run:** an automatic capture can be held without ending it — `POST /pause_reading` / `POST /resume_reading` drop `log/control_trigger.txt` holding the desired state (`PAUSE`/`RESUME`), which the logger's read loop forwards to the device (ACK `ACK_PAUSE`/`ACK_RESUME`). The device stops measuring and freezes its session clock, so timestamps stay continuous and the pause does not consume the timeout; the logger also drops any row that still arrives, which keeps the pause working against firmware predating the command (at the cost of a gap in Timestamp). Two UI entry points share the state: the inline **Pause reading** button on the reading-panel button line and the floating `#reading-control-fab` — a session transport bar (breathing dot + `RECORDING`/`PAUSED` readout, divider, Pause/Resume + Stop) shown when that line scrolls out of view. Manual point-mode runs get **Measure now** instead — there is nothing to pause. See **Rule.md §2.29**.

**Virtual controller (the device's keypad, on screen):** `src/device_link.py` opens the CDC port itself — but **only while no reading session is running**, so the port still has exactly one owner (§2.28/§2.29). `GET /device/state` sends `STATE?` and parses the firmware's one-line `key=value;` snapshot (mode, measurement, units, live values, blank state, session state, per-sensor gain/integration time, menu position, the message screen's header when one is up (`msg`), concentration, timing settings, battery voltage `bat`, charge `batpct` (0-100) and low-battery flag `batlow` (all computed on the device — Rule.md §2.35), and a `caps` list); `POST /device/button` sends `BTN:<name>` (ACK `ACK_BTN`); `POST /device/channels` sends `CHANNELS:0,3` (ACK `ACK_CHANNELS`, refusal carries the reason); `GET /device/menu` sends `MENU?` and parses the `MENUITEMS a,b,c` reply (the device's menu — default measurements + its own calibration keys + Concentration/About/Settings, so the host cannot derive it), and `POST /device/menu` sends `MENU:<index>` (ACK `ACK_MENU`), which runs the firmware's own menu handler on that entry; `GET /device/concentration` sends `CONC?` (the unit list) and `POST /device/concentration` sends `CONC:<value>[,<unit>]` (ACK `ACK_CONC`, `null` value = Unknown), which sets the concentration screen *and* commits the value the way the keypad's save does; `GET`/`POST /device/timing` send `TIMING?` / `TIMING:<timeout>,<unit>,<interval>,<unit>` (ACK `ACK_TIMING`, `null` timeout = no timeout), the Settings screen's own pair; `GET /device/uvchannel` sends `UVCHAN?` and parses the `UVCHANNELS UVA,UVB,UVC` reply (the UV build's spectral channels, named by the device — `null` on firmware that predates the command), and `POST /device/uvchannel` sends `UVCHAN:<name>` (ACK `ACK_UVCHAN`), which points the AS7331 at one photodiode and moves the keypad's channel cycle with it. The four setters that touch a screen (`MENU:`, `CONC:`, `TIMING:`, `UVCHAN:`) are **queued by the firmware and applied from its main loop**, so the ACK precedes the work by ~0.17 s and `device_link` settles before re-reading state. All nine answer **409** while `state.process` is alive, and `/run_script` calls `device_link.link.close()` before spawning the logger. The link holds the port between commands (opening costs the settle + PING probe) with a daemon reaper that drops it after 30 s idle, and retries once on a fresh connection when a replugged device stops answering. `static/script/device-control.js` renders a collapsed-by-default panel — the board's own face, with the readout as the screen in the middle column, SELECT/`menu` and START/`blank` in the top corners, the d-pad down the left and A/`itime` + B/`gain` staggered down the right, each key carrying the PyBadge's silkscreen mark and labelled with **what it does on the device's current screen** (fixed-size keys; a label too long for the box scrolls through it on a loop and the hover hint carries the full text) — and polls only while expanded. Below the keypad sit two chip strips — **Active channels** (or, on the UV build, the **Spectral channel** picker) and the **Menu** bar (the device's entries; the open one and the keypad cursor are marked separately) — each a single row that scrolls sideways on a wide panel and stacks vertically on a narrow one. Where builds differ the firmware says so in `caps`: `channels` (selectable multiplexer channels, open-extra only), `selsensor` (Right picks the sensor gain/itime act on), `uvchannel` (Right steps the sensor's spectral channel), `uvchanset` (`UVCHAN?` / `UVCHAN:<name>` — the channel can also be picked outright, so the panel draws a selector instead of a readout), `senscfg` (`SENSCFG?` — the device names the `configuration.json` keys its gain and integration time live under, which differ on all four builds, so the panel can persist them without assembling a key name), `menu` (`MENU?` / `MENU:<index>`), `conc` (`CONC?` / `CONC:<value>[,<unit>]`), `timing` (`TIMING?` / `TIMING:`), `reblank` (Blank always takes a fresh blank instead of toggling, all four builds — older firmware lacks it and keeps the toggle label), `autorange` (`AUTORANGE` — the device picks its own gain and integration time on the holder's contents and re-blanks; the *Sensor settings* row shows **Auto** only with it), `holdreload` (`HOLDRELOAD:<s>` — auto-reload held off so a save to CIRCUITPY does not restart the board). A **Concentration** form and a **Settings** form (timeout + interval) appear below the menu bar while — and only while — the device is on the matching screen. Channel changes are runtime-only — CircuitPython cannot write its own filesystem, so a power cycle restores `configuration.json`. Firmware `serial_manager.py` + `button_handler.press()` are in lockstep on all four branches. `POST /device/disconnect` releases the port at once for the panel's connection switch. Settings: `device_control_enabled` (default on), `device_link_enabled` (default on), `device_state_poll_ms` (default 1500). See **Rule.md §2.35**.

**Background music (online-only):** `GET /music/stations` (`src/routes/music_routes.py`) returns the curated station catalogue from `src/music.py` plus an `online` verdict from a cached TCP probe (`is_online()`, 30 s cache, two hosts tried). `static/script/music.js` mounts a bottom-left 🎧 widget — station picker, play/stop, volume — whose `<audio>` element connects **straight to the broadcaster**; no audio passes through Flask. Stations are free, listener-supported, https streams (SomaFM, Radio Paradise). The widget mounts only when `music_enabled` is on *and* the browser and the probe both say online, unmounts on the `offline` event, and gives up on a station that has not produced audio within 12 s. Gated by `music_enabled` (default **off**, App Settings → Background Music); `music_station` / `music_volume` are remembered and saved through `/settings` debounced. A second source plays the user's own **YouTube** queue: links are pasted, not searched (search would need a Data API key whose 10,000-unit daily quota one shipped key could not survive), parsed and named server-side by `music.parse_youtube_ref()` + the keyless oEmbed endpoint, queued in `music_queue.json` (`src/music_queue.py` — server-side because a restart clears per-view `localStorage`, §2.20), and played by YouTube's IFrame player in a **visible** 200 px video pane as its terms require. Nothing extracts or caches the media. Repeat (`off`/`one`/`all`) and shuffle are applied by the widget over the queue. Spotify is deliberately absent: third-party playback there requires Premium plus OAuth, so it cannot be free. See **Rule.md §2.32** and §2.32.1.

**Zero-software fallback (HID keyboard):** triggered by the device's **Left button** only — the firmware "types" the CSV via keyboard emulation into whatever text field has focus (e.g. a text editor). There is no host-side HID capture script. The app's automated flow does not use HID.

Firmware transport switch: `open_colorimeter_firmware/src/serial_manager.py` — host-initiated sessions use `transport="cdc"` (`usb_cdc.data`), button-initiated use `transport="hid"`.

**Session-end sentinels (device → host):** a CDC session ends with one of two text lines the firmware streams and `log_cdc_data.py` parses (`_finish_session` logs them verbatim):
- `SESSION TIMEOUT` — the configured timeout elapsed.
- `SESSION STOPPED` — the user pressed the device's **Left button** mid-session (firmware emits it for `transport == "cdc" and not start_by_host`; the host's own `0`-command stop does not). Present on all firmware branches (`main`, `open-plus`, `open-uv`).

`script_monitor.check_log_for_end_reason()` maps the log to `'timeout'`/`'stopped'`, which `check_status` turns into a reason-aware completion message; `cdc-logging.js` (`fetchLogs` + `resetUIAfterCompletion`) shows "Session ended due to timeout." vs "Session stopped manually on the device.".

### 2.3.1 Visual design system (`static/style.css` + `static/fonts/`)

`style.css` opens with a **token block** that is the single source of colour, type, radius and elevation: `:root` carries the light-mode values and `body.dark` re-steps them for graphite (dark is designed, not inverted). Semantic tokens are `--bg / --panel / --well / --hairline / --hairline-soft / --ink / --ink-muted / --ink-dim`, `--accent / --accent-strong / --accent-wash`, the reserved status trio `--danger / --warn / --go`, the sequential `--ramp-1..10 / --ramp-blank`, the two radii `--r-flat` (0, data surfaces + fields) and `--r-press` (4px, pressables), and the three type roles `--font-ui / --font-mono / --font-label`. Legacy names (`--primary-gradient`, `--surface-light`, `--border-radius`, `--shadow-*`) are kept as aliases resolving to the tokens, so the whole 5000-line sheet inherits the palette; the "gradients" are flat fills.

The palette is derived from the **assay**, not from light: `--accent` is bromophenol blue, and the device has no selectable wavelength to colour-code (see Rule §2.33). Chrome (`.section`, fields, buttons) is flat and hairline-bounded; only plots, readouts, tables and genuinely floating layers get elevation.

**Type** is IBM Plex, self-hosted: `static/fonts/plex.css` declares one `@font-face` per weight per subset (latin / latin-ext / vietnamese / cyrillic / greek, original `unicode-range` preserved) against the `.woff2` files beside it, and `style.css` imports it. Nothing is fetched from Google Fonts — the app vendors every dependency and must render the same offline (Rule §2.4). Mono with tabular figures is used for every measured value, field and axis tick; condensed uppercase is the panel-label voice (a `.section` heading).

**Source colours** come from `sourceRamp(n)` in `index.js`, which spreads *n* series across `--ramp-1..10`; `AppState.plotColors` is a getter over it so a theme switch repaints. Multi-source data is ordered (standards on consecutive mux channels), so it gets a sequential ramp rather than a cycled categorical palette. The legend strip carries two bulk controls for multi-series files — **Hide/Show all lines**, and **Line styles**, a popover setting line width, a per-series dash cycle, marker visibility, the palette and the ramp's own colour (`chart_line_width` / `chart_dash_mode` / `chart_marker_mode` / `chart_palette` / `chart_ramp_color`, all in `user_settings.json` and mirrored in App Settings → Data Display). `seriesPalette(n)` in `index.js` picks between the ramp and the classic categorical palette; `rampStops()` re-hues the ten stops from `chart_ramp_color` while keeping their validated lightness ladder; `AppState.plotColors` reads both. See **Rule.md §2.33**.

**Interface style switch** — `ui_style` (`instrument` default / `classic`) selects the visual language. `classic` is the previous look, restored by a `body.ui-classic` override layer at the end of `style.css` — a **generated** declaration-level diff of v1.3.11's stylesheet (`tools/gen_classic_style.py`, between the BEGIN/END GENERATED CLASSIC LAYER markers), plus a hand-written token block and a reset block for the rules the redesign added (Tailwind greys + indigo/purple gradients, blurred cards with a hover lift, 12px radius, Inter/Outfit from `static/fonts/classic.css`, headline panel headings, the 16-colour categorical palette, the pill theme toggle, the orb splash). The Windows splash launchers (`installer-win/launcher-frozen.ps1`, `installer-win/launcher.ps1`) follow the same setting — each carries a classic and an instrument XAML template and picks one by reading `user_settings.json` from the resolved data root, falling back to instrument on any error. The class is stamped on `<body>` by the index render, so there is no flash; `isClassicUI()` in `index.js` reads that class and gates the two JS-side differences — `sourceRamp()` returns `CLASSIC_PLOT_COLORS`, and `stripEnabled()` returns false so the session strip stays down and the top-right timer widget is the live readout again. Correctness fixes (unitless-axis label, chart heading, marker density, self-hosted fonts) are shared by both styles. See **Rule.md §2.34**.

**Workbench layout** — `ui_layout` (`stacked` default / `workbench`) selects how `#main-content` is laid out; orthogonal to `ui_style` (layout vs look). `index.html` wraps the existing sections in two `display: contents` wrappers — `#wb-controls` (jump bar `nav#wb-jumpbar`, data folder, reading panel, device controller, the FABs, JSON selection, file selection) and `#wb-stage` (report console, data display) — so stacked renders exactly as before. With `body.layout-workbench` (stamped server-side) **and** a window ≥ 1200×680 CSS px, the WORKBENCH LAYOUT block in `style.css` turns them into two independently scrolling panes beside the unchanged rail, with `#chart-container` sticky at the top of the stage (CSS `order`, no DOM move), the JSON coefficients overlay docked at the bottom of the rail and the FABs centred over the control pane; smaller windows fall back to stacked with no JS. JS: `WB_MQ` / `isWorkbenchLayout()` / `revealInPane()` / `syncWorkbenchJumpbar()` / `initWorkbenchJumpbar()` in `index.js`; workbench branch in `scrollWhenVisible()` (`navigation.js`); `updatePlot()` keeps `#wb-stage.scrollTop`; the user guide repositions on capture-phase pane scroll. The rail and the control pane are **drag-resizable and collapsible** (`static/script/workbench-panes.js`): splitters (`role="separator"`, pointer + keyboard) and collapse toggles live in two grid gutters (`#wb-gutter-rail`, `#wb-gutter-controls`); a collapsed pane is a strip whose content is hidden + `inert` (the FABs excepted, which re-dock over the stage). Settings `workbench_controls_width` (320–720), `workbench_rail_width` (200–480 or null = 23.5vw), `workbench_rail_collapsed`, `workbench_controls_collapsed`; the stage keeps ≥ 480 px. App Settings offers **Reset pane sizes**. `shortcuts.js` is untouched. See **Rule.md §2.41**.

**Session strip** — `#session-strip` in `index.html`, drawn by `drawSessionStrip()` in `cdc-logging.js`: a fixed 64px chart-recorder trace of the run in progress (one polyline per source, same ramp), plus a `Recording`/`Paused` state readout, the session clock, the countdown to the next reading, and either the latest value (single source) or the row count. It reads the stream's pushed rows (`liveStripSource()`) while SSE carries the run and `AppState.responseData` on the polling fallback, so it issues no requests of its own; it is revealed on the first landed row and torn down with the session timer, and greys/freezes when the run is paused. It **replaces** the top-right `#session-timer` widget, which `onNewDataPoint` now mounts only when the strip is off — `tickSessionTimer()` computes the clocks once and writes both readouts, so there is still one clock. The countdown field hides itself when there is no interval (manual point mode). Setting: `session_strip_enabled` (default on).

### 2.4 Frontend (`static/script/` — 22 JS files)

| File | Responsibility |
|---|---|
| `event-tracker.js` | `logEvent(type, action, details)` — fire-and-forget POST to `/event_log`; loaded before all other scripts |
| `tooltip.js` | Styled hover-hint component. Any `[data-hint="…"]` element shows a single `#okapi-tooltip` bubble appended to `<body>` (so it escapes `overflow:hidden` collapsibles), positioned above/below the target on hover or keyboard focus. Replaces native `title=` tooltips; styling lives in `style.css` (`#okapi-tooltip`, light/dark themed) |
| `short-hands.js` | DOM utility helpers (`$id`, `$text`, `$hidden`, etc.) plus the screen-reader announcements: `announce()` (polite) and `announceAlert()` (assertive) write into the `#a11y-live-region` / `#a11y-alert-region` pair that ships in `index.html`; `$showText` announces every error it displays |
| `a11y.js` | Accessibility behaviours no single feature owns: names each chart `<canvas>` and builds the data table carrying the same numbers (`buildChartDataTable` / `toggleChartDataTable`, called from `generate-chart.js`, built only when opened); promotes the server-rendered sortable table headers to `<th aria-sort><button class="sort-btn">` (`upgradeSortableHeaders`); gives an overflowing panel a tab stop so it can be scrolled from the keyboard (`enhanceScrollableRegions`). See Rule.md §2.36 |
| `i18n.js` | UI translation applier (loaded after `short-hands.js`, before all app scripts). Reads the injected `UI_STRINGS`/`UI_LANG`; `applyTranslations()` translates `[data-i18n]`/`-html`/`-hint`/`-ph`/`-aria` elements on load; `window.t(key, fallback)` for dynamic strings (Swal dialogs, JS-built tables). English text in the HTML is the fallback. See Rule.md §2.22 |
| `init.js` | Page initialization, event listeners, mode/filter setup |
| `index.js` | `AppState` global state, mode switching, directory updates, `checkServerStatus`, and the **source ramp** (`sourceRamp(n)` / `rampStops()` reading `--ramp-*`; `AppState.plotColors` is a getter over it) |
| `navigation.js` | File table population (CSV and JSON) — rows carry `data-file` + `data-row-action` buttons, dispatched by one delegated listener (`_fileRowClick`, Rule.md §2.39); long names via `layoutFileTable()` (container-queried narrow table: whole-row select, two-line rows, middle ellipsis, search `<mark>`, Rule.md §2.41), **data subfolder picker** (`loadDataFolders`, `selectDataFolder`, `filterDataFolderList`, `updateFolderListSelection`, `renameDataFolder`, `deleteDataFolder`), **identity-aware file search** (`filterTable` + `parseSearchQuery` / `_identityFieldMatch`: space-separated positional filters `name meas unit concen`, all AND-ed, matched against `AppState.fileIdentity`/`jsonIdentity` — see Rule.md §2.10) |
| `cdc-logging.js` | **PyBadge reading-session UI**: `runScript`, `terminateScript`, `checkScriptStatus`, pause/resume + the `#reading-control-fab` transport, manual-mode **Measure now**, the session timer, the start-up notice, and the **session strip** (`drawSessionStrip()` — the live chart-recorder trace, Rule.md §2.33) |
| `live-stream.js` | SSE client for `GET /stream_session` — consumes the pushed `meta`/`rows`/`log`/`end` events while a run is in progress; `liveStreamCarrying()` gates the legacy `/get_data` + `/get_logs` polls, which survive as the fallback. Setting: `live_stream_enabled`. See Rule.md §2.31 |
| `device-control.js` | Virtual controller panel (`#device-control-section`, collapsed by default) — the board's own face: readout as the screen, SELECT/START in the top corners, d-pad left, A/B staggered right. Polls `GET /device/state` only while expanded; `POST /device/button`, `/device/channels`, `/device/uvchannel`, `/device/menu`, `/device/concentration`, `/device/timing`. Branches on the firmware's `caps` list, never a version. See Rule.md §2.35 |
| `data-handling.js` | File select/deselect/delete/copy/move, data fetching, export logic |
| `data-display.js` | Chart rendering orchestration, multi-source handling, calibration routines |
| `generate-chart.js` | Chart.js chart creation, dataset construction, annotations. Chart chrome follows the design tokens: mono tick figures, condensed axis/chart titles, `Measurement — filename` heading, measurement-name fallback for a unitless y-axis (`isNoneUnit`), markers dropped past 40 points |
| `calculate.js` | Math: regression (linear, polynomial, logarithmic, exponential, Michaelis-Menten), R²; calls `/calculate_coef_and_rsquared` for server-side computation |
| `edit-file.js` | SweetAlert2-based file editor modal (CSV and JSON), column operations |
| `report.js` | Report generation (`generateReport`), subject CRUD UI (create/rename/copy/delete subjects, export to subject, view items) |
| `user-guide.js` | Interactive step-by-step user guide with spotlight overlay; supports *dialog steps* (`.swal2-*` targets) that lift above SweetAlert2 and auto-advance on dialog close (see Rule.md) |
| `ai-chat.js` | Floating AI chat widget: panel toggle, multilingual language selector, settings panel, model download progress, conversation history, edit-and-resend on user messages, new-conversation button, 👍/👎 answer feedback |
| `music.js` | Floating background-music widget (bottom-left 🎧). Two sources: **Radio** (free listener-supported stations, `<audio>` straight to the broadcaster) and **YouTube** (queue of pasted links played by the IFrame player, visible video pane). Play/stop, prev/next, volume, repeat off/one/all, shuffle, queue add/remove/clear, online-only mount/unmount. Flask serves metadata only — no audio passes through the app |
| `bug-report.js` | "Report a Bug" button (left column, below Options): SweetAlert flow — (1) attach logs? (2) pick up to 5 `log/events/` files (`/list_event_log_files`), (3) name the zip. `POST /download_event_logs` bundles the chosen files and downloads the zip to the machine, then a `mailto:` draft to `state.MAINTAINER_EMAIL` opens with an instruction to attach that downloaded zip manually (mailto: cannot pre-attach files). "No, just email" opens a plain `mailto:` with no attachment. |
| `workbench-panes.js` | Workbench layout only (Rule.md §2.41): drag/keyboard splitters and collapse toggles for the rail and the control pane, window re-clamping (stage ≥ 480 px), inert collapsed content, `ensureWorkbenchPaneOpen()` auto-expand, debounced persistence of the four pane settings. Loaded after `index.js`. |
| `shortcuts.js` | Keyboard shortcuts + the ⌨️ booklet (`#shortcuts-btn`, `?`). Alt+key matched on `event.code`; each action clicks its real control and is omitted when the control is absent (shared verbatim with `online`). Off switch `keyboard_shortcuts_enabled`. `window.OkapiShortcuts` (`open`, `isEnabled`, `setEnabled`, `list`) — used by the `/shortcuts` chat command. Rule.md §2.40 |

### 2.5 Templates (`templates/`)

| File | Purpose |
|---|---|
| `index.html` | Main SPA template. Jinja2-rendered with server-side data: `data_root`, `report_root`, `json_root` path constants (instead of `directory`), plus file list, mode, quantity, delimiter, etc. Also `ui_lang` → `<html lang>` + `const UI_LANG`, and `ui_strings` → `const UI_STRINGS` (the active i18n catalog) consumed by `i18n.js`; in-scope elements carry `data-i18n*` attributes with English text as the fallback (Rule.md §2.22). Also `reset_display` → `const RESET_DISPLAY`: when true (first load after a restart) it drops per-view `localStorage` UI state (keeping `theme`/`okapi_ai_lang`/`okapi_ai_first_run`) before `init.js` runs, which then forces kinetics mode — the default display — see Rule.md §2.20. Body classes: `ui-classic` (`ui_style`, §2.34) and `layout-workbench` (`ui_layout`, §2.41); `#main-content` children are grouped into the `#wb-controls` / `#wb-stage` wrappers (`display: contents` in stacked) and `--wb-controls-w` is set from `workbench_controls_width` at load. |
| `goodbye.html` | Displayed on `/shutdown` — the shutdown screen shown while the process terminates (5 s countdown, then closes the tab). Rendered in **both interface styles** (Rule.md §2.34): `/shutdown` passes `ui_style` from `user_settings`, and the template branches server-side — `classic` keeps the orb/glass card with the checkmark and countdown ring, anything else (i.e. `instrument`) draws the flat hairline-bounded panel with the parked chart-recorder trace and a draining hairline countdown bar. Tokens are copied from `static/style.css` rather than linked (the page must not inherit app layout) — keep them in step. Type is self-hosted for both styles (`fonts/plex.css` / `fonts/classic.css`, no Google Fonts request). One shared countdown script drives whichever of `#ring-fill` / `#countdown-fill` the render produced. |
| `_a11y_head.html` | Focus ring, `.sr-only`, the skip link and the reduced-motion opt-out for every page that loads no stylesheet (legal viewer, activation, licence, restart/goodbye). Included last in their `<head>`; keep in step with the `ACCESSIBILITY` block in `static/style.css` |

---

## 3. Report System

Reports are generated as standalone HTML files and organized under `report/<subject>/`.

| Route | Method | Purpose |
|---|---|---|
| `/get_report_subjects` | GET | List subject subdirectories in `report/` (also returns `subjects_meta` = `{name: {mtime, display}}` for the Modified-date column) |
| `/save_report` | POST | Save HTML report to `report/<filename>/` |
| `/export_to_report` | POST | Copy a report HTML file into a named subject folder |
| `/get_report_items` | GET | List HTML files within a subject folder |
| `/delete_report_subject` | POST | Delete a subject folder and all its reports |
| `/copy_report_subject` | POST | Duplicate a subject folder |
| `/rename_report_subject` | POST | Rename a subject folder |
| `/export_report_excel` | POST | Build an `.xlsx` report (openpyxl). Items carry `csv_columns`/`csv_rows`, `coef_tables`, `analysis_rows`, `derived_lines`, plus charts. **Calibration fit charts ship as `chart_series` (raw `points` + `fit` arrays + `xLabel`/`yLabel`/`title`/`algo`) and render as native, editable Excel `ScatterChart`s** — points as markers, fit as a smooth line, with renameable axis titles. The X/Y axis labels are pre-filled and overridable per calibration file (`generateReport` SwAL boxes + the `.cal-xlabel-input`/`.cal-ylabel-input` fields on each calibrate CSV card in the report console). Legacy `chart_images` (base64 PNG) is still embedded as a fallback when no `chart_series` is present, and is still used for non-calibration time-series snapshots. Helper data for each native chart is written to off-to-the-right columns (col AA onward, a per-sheet `_chart_helper_col` cursor) — kept visible because Excel does not plot hidden cells. |

---

## 4. Math API

Regression is computed **server-side** via `math_ops.py` (scipy + numpy), exposed as REST endpoints. The JS client calls these for calibration and kinetics analysis.

| Route | Method | Payload | Returns |
|---|---|---|---|
| `/calculate_coef_and_rsquared` | POST | `{x, y, regress_algo}` | `{slope, rSquared, coefficients}` |
| `/calculate_kinetics_quantities` | POST | `{XColumn, YColumn, window_size}` | kinetics analysis object |
| `/calculate_kinetics_quantities_batch` | POST | `{XColumn, YColumns, window_size}` | `{results: [...]}`, one analysis per column (`null` for a failed column) |
| `/calculate_concentration` | POST | `{regress_algo, coefficients, x}` | `{concentration}` |

Supported algorithms: `linear`, `polynomial`, `logarithmic`, `exponential`, `Michaelis-Menten`.

**Quick concentration calculator** — `POST /calculate_concentration` (`{regress_algo, coefficients, x}`) evaluates the fitted curve at a single measured quantity `x` and returns the derived concentration, **no CSV data file required**. `coefficients` is a dict (`a`/`b`/`c` or `VMax`/`Km`) or ordered list; the math is `math_ops.evaluate_curve` (same 5 models as the fit). A domain error (log of ≤0, Michaelis-Menten zero denominator) or a missing/non-numeric coefficient returns `400`. Frontend: `quickConcentrationCalc()` in `calculate.js` (**🧮 Quick concentration** button in the Options section) opens a self-contained dialog — pick the model, type the coefficients + measured value, get the concentration inline.

**Excel formula export** — `POST /export_cal_excel_formula` (`{regress_algo, coef_content, cal_params, threshold_val?, cell?}`) turns the fitted standard-curve coefficients into ready-to-paste Excel formulas (the sibling of `/export_cal_coefs`, which writes the JSON). It reuses the same `extractAnalysisCoefficients → processJSONCoef` pipeline, then `excel_formula.formulas_from_content` builds one `quantity → concentration` formula per source (labelled). Returns `{status, cell, algo, formulas:[{label, formula}]}`; a below-threshold / failed fit yields a `null` formula. Frontend: `exportExcelFormula()` in `data-handling.js` (**📐 Excel formula** button beside Export Calibrated Coefs) shows the formulas in a copyable dialog.

---

## 5. AI Assistant

### 5.1 Overview
A floating chat widget (bottom-right corner) powered by **Groq** (cloud LLM API). No local model download is required. The `GROQ_API_KEY` lives only on the online server (Heroku config var); desktop instances authenticate via a locally stored activation token rather than holding the key directly. AI-assistant preferences (`ui_language`, `ai_feedback_enabled`) are persisted in `user_settings.json` via `user_settings.py`; there is no separate `ai_settings.json`.

### 5.2 Supported Languages
Seven, from `SUPPORTED_LANGUAGES` in `src/user_settings.py` — the one registry the UI (`ui_translations/`), the guide (`guide_translations/`) and the AI chat all read: English (en), Vietnamese (vi), Chinese Simplified (zh), French (fr), Japanese (ja), Russian (ru), Korean (ko).

### 5.3 Default Model
Chosen by the **server**, not the client: the desktop app sends no `model` in its proxy call, so `/ai/proxy/chat` applies `Config.AI_MODEL` (`openai/gpt-oss-20b` on `online`, override via the `AI_MODEL` Heroku config var). Setting `AI_MODEL` in a local `.env` overrides it for a source run — including the dev direct-Groq path, which falls back to `openai/gpt-oss-20b`. See Rule.md §2.13.

### 5.4 MCP Tools (available to the LLM — main branch only)
| Tool | Description |
|---|---|
| `get_app_context` | Current directory, CSV/JSON file lists, data-logger subprocess status |
| `read_csv_file` | Read a CSV file (metadata + first N rows) |
| `read_calibration_file` | Read a JSON calibration file from `json/<mode>/` |
| `get_hardware_status` | PyBadge subprocess running/stopped |
| `get_help_topic` | Built-in docs for a feature topic |
| `trigger_guide` | Launch a full preset workflow guide |
| `trigger_custom_steps` | Launch a focused spotlight guide for specific UI elements |

### 5.5 Routes (main branch)
| Route | Method | Purpose |
|---|---|---|
| `/ai/status` | GET | API readiness, activation state, settings |
| `/ai/chat` | POST | Send messages → SSE stream (proxied or dev-direct) |
| `/ai/activate` | POST | Exchange Easy OKAPI download token for local activation token |
| `/ai/settings` | GET | Return current settings |
| `/ai/settings` | POST | Update settings (language, enabled) |
| `/ai/guides` | GET | Return guide examples for a given language |
| `/ai/match` | POST | Local guide match for a query, no LLM call |
| `/ai/feedback` | POST | 👍/👎 on an answer → `ai_feedback.jsonl`; a rated *local guide* match also tunes `ai_guide_weights.json` |
| `/ai/feedback/stats` | GET | Rating counts + learned weights |
| `/ai/feedback/export` | GET | Download the raw feedback log |
| `/ai/feedback/reset` | POST | Clear learned matcher weights |

### 5.6 Settings / language
There is **no** `ai_settings.json`. The AI chat language is client-side: `AI.activeLang` in `ai-chat.js`, chosen from the header language menu and stored in `localStorage` (`okapi_ai_lang`); every chat/match request sends that single active language. It is independent of the interface language (`ui_language` in `user_settings.json`). The list of selectable languages is `user_settings.SUPPORTED_LANGUAGES`. AI-related persisted preferences (`ai_feedback_enabled`) live in `user_settings.json`.

### 5.7 Activation file (`activation.json`)
```json
{
  "license_token": "<permanent JWT>"
}
```
Written to the project root during installation or via the in-app activation form. Read by `src/activation.py`. If absent and no `GROQ_API_KEY` is set in `.env`, the AI widget shows "Not activated" and requests a token.

### 5.8 Setup flow for new users
**Option A — During installation (recommended):**
- Mac: `setup-2-install-venv.command` / `installer-mac/install-venv.command` prompt for language preferences, then ask for the Easy OKAPI download token and call `POST /api/activate` on the server. `activation.json` is written automatically.
- Windows: `startwindow-4-venv-run.bat` does the same via `curl` + Python JSON parsing.

**Option B — After installation, from inside the app:**
1. Click the **🤖 AI Assistant** button (bottom-right of the page).
2. If "Not activated" is shown, paste the Easy OKAPI download token from `easyokapi.cbbiotec.vn` into the activation input and click **Activate**.
3. The app calls `POST /ai/activate`, which exchanges the token with the server and writes `activation.json` locally.

**Developer mode (no activation required):**
Set `GROQ_API_KEY` in `.env`. The app detects this and calls Groq directly, bypassing the proxy. Never ship `.env` with a real key.

---

## 6. Installation & Startup

### 6.1 Mac
```bash
# Option A: Installer (.dmg)
# Option B: Scripts
./setup-1-install-pyenv.command   # Install homebrew, pyenv, python
./setup-2-install-venv.command    # Install dependencies to venv/
./setup-3-run.command             # Start the application
```

### 6.2 Windows
Uses the PyBadge CDC serial port (no `libusbK`/Zadig driver needed).
```cmd
startwindow-1-git.bat
startwindow-2-pyenv.bat
startwindow-3-python.bat
startwindow-4-venv-run.bat
```

### 6.3 Direct Python
```bash
python main.py --port 5099 --alias easyokapi.com
python main.py --verbose          # show HTTP logs + backend prints
python main.py --mem-monitor      # enable tracemalloc memory growth tracking
```

---

## 7. Directory Structure (Main Branch)

```
microalbumin-Flask/
├── CLAUDE.md                   # Claude Code entry point
├── Rule.md                     # AI coding rules
├── main.py                     # Flask app entry point (509 lines, blueprint registration only)
├── log_cdc_data.py             # CDC (USB serial) data collection — the only host logger
├── requirements.txt            # Python runtime dependencies (all platforms)
├── requirements-dev.txt        # Test-only deps (pytest) + psutil for the --monitor dev tool
├── requirements-build.txt      # PyInstaller, for the frozen build only
├── easyokapi.spec              # PyInstaller onedir spec (see ENCODE_BUILD_PLAN.md)
├── .gitattributes              # export-ignore: keeps devtools/ out of the source tarball
├── setup-*.command             # Mac utility startup scripts
├── startwindow-*.bat           # Windows utility startup scripts
├── installer-mac/              # Mac .dmg installer assets (+ SIGNING.md)
├── installer-win/              # Windows .exe installer assets (NSIS)
├── installer-linux/            # Linux setup.sh / uninstall.sh
├── docs/                       # publishing/ (Developer ID, Authenticode), accessibility/
├── legal/                      # EULA, PRIVACY, Terms — rendered into the installers
├── tools/                      # package.py (freeze), gen_classic_style.py, fetch_vendor.py
├── devtools/                   # DEVELOPER ONLY — the --monitor performance monitor (Rule.md §2.38)
│   ├── README.md               # every metric + its unit, the exclusions, the exemptions
│   ├── monitor.py              # attach/detach, frozen refusal, per-request timing hooks
│   ├── metrics.py              # bounded counter registry + process sampler (psutil optional)
│   ├── hooks.py                # attach-time wrappers on send_command/device_link/live_stream
│   ├── routes.py               # /__dev/monitor blueprint (404 unless attached)
│   ├── templates/devtools_monitor.html
│   └── static/monitor.css + monitor.js   # tokens from static/style.css; no i18n, no user settings
├── src/
│   ├── state.py                # Global state singleton
│   ├── sentinels.py            # Non-numeric value tokens (OVFL / NONE / INF) a channel can stream
│   ├── i18n.py                 # UI translation catalog loader (ui_translations/)
│   ├── data_root.py            # User-selectable data root (.easyokapi_dataroot pointer)
│   ├── validators.py           # @validate_json decorator
│   ├── security.py             # Request-origin guard (CSRF + DNS-rebinding)
│   ├── event_logger.py         # /event_log sink → log/events/
│   ├── live_stream.py          # SSE tail of a live session (log + active CSV, by byte offset)
│   ├── device_link.py          # Idle-time CDC control link (virtual controller: STATE?/BTN:/CHANNELS:)
│   ├── device_config.py        # Per-firmware capability/labels for the virtual controller
│   ├── music.py                # Radio catalogue + connectivity probe + YouTube link parsing/oEmbed
│   ├── music_queue.py          # Persisted YouTube play queue (music_queue.json)
│   ├── math_ops.py             # Server-side regression (scipy/numpy)
│   ├── excel_formula.py        # Paste-ready Excel formulas from calibration coefficients
│   ├── ai_assistant.py         # Groq chat client, MCP tool engine, multilingual prompts
│   ├── ai_feedback.py          # 👍/👎 log + learned guide-matcher weights
│   ├── user_settings.py        # User preferences + SUPPORTED_LANGUAGES registry
│   ├── update_service.py       # Auto-update: check, download, source overwrite / binary swap
│   ├── hwid.py                 # Per-machine fingerprint (hardware-lock basis)
│   ├── activation.py           # License gate: RS256 verify + hwid claim + revocation poll
│   ├── activation_pubkey.py    # Embedded RS256 public key (verify-only)
│   ├── routes/
│   │   ├── __init__.py
│   │   ├── core_routes.py      # Core + browse + report subjects
│   │   ├── file_routes.py      # CSV/JSON CRUD, export, merge, edit locks
│   │   ├── report_routes.py    # Report subject/item CRUD + Excel report export
│   │   ├── hardware_routes.py  # Logger subprocess control + virtual-controller routes
│   │   ├── math_routes.py      # Regression math API
│   │   ├── ai_routes.py        # AI assistant: chat, settings, activation, feedback
│   │   ├── music_routes.py     # Background music: catalogue, link resolve, queue (metadata only)
│   │   └── update_routes.py    # Auto-update: check, apply (SSE), finalize
│   ├── browser_mgt.py
│   ├── export_cal_json.py
│   ├── export_data.py
│   ├── file.py
│   ├── file_operations.py
│   ├── file_path.py
│   ├── get_next_filename.py
│   ├── measure.py
│   ├── mode.py
│   ├── quantity.py
│   ├── range.py
│   ├── script_monitor.py
│   └── send_command.py
├── static/
│   ├── style.css                # design tokens + all UI styling (incl. the generated classic layer)
│   ├── fonts/                   # self-hosted type: plex.css (instrument) + classic.css (classic)
│   ├── vendor/                  # third-party JS/CSS vendored by tools/fetch_vendor.py
│   └── script/                  # 22 files
│       ├── event-tracker.js    # logEvent() → /event_log; loaded first
│       ├── short-hands.js      # DOM helpers + screen-reader announce()/announceAlert()
│       ├── a11y.js             # Chart data tables, sortable headers, scrollable regions (§2.36)
│       ├── i18n.js             # UI translation applier (t() + applyTranslations)
│       ├── tooltip.js          # Styled [data-hint] hover tooltips
│       ├── init.js
│       ├── index.js
│       ├── navigation.js
│       ├── calculate.js
│       ├── generate-chart.js
│       ├── data-display.js
│       ├── data-handling.js
│       ├── edit-file.js
│       ├── cdc-logging.js      # Reading session: run/pause/stop, timer, session strip (§2.33)
│       ├── live-stream.js      # SSE live-session client (rows + log pushed; polls are the fallback)
│       ├── device-control.js   # Virtual controller panel (device keypad + per-screen button labels)
│       ├── report.js           # Report generation + subject CRUD
│       ├── user-guide.js       # Interactive user guide
│       ├── ai-chat.js          # Floating AI chat widget
│       ├── shortcuts.js          # Alt+key shortcuts + ⌨️ booklet (§2.40)
│       ├── music.js            # Floating music widget: radio + YouTube queue (online-only)
│       └── bug-report.js       # Log-bundle + mailto bug report flow
├── templates/
│   ├── index.html              # Main SPA
│   ├── goodbye.html            # /shutdown (both interface styles)
│   ├── restarting.html         # Auto-reloads once the relaunched instance answers
│   ├── restart_required.html
│   ├── activate.html           # Token entry
│   ├── license_blocked.html    # Seat revoked
│   ├── license_banned.html     # Account banned
│   ├── license_reverify.html   # Grace lapsed offline
│   ├── legal.html              # EULA / Privacy / Terms viewer
│   └── _a11y_head.html         # Shared a11y <head> block for stylesheet-less pages
├── data/                       # All user CSV data (auto-created); browsing restricted to here
│   ├── <subfolder>/            # User-named subfolders (created on data run or manually)
│   └── root/                   # RESERVED: installer archive staging for loose data-root files (Rule.md §2.16); users cannot create this name
├── json/                       # Standard curve JSON files
├── log/                        # Script logs + log/events/ (event tracker)
├── report/                     # Saved HTML reports (by subject subdirectory)
├── ui_translations/            # UI catalogs: en.json (baseline) + vi/zh/fr/ja/ru/ko
├── guide_translations/         # User-guide step text per language (en baseline is guide_training.json)
├── tests/                      # 43 pytest files — `pytest tests/ --ignore=venv`
├── user_settings.json          # User UI + AI preferences (auto-created, gitignored)
└── sample_data/
```

---

## 8. RAG User Guide Subsystem

A local Retrieval-Augmented Generation pipeline is planned to replace the current keyword-based few-shot injection for the AI-driven user guide. Full architecture, data-flow diagrams, component map, and phased implementation plan are in:

**`easyokapi-knowledge/RAG-USER-GUIDE.md`**

Current state: keyword scan in `_match_guide_example()` (`src/ai_assistant.py:25`) reading `guide_training.json`. Planned replacement: semantic vector search via ChromaDB with a cloud-compatible embedding model, implemented in `src/rag_guide.py` (not yet created).

---

### 5.x Release notes — AI guide matching (ai-reliability)

- **Taught phrasings no longer open a guide by themselves.** A 👍 on a matched guide still makes similar questions rank that guide higher, but words the assistant learned from your 👍 can no longer open a guide on their own — the question has to mention the feature too. Negated statements ("not export", "不要导出数据") and vague one-word questions ("data", "source") are answered in text rather than opening a guide. Existing feedback files keep working. (Rule.md §2.13, decision M2.)
- Bare commands ("set timeout", "chart"), English mode names typed in any language, and Chinese/Japanese phrasings that mix in English terms ("切换到kinetics模式") open the right guide; explanation questions ("what is a source?") are answered in text.
- The `[Local context]` block sent with each proxied chat is capped at 4 KB, so very large data folders can no longer make the assistant unavailable.

## 9. AI Proxy Architecture

**Proxy payload (`proxy_chat_stream`, Rule.md §2.13).** `{messages, language, license_token, hwid, ui_context (always carries `pending`), client_grounding: {system_prompt, help_docs, tools}}` — no `model`. `system_prompt` = `_proxy_system_prompt(language, ui_context)`: translated intro + `_proxy_rules()` (names only the tools in `_PROXY_TOOL_NAMES` = get_help_topic, trigger_guide) + `_PROMPT_DOMAIN` + reply-language line + `[Local context: subfolder, csv_files (≤50), subfolders, calibration_json, session_running]` — relative names only. `tools` = `_proxy_tools()`; the data/hardware tools are never sent (the `online` server refuses them for proxied calls anyway). Proxy HTTP 429 → `rate_limit`, 403 → `license_machine`.

The `GROQ_API_KEY` never ships inside the desktop app package. It lives only as a Heroku config var on the online server. Desktop instances access Groq through a two-phase token mechanism.

### 9.1 Token Lifecycle

```
User logs in at easyokapi.cbbiotec.vn
           │
           ▼
  ┌─────────────────────────────────┐
  │  Download token  (30-min JWT)   │  purpose: "app_download"
  │  {"sub":"42", "exp": now+1800}  │  signed with SECRET_KEY
  └────────────────┬────────────────┘
                   │
       ┌───────────┴────────────┐
       │  hits /api/download    │  gets app tarball from GitHub
       │  hits /api/activate    │  exchanges for permanent token
       │    {token, hwid}       │  ← client also sends its machine fingerprint
       └───────────┬────────────┘
                   │  server: validates sig + exp, checks User DB,
                   │          binds hwid in license_machines (seat cap),
                   │          signs RS256 token with ACTIVATION_PRIVATE_KEY
                   ▼
  ┌─────────────────────────────────┐
  │  Activation token  (permanent)  │  RS256, exp stripped, + "hwid" claim
  │  {"sub":"42", "hwid":"<sha>"}   │  written to activation.json
  └────────────────┬────────────────┘
                   │  stored on disk, never in URLs
                   ▼
  App startup → activation.verify_token():
                   │  RS256 sig verified with EMBEDDED public key (offline),
                   │  "hwid" claim must equal this machine's fingerprint
                   ▼
  Desktop app → POST /ai/proxy/chat {messages, license_token, hwid}
                   │  server: validates RS256 sig (no exp check),
                   │          User.query.get(sub) → is_verified ✓,
                   │          confirms hwid matches a bound seat,
                   │          calls Groq with server-side API key
                   ▼
  Streaming SSE response back to desktop app
```

**Hardware locking (v1.1.12+).** A permanent activation token is bound to exactly
one machine, so copying `activation.json` (or the whole install folder) to another
computer does not work:

- **Fingerprint** — `src/hwid.py` derives a stable SHA-256 fingerprint from an
  OS machine id (Windows `MachineGuid`, macOS `IOPlatformUUID`, Linux
  `/etc/machine-id`). The Windows installer's PowerShell reproduces this recipe
  byte-for-byte so the token it requests at install time matches what the app
  computes at first launch. **Keep the two in lockstep.**
- **Asymmetric signing** — permanent tokens are **RS256**, signed server-side with
  `ACTIVATION_PRIVATE_KEY`; the client embeds only the public half
  (`src/activation_pubkey.py`). The client can therefore verify a token offline
  but can never mint one, so a hand-edited token fails the signature check.
- **Server enforcement** — `license_machines` records `(user_id, hwid)` with a
  seat cap (`MAX_MACHINES_PER_LICENSE`, default 1). `/api/download`,
  `/ai/proxy/chat`, and `/api/version` re-check the presented `X-Machine-Id` /
  `hwid` against the token and the bound seat. Transfer via
  `POST /api/account/machines/deactivate` (web session).
- **Seat release on uninstall** — a seat is held until explicitly released, so
  every uninstaller calls `POST /api/license/release` before deleting anything;
  otherwise a removed install holds the cap forever and the user's next machine
  is refused. There is no session at uninstall time, so the machine's own
  permanent token authenticates the call and its `hwid` claim names the single
  seat it may free. Idempotent and best-effort — it never blocks an uninstall.
  A **revoked** seat or **banned** account is refused (403): freeing the row
  would let the machine re-activate into a fresh, unrevoked seat and escape the
  kill-switch. `activation.release_machine()` is the same call in Python.
- **Backward compatibility** — legacy HS256 tokens (no `hwid`) are still accepted
  (grandfathered) until every install has re-activated; flip
  `_ALLOW_LEGACY_HS256` in `src/activation.py` to enforce strictly.

### 9.2 Files Involved

**Main branch (desktop app):**

| File | Role |
|---|---|
| `src/hwid.py` | Stable per-machine fingerprint (`get_hwid()`); recipe mirrored by the Windows installer's PowerShell |
| `src/activation_pubkey.py` | Embedded RS256 **public** key (verify-only) for offline token verification |
| `src/activation.py` | Reads/writes `activation.json`; `verify_token()` checks RS256 sig + `hwid` claim; `is_activated()`/`needs_activation()`; `get_hwid()`; `release_machine()`/`forget()` — free this machine's seat; `_ALLOW_LEGACY_HS256` toggle |
| `installer-win/setup-frozen.nsi` | `Section "Uninstall"` → `release-seat.ps1` frees the seat before deleting (install-time activation also mirrors the `hwid` recipe). `/DUNINSTALLER_ONLY` compiles a payload-free silent stub that emits `Uninstall.exe` for the update bundle — same script, so the uninstall logic cannot drift (Rule.md §2.25) |
| `installer-mac/uninstall.command`, `installer-linux/uninstall.sh` | `_release_license_seat` — curl `POST /api/license/release` before removing anything. `uninstall.sh` serves both the source and frozen Linux installs (removes both udev rules; leaves the `~/EasyOKAPI` data root alone) and is installed to `/opt/EasyOKAPI/` by `install-frozen.sh` |
| `src/update_service.py` | `_WIN_SWAP_PS1` prefers the `Uninstall.exe` shipped in the new bundle over carrying the old one across, so uninstaller fixes reach updated installs (one update cycle late — the *old* updater drives the swap that installs the new build). `_build_posix_swap_script` handles the mirror-image posix case: the uninstaller lives one level **above** the swapped dir, so it survived the swap but was never refreshed — the bundle now ships `uninstall.sh` / `uninstall.command` inside the onedir and the swap copies it up into the parent (guarded on `[ -w "$PARENT" ]`, non-fatal: `/opt` is root-owned while the app runs as the user) |
| `src/update_service.py` | `cleanup_stale_artifacts()` — startup sweep of the update flow's scratch files from the data root (`_update_swap.ps1`, `_update_coordinator.ps1`, `_update_swap_result.txt`, `_update_bundle.*`, `_update_download.tar.gz`, `_update_staging/`, posix `_update_*_swap.sh`). The swap helpers outlive the process that spawns them, so nothing could clean up on exit and every update accumulated files. No-ops while `read_pending_swap()` is armed so a retry is never stranded; drops a marker pointing at a missing staging dir. Called from a `main.py` daemon thread (Rule.md §2.26) |
| `src/routes/ai_routes.py` | `_get_api_mode()` selects proxy vs dev-direct; `POST /ai/activate` sends `{token, hwid}` to the server and saves the returned token |
| `src/ai_assistant.py` | `proxy_chat_stream()` — POST to `/ai/proxy/chat` with `license_token` + `hwid` |
| `src/update_service.py` | `_auth_headers()` adds `X-Machine-Id` to `/api/version` and `/api/download` calls |
| `activation.json` | Permanent activation token stored in the per-user data dir (gitignored) |
| `keys/` | Local working copies of the keypair; **private key is gitignored**, lives in the server's `ACTIVATION_PRIVATE_KEY` env |
| `.env` | Dev-only `GROQ_API_KEY` override; commented out in production packages |

**Online branch (Heroku server):**

| File | Role |
|---|---|
| `src/download_service.py` | `issue_activation_token(payload, hwid)` — RS256-signs (or legacy HS256 fallback), adds `hwid`; `validate_activation_token()` — RS256-then-HS256, no expiry check; `_activation_private_key()`/`_activation_public_key()` |
| `src/account.py` | `LicenseMachine` model — the `(user_id, hwid)` seat table |
| `src/routes/account_routes.py` | `POST /api/activate` binds `hwid` (seat cap) and issues the locked token; `/api/download` machine-checks the Bearer token; `GET /api/account/machines` + `POST .../deactivate` (transfer, web session); `POST /api/license/release` (uninstall frees its own seat, token-authenticated); `GET /api/activation-pubkey`. Neither release path may free a revoked seat or a banned account's seat |
| `src/routes/ai_routes.py` | `POST /ai/proxy/chat` — validates the token, confirms the `hwid` matches a bound seat, calls Groq, streams SSE |

### 9.3 API Mode Selection (main branch)

`_get_api_mode()` in `src/routes/ai_routes.py` returns the active mode on every request:

```
activation.json present?  →  mode = 'proxy'  (credential = license_token)
       ↓ no
GROQ_API_KEY in .env?     →  mode = 'dev'    (credential = api_key, calls Groq directly)
       ↓ no
                          →  mode = None      (AI widget shows "Not activated")
```

Proxy mode always takes priority over dev mode when both are present.

### 9.4 Security Properties

| Property | How it is achieved |
|---|---|
| `GROQ_API_KEY` never leaves Heroku | Only read from `Config.GROQ_API_KEY` inside `/ai/proxy/chat` |
| Activation requires a live account | `/api/activate` and `/ai/proxy/chat` both call `User.query.get()` + `is_verified` check |
| Stolen download URL has 30-min window | `validate_download_token` enforces `exp` on `/api/activate`; permanent token is issued server-side |
| Permanent token can be revoked | Deleting or un-verifying the user account blocks `/ai/proxy/chat` on the next request |
| Token not exposed in URLs | Activation token travels in POST body only; never in query strings or server logs |

---

## 10. Key Differences from `online` Branch (Summary)

| Aspect | `main` branch | `online` branch |
|---|---|---|
| Data storage | Local filesystem (`os`, `open`, `Path`) | In-memory `USER_DATA` dict |
| Directory browsing | OS filesystem navigation | N/A (upload-based) |
| Data logging | Enabled (PyBadge USB CDC serial) | Disabled |
| Users | Single user, no sessions | Multi-user with Flask sessions |
| Google Drive | Not present | Integrated (OAuth 2.0) |
| Static serving | From `static/` (source) | From `static/dist/` (obfuscated) |
| Build step | Not required | Required (`npm run build`) |
| Deployment | Local machine | Heroku |
| Real-time | No SocketIO | Flask-SocketIO with eventlet |
| Flask version | 3.0.3 | 3.0.3 (with SocketIO support) |
| Python version | 3.12.11 (3.12.10 on Windows — see Rule §2.37) | 3.12.11 |
| Shutdown endpoint | Present (`/shutdown`) | Not applicable |
| `PRODUCTION_MODE` | `True` (in `state.py`) | `True` (always) |
| Browser auto-launch | Yes (`browser_mgt.py`) | No |
| Installers | `.dmg` / `.exe` / batch scripts | N/A |
| Route organization | Flask blueprints in `src/routes/` | Monolithic `main.py` |
| Math computation | Server-side (`math_ops.py`, scipy) | Client-side JS only |
| AI backend | Groq via proxy (`activation.json`) | Groq direct (`GROQ_API_KEY` on Heroku) |
| AI key location | Never on client; proxied via Heroku | Heroku config var only |
| UI localization | 7 languages, `ui_language` setting (Rule §2.22) | 7 languages, **language in the URL** (Rule §2.14 online) |
| Accessibility | WCAG 2.2 AA — published claim (Rule §2.36) | WCAG 2.2 AA — published claim + `/accessibility` statement (Rule §2.15 online) |
| Licensing | Hardware-locked activation + revocation/ban gate (Rule §2.17) | Issues the tokens: seat table, `/api/activate`, `/api/license/check`, admin revoke/ban |
| Auto-update | In-app: source overwrite or frozen binary swap (Rule §2.15) | Vends the artifacts: `/api/version`, `/api/download` |
| Virtual controller | Yes (`device_link.py` + `device_config.py`) | N/A — no hardware |
| Background music | Yes, online-only widget (Rule §2.32) | Not present |
