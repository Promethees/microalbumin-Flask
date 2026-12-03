import json
import os
import re
import music
import state

# Canonical registry of the six languages the UI and AI chat support. This is
# the single source of truth, imported by i18n.py and routes/ai_routes.py.
SUPPORTED_LANGUAGES = {
    "en": "English",
    "vi": "Tiếng Việt",
    "zh": "中文 (简体)",
    "fr": "Français",
    "ja": "日本語",
    "ru": "Русский",
    "ko": "한국어",
}

_VALID_THEMES = {"light", "dark", "auto"}
_VALID_UI_LANGUAGES = set(SUPPORTED_LANGUAGES)
_VALID_MODES = {"kinetics", "point", "calibrate"}
_VALID_UNITS = {"seconds", "minutes", "hours"}
_VALID_SORT_ORDERS = {"name_asc", "name_desc", "date_asc", "date_desc"}
_VALID_TIME_TAG_FORMATS = {"iso", "iso_sec", "us", "eu", "date_only"}
_VALID_CONCEN_UNITS = {"ng/µL", "nM", "%", "CFU", "OD600"}
_VALID_Y_AXIS_MODES = {"auto", "custom"}
_VALID_MUSIC_SOURCES = {"radio", "youtube"}
_VALID_CHART_DASH_MODES = {"none", "cycle"}
_VALID_CHART_MARKER_MODES = {"auto", "always", "never"}
_VALID_CHART_PALETTES = {"ramp", "distinct"}
_VALID_UI_LAYOUTS = {"stacked", "workbench"}
_HEX_COLOR_RE = re.compile(r"#[0-9a-fA-F]{6}")
_VALID_LOOP_MODES = {"off", "one", "all"}

DEFAULTS = {
    "theme": "auto",
    "ui_language": "en",
    "time_tag_format": "iso",
    "default_mode": "kinetics",
    "default_window_size": 4,
    "default_subfolder": None,
    "file_table_height": 240,
    "file_sort_order": "date_desc",
    "max_csv_rows": 0,
    "max_json_rows": 0,
    "event_log_retention_days": 30,
    "chart_height": 600,
    "default_normalize": False,
    "default_split_sources": False,
    "range_expanded_default": False,
    "export_expanded_default": False,
    "log_display_height": 300,
    "log_section_collapsed": False,
    "default_notify": True,
    "default_inf_timeout": False,
    "default_timeout": None,
    "default_timeout_unit": "seconds",
    "default_interval": None,
    "default_interval_unit": "seconds",
    "cdc_axis": "time",
    "cdc_run_mode": "auto",
    # Seconds to wait for a started run to actually reach the device before the
    # client calls it a failed start. Covers port probing + the command
    # handshake (worst case ~15 s of retries) + the firmware settle, none of
    # which produce visible output — hence the wait notice. Configurable because
    # a slow/hub-attached board legitimately takes longer on some machines.
    "reading_start_timeout_sec": 60,
    # Push a live reading session to the browser over SSE (/stream_session)
    # instead of polling for it. On by default; turning it off falls back to the
    # 500 ms chart poll + 2 s log poll, which is the escape hatch for a setup
    # where a buffering intermediary sits between the browser and the app and
    # holds SSE frames back.
    "live_stream_enabled": True,
    # The sticky session strip at the top of the page: a chart-recorder trace of
    # the run in progress plus its state readout (see Rule.md 2.33). On by
    # default; off leaves the timer widget and the floating transport as the only
    # live-state indicators, which is the previous behaviour.
    "session_strip_enabled": True,
    # Alt+key shortcuts and the `?` booklet key (static/script/shortcuts.js,
    # Rule.md 2.40). On by default; off silences every shortcut, which WCAG
    # 2.1.4 requires because `?` is a single-character shortcut.
    "keyboard_shortcuts_enabled": True,
    # The virtual controller panel: the device's own keypad, worked from the app
    # while no reading session is running (Rule.md 2.35). On by default, but the
    # panel starts collapsed and only opens the serial port once expanded — so a
    # user who never opens it never touches the device.
    "device_control_enabled": True,
    # Whether the expanded controller may open the serial port at all. The panel
    # above hides the whole feature; this is the runtime switch beside the status
    # strip, for keeping the panel open while handing the port to something else
    # (a firmware update, a serial monitor). Turning it off releases the port at
    # once rather than waiting out the idle reaper.
    "device_link_enabled": True,
    # How often the expanded controller re-reads the device (STATE?). A poll, not
    # a stream: the device answers a question rather than pushing, and at this
    # cadence the readout tracks a button press without the port ever going quiet
    # long enough for the idle reaper to drop it.
    "device_state_poll_ms": 1500,
    # Write the gain and integration time an auto range picks into the device's
    # configuration.json without being asked: after the panel's Auto, and after
    # the device ranged by itself at power-on because the saved setting
    # overflowed. On firmware with "holdreload" the write does not restart the
    # board (so the fresh blank survives); without it nothing is auto-saved,
    # because a restart would throw that blank away (Rule.md 2.35).
    "device_autorange_autosave": True,
    # Which visual language the interface wears (Rule.md 2.34):
    #   "instrument" - the current design: photometric graphite + bromophenol blue,
    #                  flat hairline chrome, IBM Plex, sequential source ramp, the
    #                  session strip.
    #   "classic"    - the previous look: Tailwind greys + indigo/purple gradients,
    #                  translucent cards, Inter/Outfit, the 16-colour series palette.
    # A token override, not a second stylesheet; the class is stamped on <body> by
    # the index render so the page never flashes the other style.
    "ui_style": "instrument",
    # How the centre of the page is laid out (Rule.md 2.41). Orthogonal to
    # ui_style (look vs layout):
    #   "stacked"   - one long scrolling column (the layout every release had).
    #   "workbench" - viewport-height panes: controls on the left, the chart
    #                 pinned at the top of the data stage on the right. Only
    #                 applies at >= 1200x680 CSS px; smaller windows stack.
    # Stamped on <body> by the index render, like ui_style, so it is a closed
    # choice validated in save().
    "ui_layout": "stacked",
    # Workbench pane geometry (Rule.md 2.41), set by dragging the splitters and
    # the collapse toggles rather than typed in: the control column width
    # (CSS px, 320-720), the rail width (CSS px, 200-480, or None = the
    # classic 23.5vw), and whether each pane is collapsed to its strip. The
    # page re-clamps both widths to the window so the stage keeps >= 480 px.
    "workbench_controls_width": 420,
    "workbench_rail_width": None,
    "workbench_rail_collapsed": False,
    "workbench_controls_collapsed": False,
    "merge_directory_picker": False,
    "disable_popups": False,
    "default_concentration_unit": "ng/µL",
    "ai_feedback_enabled": True,
    # Bulk line styling, applied to every series at once from the legend strip's
    # "Line styles" panel — the alternative to editing a dozen series one pencil
    # at a time. Width and markers are plain rendering preferences; the other two
    # exist because a 12-source file overruns the ten-stop ramp and adjacent
    # series stop being separable.
    "chart_line_width": 2,
    # "cycle" walks solid/dashed/dotted/dash-dot across the series. A dash
    # pattern is an *ordered-safe* channel: it separates neighbours without
    # discarding the hue ordering the ramp carries (Rule.md 2.33).
    "chart_dash_mode": "none",
    "chart_marker_mode": "auto",
    # "ramp" is the documented default and the one 2.33 argues for. "distinct"
    # is a deliberate user-chosen departure for files with more sources than the
    # ramp can separate; see 2.33's exception note.
    "chart_palette": "ramp",
    # The ramp's base colour. None means "use the theme's own --ramp-* tokens".
    # A hex value re-hues the ramp: the ten stops keep their validated lightness
    # ladder and only their hue and saturation follow this pick, so a muted
    # choice yields a muted ramp and a grey one yields a greyscale ramp.
    "chart_ramp_color": None,
    "y_axis_scale_mode": "auto",
    "y_axis_custom_min": 0.0,
    "y_axis_custom_max": 0.6,
    # Background music widget (src/music.py). Off by default: it is an
    # entertainment extra on an instrument app, and it reaches the internet —
    # neither is something to opt a user into silently. Station id and volume
    # are remembered so the next session picks up where the last left off.
    "music_enabled": False,
    "music_station": "groovesalad",
    "music_volume": 40,
    # Which source the widget last had open: a curated radio station, or the
    # user's own YouTube queue. Playback settings are shared between the two.
    "music_source": "radio",
    "music_loop_mode": "all",
    "music_shuffle": False,
}


def _path():
    return os.path.join(state.script_dir, "user_settings.json")


WB_CONTROLS_MIN, WB_CONTROLS_MAX = 320, 720
WB_RAIL_MIN, WB_RAIL_MAX = 200, 480


def _wb_width(value, lo=WB_CONTROLS_MIN, hi=WB_CONTROLS_MAX):
    """A Workbench pane width as a clamped int, or None if it is not a
    number. A bool is not a width (`int(True)` would be 1)."""
    if isinstance(value, bool):
        return None
    try:
        return max(lo, min(hi, int(value)))
    except (ValueError, TypeError):
        return None


def load() -> dict:
    settings = dict(DEFAULTS)
    path = _path()
    if os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                stored = json.load(f)
            for k in DEFAULTS:
                if k in stored:
                    settings[k] = stored[k]
        except (json.JSONDecodeError, OSError):
            pass
    # Both Workbench keys reach markup (a class name, a CSS length), so a
    # hand-edited file is sanitised on the way in, not only in save().
    w = _wb_width(settings.get("workbench_controls_width"))
    settings["workbench_controls_width"] = DEFAULTS["workbench_controls_width"] if w is None else w
    # None is a real value here (the 23.5vw default), anything else clamps.
    rail = settings.get("workbench_rail_width")
    settings["workbench_rail_width"] = (None if rail is None
                                        else _wb_width(rail, WB_RAIL_MIN, WB_RAIL_MAX))
    for k in ("workbench_rail_collapsed", "workbench_controls_collapsed"):
        if not isinstance(settings.get(k), bool):
            settings[k] = DEFAULTS[k]
    layout = str(settings.get("ui_layout")).strip().lower()
    settings["ui_layout"] = layout if layout in _VALID_UI_LAYOUTS else DEFAULTS["ui_layout"]
    return settings


def save(updates: dict) -> bool:
    current = load()
    if "theme" in updates and updates["theme"] in _VALID_THEMES:
        current["theme"] = updates["theme"]
    if "ui_language" in updates and updates["ui_language"] in _VALID_UI_LANGUAGES:
        current["ui_language"] = updates["ui_language"]
    if "default_mode" in updates and updates["default_mode"] in _VALID_MODES:
        current["default_mode"] = updates["default_mode"]
    if "default_window_size" in updates:
        try:
            ws = int(updates["default_window_size"])
            if ws >= 2:
                current["default_window_size"] = ws
        except (ValueError, TypeError):
            pass
    if "file_sort_order" in updates and updates["file_sort_order"] in _VALID_SORT_ORDERS:
        current["file_sort_order"] = updates["file_sort_order"]
    if "time_tag_format" in updates and updates["time_tag_format"] in _VALID_TIME_TAG_FORMATS:
        current["time_tag_format"] = updates["time_tag_format"]
    if "default_concentration_unit" in updates and updates["default_concentration_unit"] in _VALID_CONCEN_UNITS:
        current["default_concentration_unit"] = updates["default_concentration_unit"]
    if "cdc_axis" in updates and updates["cdc_axis"] in ("time", "turn"):
        current["cdc_axis"] = updates["cdc_axis"]
    if "cdc_run_mode" in updates and updates["cdc_run_mode"] in ("auto", "manual"):
        current["cdc_run_mode"] = updates["cdc_run_mode"]
    if "reading_start_timeout_sec" in updates:
        try:
            # Floor of 10 s: anything shorter would fire during a normal
            # handshake and kill working runs. Ceiling keeps a typo from
            # disabling the guard outright.
            secs = int(updates["reading_start_timeout_sec"])
            if 10 <= secs <= 600:
                current["reading_start_timeout_sec"] = secs
        except (ValueError, TypeError):
            pass
    if "device_state_poll_ms" in updates:
        try:
            # Floor of 500 ms: the firmware's main loop is ~174 ms and a STATE
            # reply is one round trip, so polling faster only spends the port on
            # answers that have not changed. Ceiling keeps the readout from going
            # so stale that a press looks like it did nothing.
            ms = int(updates["device_state_poll_ms"])
            if 500 <= ms <= 10000:
                current["device_state_poll_ms"] = ms
        except (ValueError, TypeError):
            pass
    if "default_subfolder" in updates:
        val = updates["default_subfolder"]
        current["default_subfolder"] = val if (isinstance(val, str) and val) or val is None else None
    if "file_table_height" in updates:
        try:
            h = int(updates["file_table_height"])
            if h >= 80:
                current["file_table_height"] = h
        except (ValueError, TypeError):
            pass
    if "max_csv_rows" in updates:
        try:
            n = int(updates["max_csv_rows"])
            if n >= 0:
                current["max_csv_rows"] = n
        except (ValueError, TypeError):
            pass
    if "max_json_rows" in updates:
        try:
            n = int(updates["max_json_rows"])
            if n >= 0:
                current["max_json_rows"] = n
        except (ValueError, TypeError):
            pass
    if "event_log_retention_days" in updates:
        try:
            n = int(updates["event_log_retention_days"])
            if n >= 0:
                current["event_log_retention_days"] = n
        except (ValueError, TypeError):
            pass
    if "chart_height" in updates:
        try:
            h = int(updates["chart_height"])
            if h >= 200:
                current["chart_height"] = h
        except (ValueError, TypeError):
            pass
    if "ui_style" in updates:
        style = str(updates["ui_style"]).strip().lower()
        if style in ("instrument", "classic"):
            current["ui_style"] = style
    if "ui_layout" in updates:
        layout = str(updates["ui_layout"]).strip().lower()
        if layout in _VALID_UI_LAYOUTS:
            current["ui_layout"] = layout
    if "workbench_controls_width" in updates:
        # Clamped, not rejected: below 320 the controller keypad and the
        # reading form stop fitting; above 600 the chart stage gets too
        # narrow on a 1200 px window. A non-number (or a bool) is ignored.
        w = _wb_width(updates["workbench_controls_width"])
        if w is not None:
            current["workbench_controls_width"] = w
    if "workbench_rail_width" in updates:
        v = updates["workbench_rail_width"]
        if v is None:
            current["workbench_rail_width"] = None     # back to the default
        else:
            w = _wb_width(v, WB_RAIL_MIN, WB_RAIL_MAX)
            if w is not None:
                current["workbench_rail_width"] = w

    for bool_key in ("default_normalize", "default_split_sources",
                     "range_expanded_default", "export_expanded_default",
                     "log_section_collapsed", "default_notify",
                     "default_inf_timeout", "merge_directory_picker",
                     "disable_popups", "ai_feedback_enabled",
                     "live_stream_enabled", "session_strip_enabled",
                     "keyboard_shortcuts_enabled",
                     "device_control_enabled", "device_link_enabled",
                     "device_autorange_autosave",
                     "workbench_rail_collapsed", "workbench_controls_collapsed",
                     "music_enabled", "music_shuffle"):
        if bool_key in updates:
            current[bool_key] = bool(updates[bool_key])
    if "log_display_height" in updates:
        try:
            h = int(updates["log_display_height"])
            if h >= 100:
                current["log_display_height"] = h
        except (ValueError, TypeError):
            pass
    for unit_key in ("default_timeout_unit", "default_interval_unit"):
        if unit_key in updates and updates[unit_key] in _VALID_UNITS:
            current[unit_key] = updates[unit_key]
    for num_key in ("default_timeout", "default_interval"):
        if num_key in updates:
            val = updates[num_key]
            if val is None:
                current[num_key] = None
            else:
                try:
                    n = float(val)
                    if n >= 0:
                        current[num_key] = n
                except (ValueError, TypeError):
                    pass
    # Station ids are validated against the catalogue, so a station retired from
    # music.STATIONS can never be written back and left unplayable.
    if "music_station" in updates and music.valid_station_id(updates["music_station"]):
        current["music_station"] = updates["music_station"]
    if "music_source" in updates and updates["music_source"] in _VALID_MUSIC_SOURCES:
        current["music_source"] = updates["music_source"]
    if "music_loop_mode" in updates and updates["music_loop_mode"] in _VALID_LOOP_MODES:
        current["music_loop_mode"] = updates["music_loop_mode"]
    if "music_volume" in updates:
        try:
            v = int(updates["music_volume"])
            current["music_volume"] = max(0, min(100, v))
        except (ValueError, TypeError):
            pass
    if "chart_line_width" in updates:
        try:
            w = int(updates["chart_line_width"])
            current["chart_line_width"] = max(1, min(6, w))
        except (ValueError, TypeError):
            pass
    if "chart_dash_mode" in updates and updates["chart_dash_mode"] in _VALID_CHART_DASH_MODES:
        current["chart_dash_mode"] = updates["chart_dash_mode"]
    if "chart_marker_mode" in updates and updates["chart_marker_mode"] in _VALID_CHART_MARKER_MODES:
        current["chart_marker_mode"] = updates["chart_marker_mode"]
    if "chart_palette" in updates and updates["chart_palette"] in _VALID_CHART_PALETTES:
        current["chart_palette"] = updates["chart_palette"]
    if "chart_ramp_color" in updates:
        raw = updates["chart_ramp_color"]
        if raw in (None, "", "default"):
            current["chart_ramp_color"] = None
        elif isinstance(raw, str) and _HEX_COLOR_RE.fullmatch(raw.strip()):
            current["chart_ramp_color"] = raw.strip().lower()
    if "y_axis_scale_mode" in updates and updates["y_axis_scale_mode"] in _VALID_Y_AXIS_MODES:
        current["y_axis_scale_mode"] = updates["y_axis_scale_mode"]
    for axis_key in ("y_axis_custom_min", "y_axis_custom_max"):
        if axis_key in updates:
            try:
                current[axis_key] = float(updates[axis_key])
            except (ValueError, TypeError):
                pass
    try:
        with open(_path(), "w", encoding="utf-8") as f:
            json.dump(current, f, indent=2)
        return True
    except OSError:
        return False
