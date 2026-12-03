/* Virtual controller — the colorimeter's own keypad, worked from the app.
 *
 * The device has eight buttons and a small screen, and what a button does
 * depends on which screen is up: `menu` saves in Settings, opens the menu in
 * Measure, and dismisses in a message. That mapping is the thing the keypad
 * itself cannot tell you, so this panel's real job is to *label* the buttons for
 * the screen the device is on — pressing them from here is the second half.
 *
 * Everything hangs off one poll of `/device/state`, which answers a STATE line
 * from the firmware (see src/device_link.py). Two rules shape the rest:
 *
 *   * The serial port has exactly one owner. During a reading session that owner
 *     is the logger subprocess, so the whole panel goes unavailable and says so
 *     — the mid-run controls live on the reading panel instead (Rule.md 2.29).
 *   * Polling only runs while the panel is expanded. Opening the panel is what
 *     opens the port, so a user who never opens it never touches the device.
 */

// ── the keypad ──────────────────────────────────────────────────────────────
// Names are the firmware's own (colorimeter.button_map), which is also what the
// BTN: command takes. `cluster` + `slot` place each one where it sits on the
// board, so the panel can be read against the instrument in front of the
// operator without a legend:
//
//        [SELECT]                        [START]
//          ▲          ┌────────┐             [A]
//        ◀   ▶        │ screen │         [B]
//          ▼          └────────┘
//
// — the screen in the middle column being the readout panel, where the PyBadge's
// own display sits.
//
// `glyph` is therefore the PyBadge's own silkscreen label, not a mnemonic for
// the firmware role — B is the button marked B (gain), which is exactly the
// letter the operator's thumb is over. Board mapping is colorimeter.button_map
// keyed by the PyBadge shift-register order (constants.BUTTON): bit0 B, bit1 A,
// bit2 START, bit3 SELECT, bits 4-7 the d-pad.
const DEVICE_BUTTONS = [
    { name: 'menu',  cluster: 'topleft',  glyph: 'SELECT', slot: 'kmenu' },
    { name: 'blank', cluster: 'topright', glyph: 'START',  slot: 'kblank' },
    { name: 'up',    cluster: 'dpad', glyph: '▲', slot: 'kup' },
    { name: 'left',  cluster: 'dpad', glyph: '◀', slot: 'kleft' },
    { name: 'right', cluster: 'dpad', glyph: '▶', slot: 'kright' },
    { name: 'down',  cluster: 'dpad', glyph: '▼', slot: 'kdown' },
    { name: 'itime', cluster: 'ab',   glyph: 'A', slot: 'ka' },
    { name: 'gain',  cluster: 'ab',   glyph: 'B', slot: 'kb' },
];

// What each button does on each device screen. Mirrors the firmware's
// ButtonHandler mode handlers — keep the two in lockstep; a label that lies is
// worse than no label. A missing entry means the button does nothing there.
const DEVICE_BUTTON_FUNCTIONS = {
    MEASURE: {
        blank: ['devctl.fn.blank', 'Blank / unblank'],
        menu:  ['devctl.fn.open_menu', 'Open menu'],
        gain:  ['devctl.fn.gain', 'Cycle gain'],
        itime: ['devctl.fn.itime', 'Cycle integration time'],
        // Right is the one button whose *meaning* differs between device builds,
        // so it is resolved from the firmware's `caps` rather than this table
        // (see deviceButtonFunction). Nothing here.
        // `left` starts the device's HID keyboard fallback here, which types the
        // readings into whichever window has focus. The firmware refuses it from
        // a host press, so it is shown as unavailable rather than offered.
        left:  ['devctl.fn.unavailable_hid', 'Unavailable — starts the device keyboard mode'],
    },
    MENU: {
        up:    ['devctl.fn.prev_item', 'Previous item'],
        down:  ['devctl.fn.next_item', 'Next item'],
        menu:  ['devctl.fn.select', 'Select'],
        left:  ['devctl.fn.select', 'Select'],
        right: ['devctl.fn.select', 'Select'],
    },
    SETTINGS: {
        menu:  ['devctl.fn.save_settings', 'Save settings'],
        left:  ['devctl.fn.back_to_menu', 'Back to menu'],
        up:    ['devctl.fn.increase', 'Increase'],
        down:  ['devctl.fn.decrease', 'Decrease'],
        right: ['devctl.fn.next_field', 'Next field'],
        itime: ['devctl.fn.cycle_unit', 'Cycle unit'],
        blank: ['devctl.fn.revert', 'Revert to saved'],
        gain:  ['devctl.fn.timeout_none', 'Timeout: none'],
    },
    CONCENTRATION: {
        menu:  ['devctl.fn.save_concentration', 'Save concentration'],
        blank: ['devctl.fn.unit_or_reset', 'Cycle unit / reset value'],
        up:    ['devctl.fn.plus_1', '+1'],
        down:  ['devctl.fn.minus_1', '−1'],
        right: ['devctl.fn.plus_10', '+10'],
        left:  ['devctl.fn.minus_10', '−10'],
        itime: ['devctl.fn.plus_100', '+100'],
        gain:  ['devctl.fn.minus_100', '−100'],
    },
    // Sensor Cal (ButtonHandler._handle_calibration_mode). Only three keys do
    // anything, and that is deliberate on the device: gain and integration time
    // change what a channel counts, so pressing one here would make the factors
    // on screen describe a state the sensors are no longer in.
    //
    // A mode missing from this table renders EVERY key as "No effect" and dims
    // the whole pad, which is what happened to Sensor Cal before this entry
    // existed — the screen was live and taking presses, and the panel said the
    // keypad was dead.
    CALIBRATION: {
        menu:  ['devctl.fn.run_calibration', 'Calibrate'],
        blank: ['devctl.fn.clear_factors', 'Clear factors'],
        left:  ['devctl.fn.back_to_menu', 'Back to menu'],
    },
    MESSAGE: { _any: ['devctl.fn.dismiss', 'Dismiss'] },
    ABORT:   { _any: ['devctl.fn.dismiss', 'Dismiss'] },
};

// CALIBRATION above is the multi-channel build's Sensor Cal, which MEASURES its
// factors (capability "calauto"). The UV build has the same mode number but a
// different screen: its three channels look at different wavelengths on purpose,
// so nothing can be derived and the operator types the factors instead. Same
// mode, two keypads — resolved from `caps` in deviceButtonFunction, the way
// Right in MEASURE is.
//
// Without this the panel labelled Menu "Calibrate" (it does nothing there) and
// called every key that steps a factor "No effect", over a screen taking all of
// them. Mirrors ButtonHandler._handle_calibration_mode on open-uv.
const DEVICE_CALIBRATION_MANUAL = {
    up:    ['devctl.fn.factor_up', 'Factor +0.01'],
    down:  ['devctl.fn.factor_down', 'Factor \u22120.01'],
    itime: ['devctl.fn.factor_up_coarse', 'Factor +0.1'],
    gain:  ['devctl.fn.factor_down_coarse', 'Factor \u22120.1'],
    blank: ['devctl.fn.factor_reset', 'Reset to 1.000'],
    right: ['devctl.fn.next_factor', 'Next factor'],
    left:  ['devctl.fn.back_to_menu', 'Back to menu'],
};

// True on a build that measures its own factors, false on one that is typed.
function deviceDerivesCalibration(state) {
    return (state.caps || []).indexOf('calauto') !== -1;
}

// Screen names as the operator sees them.
const DEVICE_MODE_LABELS = {
    MEASURE: ['devctl.mode.measure', 'Measure'],
    MENU: ['devctl.mode.menu', 'Menu'],
    SETTINGS: ['devctl.mode.settings', 'Settings'],
    CONCENTRATION: ['devctl.mode.concentration', 'Concentration'],
    CALIBRATION: ['devctl.mode.calibration', 'Sensor Cal'],
    MESSAGE: ['devctl.mode.message', 'Message'],
    ABORT: ['devctl.mode.abort', 'Halted'],
};

let deviceState = null;
let devicePollTimer = null;
let devicePollInFlight = false;
let deviceKeypadBuilt = false;
// Channels the operator has ticked but not applied yet. Null means "follow the
// device" — without it every poll would undo a half-made selection.
let devicePendingChannels = null;

function deviceControlEnabled() {
    return typeof USER_SETTINGS === 'undefined' || USER_SETTINGS.device_control_enabled !== false;
}

// The connection switch beside the status strip. Distinct from the setting
// above: that one hides the feature, this one decides whether the app may hold
// the port while the panel is open — the state to be in when a firmware update
// or a serial monitor wants the device.
function deviceLinkEnabled() {
    const box = document.getElementById('devctl-link-toggle');
    if (box) return box.checked;
    return typeof USER_SETTINGS === 'undefined' || USER_SETTINGS.device_link_enabled !== false;
}

function devicePollInterval() {
    const ms = (typeof USER_SETTINGS !== 'undefined') ? USER_SETTINGS.device_state_poll_ms : null;
    return (typeof ms === 'number' && ms >= 500) ? ms : 1500;
}

function deviceControlExpanded() {
    const collapse = document.getElementById('device-control-collapse');
    return !!collapse && !collapse.classList.contains('collapsed');
}

// ── panel lifecycle ─────────────────────────────────────────────────────────

function toggleDeviceController() {
    toggleFolderList('device-control-collapse', 'device-control-chevron');
    if (deviceControlExpanded()) {
        startDevicePolling();
    } else {
        stopDevicePolling();
    }
}

// Flipping the switch: on resumes the poll, off stops it and releases the port
// rather than leaving it to the 30 s idle reaper — someone who turns this off is
// usually about to give the port to something else, and a switch that appears to
// do nothing for half a minute is a switch that gets flipped again.
function onDeviceLinkToggle() {
    const enabled = deviceLinkEnabled();
    if (typeof saveUserSetting === 'function') saveUserSetting('device_link_enabled', enabled);
    if (enabled) {
        if (deviceControlExpanded()) startDevicePolling();
        return;
    }
    stopDevicePolling();
    releaseDeviceLink();
    setDeviceControlStatus('offline', t('devctl.link_off', 'Not connected — the port is free'));
}

// Re-apply the three controller settings after App Settings is saved: show or
// hide the panel, move the connection switch to the saved position, and restart
// the poll so a new interval takes effect. Turning the link (or the whole
// feature) off frees the port straight away, as the switch itself does.
function applyDeviceControlSettings() {
    const section = document.getElementById('device-control-section');
    if (!section) return;
    const featureOn = deviceControlEnabled();
    section.classList.toggle('hidden', !featureOn);
    const linkToggle = document.getElementById('devctl-link-toggle');
    const wasLinked = deviceLinkEnabled();
    if (linkToggle && typeof USER_SETTINGS !== 'undefined') {
        linkToggle.checked = USER_SETTINGS.device_link_enabled !== false;
    }
    const polling = !!devicePollTimer;
    stopDevicePolling();
    if (featureOn && deviceLinkEnabled()) {
        if (polling || deviceControlExpanded()) startDevicePolling();
        return;
    }
    // Release only when this save actually took the port away: a poll was
    // running, or the switch went from on to off.
    if (polling || (wasLinked && !deviceLinkEnabled())) {
        releaseDeviceLink();
        setDeviceControlStatus('offline', t('devctl.link_off', 'Not connected — the port is free'));
    }
}

async function releaseDeviceLink() {
    try {
        await fetch('/device/disconnect', { method: 'POST' });
    } catch (err) {
        // Nothing to tell the user: the reaper drops the port regardless, and
        // this runs while they are switching away from the device.
    }
}

function startDevicePolling() {
    if (devicePollTimer) return;
    // The switch is checked here rather than at every call site, so no path can
    // start a poll behind the user's back.
    if (!deviceLinkEnabled()) {
        setDeviceControlStatus('offline', t('devctl.link_off', 'Not connected — the port is free'));
        return;
    }
    pollDeviceState();
    devicePollTimer = setInterval(pollDeviceState, devicePollInterval());
}

function stopDevicePolling() {
    if (!devicePollTimer) return;
    clearInterval(devicePollTimer);
    devicePollTimer = null;
}

async function pollDeviceState() {
    // One request at a time: a slow reply must not queue a second poll behind it
    // and turn a busy port into a backlog of stale answers.
    if (devicePollInFlight) return;
    devicePollInFlight = true;
    try {
        const res = await fetch('/device/state');
        const data = await res.json();
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        if (data.status !== 'success' || !data.state) {
            setDeviceControlStatus('offline', data.message ||
                t('devctl.offline', 'No colorimeter found'));
            return;
        }
        applyDeviceState(data.state);
    } catch (err) {
        setDeviceControlStatus('offline', t('devctl.offline', 'No colorimeter found'));
    } finally {
        devicePollInFlight = false;
    }
}

// ── rendering ───────────────────────────────────────────────────────────────

function setDeviceControlStatus(kind, text) {
    const strip = document.getElementById('device-control-status');
    const label = document.getElementById('device-control-status-text');
    const body = document.getElementById('device-control-body');
    if (!strip || !label || !body) return;
    strip.classList.remove('devctl-status--live', 'devctl-status--busy', 'devctl-status--offline');
    strip.classList.add(`devctl-status--${kind}`);
    label.textContent = text;
    // The body stays up while offline would show a frozen snapshot as if it were
    // live, so hide it whenever the device is not answering.
    body.classList.toggle('hidden', kind !== 'live');
    // A device that stopped answering may be a *different* device (or the same
    // one rebooted with another calibrations.json) by the time it answers again,
    // so the menu is re-asked for rather than redrawn from the old list.
    if (kind !== 'live') {
        deviceState = null;
        deviceMenuItems = null;
        deviceConcUnits = null;
        deviceTimingUnits = null;
        // Same reasoning for the factors: the device that comes back may be a
        // different one, or the same one rebooted back to its configuration.json.
        deviceCalibFactors = null;
        deviceCalibSaved = null;
        deviceCalibDrive = null;
        deviceCalibRevision = null;
        deviceUvChannels = null;
        deviceSensorCfg = null;
        deviceSensorCfgSeen = null;
        // The device that comes back may have rebooted into a fresh power-on
        // auto range, which is worth one more attempt.
        deviceBootRangeSaveTried = false;
    }
}

function applyDeviceState(state) {
    deviceState = state;
    setDeviceControlStatus('live', t('devctl.connected', 'Connected'));
    renderDeviceReadout(state);
    renderDeviceKeypad(state);
    renderDeviceChannels(state);
    renderDeviceUvChannel(state);
    renderDeviceSensorConfig(state);
    renderDeviceMenu(state);
    renderDeviceConcentration(state);
    renderDeviceTiming(state);
    renderDeviceCalibration(state);
}

function renderDeviceReadout(state) {
    // The calibration screen is called Sensor Cal where the device derives its
    // factors and Cal Factor where they are typed — the device's own menu says
    // so, and the panel's title line has to agree with the entry the menu bar
    // marks as open.
    const modeLabel = (state.mode === 'CALIBRATION' && !deviceDerivesCalibration(state))
        ? ['devctl.mode.cal_factor', 'Cal Factor']
        : DEVICE_MODE_LABELS[state.mode];
    $text('devctl-mode', modeLabel ? t(modeLabel[0], modeLabel[1]) : (state.mode || '—'));
    // The UV build reads one spectral channel of its sensor at a time, and which
    // one is part of what the measurement *is* — so it rides on that line rather
    // than claiming a row the other builds would leave empty.
    const measurement = state.meas || '—';
    $text('devctl-meas', state.uvchan ? `${measurement} · ${state.uvchan}` : measurement);

    // Values carry their unit when there is one, and are per channel, so they are
    // tagged with the channel they came from — "0.412 @0" is the only form that
    // stays readable when the channel set changes underneath.
    const values = state.vals || [];
    const channels = state.chans || [];
    const units = state.units || '';
    $text('devctl-vals', values.length
        ? values.map((v, i) => `${v}${units ? ' ' + units : ''}${channels[i] != null ? ' @' + channels[i] : ''}`).join('   ')
        : '—');

    let blank = t('devctl.blank_na', 'Not needed');
    if (state.needsblank) {
        blank = state.blanked ? t('devctl.blank_done', 'Blanked')
                              : t('devctl.blank_missing', 'Not blanked');
    }
    // Gain and integration time per sensor, with the one the buttons act on
    // marked the way the device marks it on its own screen. Without this the
    // operator has to press and watch the numbers to find out what moved — and
    // on the builds with no channel panel there was nowhere to read them at all.
    const gains = state.gains || [];
    const itimes = state.itimes || [];
    const selected = state.sel;
    $text('devctl-settings', gains.length
        ? gains.map((gain, i) => {
            const mark = (i === selected) ? '|' : '';
            return `${mark}${deviceSensorTag(state, i)} ${gain || '?'}·${itimes[i] || '?'}`;
        }).join('   ')
        : '—');

    $text('devctl-blank', blank);
    // Charge first, voltage beside it. Older firmware sends only the voltage,
    // and sends bat=0.00 (not empty) before its first battery reading.
    const volts = parseFloat(state.bat) > 0 ? `${state.bat} V` : '';
    // The device owns the low threshold and says so in batlow; the words
    // carry the warning, the colour only repeats it.
    const low = state.batlow === 1;
    const reading = Number.isInteger(state.batpct)
        ? `${state.batpct} %${volts ? ` · ${volts}` : ''}`
        : (volts || '—');
    $text('devctl-bat', low
        ? `${reading} · ${t('devctl.battery_low', 'Charge now')}`
        : reading);
    $toggleClass('devctl-bat', 'devctl-value--low', low);
}

// The firmware keeps the gain / integration-time target on the DEVICE, not on
// the screen (colorimeter.selected_sensor), and steps it with Right:
// none -> first sensor -> … -> none. "None" is a real position: the two buttons
// then act on every sensor at once. So the label has to name the current target
// — "Cycle gain" alone would leave the operator guessing which cuvette moved.
function deviceSensorTag(state, index) {
    const channels = state.chans || [];
    if (channels[index] != null) return `@${channels[index]}`;
    return `#${index + 1}`;   // builds with fixed sensors report no channel list
}

function deviceGainTarget(state) {
    const selected = state.sel;
    if (selected === null || selected === undefined || selected === '') {
        return t('devctl.target_all', 'all sensors');
    }
    return deviceSensorTag(state, selected);
}

function deviceButtonFunction(state, name) {
    // Raw Count is the screen where gain and integration time are dialled in,
    // so leaving it is what commits them for the run — "Open menu" names the
    // mechanism rather than what the operator is doing. Session-scoped only:
    // the device cannot rewrite configuration.json, because CircuitPython mounts
    // its filesystem read-only while code.py runs.
    if (state.mode === 'MEASURE' && name === 'menu' && state.meas === 'Raw Count') {
        return ['devctl.fn.save_settings', 'Save settings'];
    }
    // Blank in MEASURE toggled on every build until `reblank`: a press on a
    // blanked device dropped it back to "not blanked". Builds announcing it take
    // a fresh blank on every press instead, and a toggle label would lie there.
    if (state.mode === 'MEASURE' && name === 'blank'
            && (state.caps || []).indexOf('reblank') !== -1) {
        return ['devctl.fn.reblank', 'Take a new blank'];
    }
    // Right in MEASURE mode is not the same control on every device: on the
    // multi-sensor builds it picks which sensor gain/integration time act on, on
    // the UV build it steps the sensor's own spectral channel, and on the plain
    // build it does nothing. The firmware says which in `caps`, so the label
    // comes from there instead of from a version guess.
    if (state.mode === 'MEASURE' && name === 'right') {
        const caps = state.caps || [];
        if (caps.indexOf('uvchannel') !== -1) return ['devctl.fn.next_uv_channel', 'Next spectral channel'];
        if (caps.indexOf('selsensor') !== -1) return ['devctl.fn.next_sensor', 'Next sensor'];
        return null;
    }
    if (state.mode === 'CALIBRATION' && !deviceDerivesCalibration(state)) {
        // "Next factor", not "next channel": what one entry of the array means
        // is a spectral channel on the UV build, a sensor position on the
        // two-sensor one, and the single sensor on the plain one — the panel
        // labels the fields themselves from CALIBTAGS? for that reason. With
        // only one factor there is nothing to move between, so the key really
        // does nothing and is left unlabelled rather than promised.
        if (name === 'right' && (state.rcf || []).length < 2) return null;
        return DEVICE_CALIBRATION_MANUAL[name] || null;
    }
    const table = DEVICE_BUTTON_FUNCTIONS[state.mode];
    if (!table) return null;
    return table[name] || table._any || null;
}

// Suffix appended to a button's label at render time, for the controls whose
// meaning depends on the device's current selection rather than on its screen.
function deviceButtonTargetSuffix(state, name) {
    if (state.mode !== 'MEASURE') return '';
    const caps = state.caps || [];
    if (caps.indexOf('selsensor') === -1) return '';
    if (name === 'gain' || name === 'itime') {
        return ` — ${deviceGainTarget(state)}`;
    }
    if (name === 'right') {
        return ` (${t('devctl.target_now', 'now')}: ${deviceGainTarget(state)})`;
    }
    return '';
}

function renderDeviceKeypad(state) {
    if (!deviceKeypadBuilt) buildDeviceKeypad();
    for (const button of DEVICE_BUTTONS) {
        const el = document.getElementById(`devctl-btn-${button.name}`);
        if (!el) continue;
        const fn = deviceButtonFunction(state, button.name);
        const unavailable = fn && fn[0] === 'devctl.fn.unavailable_hid';
        const label = (fn ? t(fn[0], fn[1]) : t('devctl.fn.none', 'No effect here'))
            + (fn ? deviceButtonTargetSuffix(state, button.name) : '');
        el.disabled = !fn || unavailable;
        el.classList.toggle('devctl-btn--idle', !fn || unavailable);
        // The key face is a keycap: the board's mark plus the function. The
        // firmware's own name for the button (`menu`, `itime`) rides in the hint
        // instead, which is where it is wanted — when matching this panel
        // against a firmware handler or a log line, not while pressing keys.
        el.setAttribute('data-hint', `${button.name} · ${label}`);
        el.setAttribute('aria-label', `${button.name}: ${label}`);
        setDeviceButtonLabel(el, label);
    }
}

// A key is a fixed box and its label is one line, so a label wider than the box
// is scrolled through it on a loop rather than wrapped or clipped. Two copies
// chase each other so the loop has no blank sweep; the shift is one copy plus
// the gap between them, which is what makes the wrap invisible.
const DEVICE_MARQUEE_SPEED = 18;    // px per second — a reading pace, not a ticker
const DEVICE_MARQUEE_GAP = 28;      // px between the two copies; matches the CSS

function setDeviceButtonLabel(el, label) {
    const fnEl = el.querySelector('.devctl-btn-fn');
    if (!fnEl) return;
    // The label is its own cache key: re-writing an unchanged one on every poll
    // would restart the animation every 1.5 s and the text would never get far
    // enough to be read. It also keeps the measuring reflow off the poll path.
    if (fnEl.dataset.label === label) return;

    fnEl.dataset.label = label;
    fnEl.classList.remove('devctl-btn-fn--scroll');
    const track = document.createElement('span');
    track.className = 'devctl-btn-fn-track';
    const copy = document.createElement('span');
    copy.textContent = label;
    track.appendChild(copy);
    fnEl.innerHTML = '';
    fnEl.appendChild(track);

    const room = fnEl.clientWidth;
    const width = copy.offsetWidth;
    // Zero room means the panel is not laid out yet (collapsed, or hidden while
    // offline). Forget the cache rather than deciding it fits — the next render
    // with the panel open measures for real.
    if (!room) { delete fnEl.dataset.label; return; }
    if (width <= room) return;

    const second = copy.cloneNode(true);
    second.setAttribute('aria-hidden', 'true');
    track.appendChild(second);
    const shift = width + DEVICE_MARQUEE_GAP;
    fnEl.style.setProperty('--devctl-marquee-shift', `${shift}px`);
    fnEl.style.setProperty('--devctl-marquee-time', `${(shift / DEVICE_MARQUEE_SPEED).toFixed(1)}s`);
    fnEl.classList.add('devctl-btn-fn--scroll');
}

// Which labels overflow depends on the key width, and that steps with the
// window. Drop the caches and re-measure once the resize settles.
function remeasureDeviceLabels() {
    for (const button of DEVICE_BUTTONS) {
        const el = document.getElementById(`devctl-btn-${button.name}`);
        const fnEl = el && el.querySelector('.devctl-btn-fn');
        if (fnEl) delete fnEl.dataset.label;
    }
    if (deviceState) renderDeviceKeypad(deviceState);
}

function buildDeviceKeypad() {
    for (const cluster of ['topleft', 'topright', 'dpad', 'ab']) {
        const host = document.getElementById(`devctl-${cluster}`);
        if (!host) continue;
        host.innerHTML = DEVICE_BUTTONS
            .filter(b => b.cluster === cluster)
            .map(b => `
                <button type="button" id="devctl-btn-${b.name}" class="devctl-btn devctl-btn--${b.slot}"
                        onclick="pressDeviceButton('${b.name}')">
                    <span class="devctl-btn-glyph" aria-hidden="true">${b.glyph}</span>
                    <span class="devctl-btn-fn"></span>
                </button>`)
            .join('');
    }
    deviceKeypadBuilt = true;
}

// ── actions ─────────────────────────────────────────────────────────────────

async function pressDeviceButton(name) {
    const el = document.getElementById(`devctl-btn-${name}`);
    if (el) el.disabled = true;
    try {
        const res = await fetch('/device/button', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ button: name }),
        });
        const data = await res.json();
        if (data.status === 'success') {
            // The press may have changed the screen, so a button set drawn for
            // the old one is wrong immediately. The route hands back the new
            // state with the ACK precisely so there is no window where it is.
            // A half-made channel selection is left alone — no button changes
            // channels, so discarding it here would only lose the user's work.
            if (data.state) applyDeviceState(data.state);
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        showDeviceControlError(data.message || t('devctl.press_failed', 'The device refused that button'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        // Whatever happened, the next poll re-derives which buttons are live.
        if (deviceState) renderDeviceKeypad(deviceState);
    }
}

function showDeviceControlError(message) {
    // Only ever called for something the user just did, never for a background
    // poll — a controller that pops an alert every 1.5 s while the cable is out
    // is unusable. Honours "Disable popups" the same way the rest of the app does.
    if (typeof Swal === 'undefined' || getBtnChecked('no-swal-checkbox')) {
        setDeviceControlStatus('offline', message);
        return;
    }
    Swal.fire({ icon: 'error', title: t('devctl.error_title', 'Device controller'), text: message });
}

// ── what the drive would restore ────────────────────────────────────────────
// The device cannot write its own configuration.json, so every setting the
// panel changes is runtime-only until the host writes it. These two say whether
// what is running is also what the next power cycle brings back — the one thing
// the numbers themselves cannot tell an operator.
//
// Read once and then only after a write: it is a file on a USB volume, and the
// 1.5 s poll has no business touching it. `null` means "not looked yet".
let deviceSavedConfig = null;
let deviceSavedDrive = null;
let deviceSavedPending = false;

async function loadDeviceSavedConfig() {
    if (deviceSavedPending) return;
    deviceSavedPending = true;
    try {
        const res = await fetch('/device/config/saved');
        const data = await res.json();
        if (data.status === 'success') {
            deviceSavedConfig = data.saved || {};
            deviceSavedDrive = data.drive || null;
            if (deviceState) {
                renderDeviceChannels(deviceState);
                renderDeviceUvChannel(deviceState);
                renderDeviceSensorConfig(deviceState);
            }
        }
    } catch (err) {
        /* retried the next time a panel needs it */
    } finally {
        deviceSavedPending = false;
    }
}

// Forget it after a write, and after a reboot: the device that comes back may be
// a different one, or the same one with a file someone edited on the drive.
function forgetDeviceSavedConfig() {
    deviceSavedConfig = null;
    deviceSavedDrive = null;
}

// The note under a Save button. `unsaved` decides the wording and the warning
// colour; the drive is named because an operator with two boards plugged in has
// no other way to tell which one was written.
function drawSavedNote(id, unsaved, savedText) {
    const note = document.getElementById(id);
    if (!note) return;
    note.classList.toggle('devctl-caveat--warn', unsaved && !!deviceSavedDrive);
    if (!deviceSavedDrive) {
        note.textContent = t('devctl.saved_no_drive',
            'No CIRCUITPY drive mounted — this cannot be saved and will be lost at the next power cycle.');
    } else if (unsaved) {
        note.textContent = `${t('devctl.saved_not_yet',
            'Not saved — the device will lose this at the next power cycle.')} ${deviceSavedDrive}`;
    } else {
        note.textContent = `${savedText} ${deviceSavedDrive}`;
    }
}

// One shape for both Saves: write, then let go of the port. The board reloads on
// the write and reboots, so the handle the app holds is about to be a handle to
// a device that is not there; the poll picks the new one up on its own.
async function saveDeviceSetting(url, button, failureText) {
    $disabled(button, true);
    try {
        const res = await fetch(url, { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            forgetDeviceSavedConfig();
            setDeviceControlStatus('offline', t('devctl.saved_reloading',
                'Saved — the device is restarting'));
            // Left disabled: the board is rebooting, and a second press in that
            // window is a write to a drive that is going away. The next poll
            // re-enables it if there is still something to save.
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
        } else {
            showDeviceControlError(data.message || failureText);
        }
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    }
    // Only on the paths that changed nothing.
    $disabled(button, false);
}

// ── active channels ─────────────────────────────────────────────────────────

function deviceSupportsChannels(state) {
    return (state.caps || []).indexOf('channels') !== -1 && (state.maxchan || 0) > 1;
}

function renderDeviceChannels(state) {
    const panel = document.getElementById('devctl-channels');
    const boxes = document.getElementById('devctl-channel-boxes');
    const apply = document.getElementById('devctl-channels-apply');
    if (!panel || !boxes || !apply) return;
    if (!deviceSupportsChannels(state)) {
        panel.classList.add('hidden');
        return;
    }
    panel.classList.remove('hidden');

    // First sight of the panel is what asks the drive what it holds; after that
    // only a write changes the answer.
    if (deviceSavedConfig === null) loadDeviceSavedConfig();

    const deviceChannels = state.chans || [];
    renderDeviceChannelsPending(deviceChannels);
    renderDeviceChannelsSaved(deviceChannels);

    // A half-made selection is the user's, not the device's. Leave the boxes
    // alone until it is applied or a press resets it, or the poll would tick the
    // checkboxes back every 1.5 s while they are being used.
    if (devicePendingChannels) {
        apply.disabled = !devicePendingChannels.length;
        return;
    }

    const gains = state.gains || [];
    const itimes = state.itimes || [];
    boxes.innerHTML = '';
    for (let channel = 0; channel < state.maxchan; channel++) {
        const onDevice = deviceChannels.indexOf(channel);
        const label = document.createElement('label');
        label.className = 'devctl-channel';

        const box = document.createElement('input');
        box.type = 'checkbox';
        box.value = String(channel);
        box.checked = onDevice !== -1;
        box.addEventListener('change', onDeviceChannelToggle);

        const id = document.createElement('span');
        id.className = 'devctl-channel-id';
        id.textContent = `@${channel}`;

        // Gain and integration time are only known for channels the device has a
        // sensor open on; an unticked channel has no settings to show yet. Set as
        // text, not markup — it is device output, and this panel is the one place
        // a garbled serial line reaches the DOM.
        const detail = document.createElement('span');
        detail.className = 'devctl-channel-detail';
        // The gain / integration-time buttons act on this one: say so here as
        // well, since this panel is where those two values are read.
        const isTarget = onDevice !== -1 && onDevice === state.sel;
        detail.textContent = onDevice === -1 ? '' :
            `${gains[onDevice] || '?'} · ${itimes[onDevice] || '?'}${isTarget ? '  ◀' : ''}`;
        label.classList.toggle('devctl-channel--target', isTarget);

        label.append(box, id, detail);
        boxes.appendChild(label);
    }
    apply.disabled = true;
}

// Say when the boxes no longer describe the device.
//
// Unticking a channel stops the poll redrawing the boxes (devicePendingChannels
// above) so a half-made selection is not clobbered mid-edit — but that leaves
// the panel showing a channel set the device is not using, with nothing to
// distinguish "off" from "about to be turned off". An operator who unticked @2
// then went to calibrate got refused for a channel they believed was already
// out, and the only clue was the Apply button they had not pressed.
//
// Built in JS rather than a data-i18n element: it names the device's channels,
// which change, and the i18n pass sets textContent from a fixed catalog string.
function renderDeviceChannelsPending(deviceChannels) {
    const note = document.getElementById('devctl-channels-pending');
    if (!note) return;
    const staged = devicePendingChannels;
    const differs = !!staged && (
        staged.length !== deviceChannels.length ||
        staged.some((channel, i) => channel !== deviceChannels[i]));
    note.classList.toggle('hidden', !differs);
    if (!differs) return;
    const inUse = deviceChannels.length
        ? deviceChannels.map(channel => `@${channel}`).join(' ')
        : t('devctl.channels_pending_none', 'none');
    note.textContent = `${t('devctl.channels_pending',
        'Not sent yet — the device is still using')} ${inUse}. ${t('devctl.channels_pending_apply',
        'Press Apply channels to change it.')}`;
}

// Whether the channels the device is RUNNING (not the ticked boxes) are the ones
// the drive would restore.
//
// Deliberately the device's set: Save writes what is in force, so a note that
// tracked the boxes would promise to save a selection nobody applied.
function renderDeviceChannelsSaved(deviceChannels) {
    const saved = deviceSavedConfig ? deviceSavedConfig.active_channels : undefined;
    const known = Array.isArray(saved);
    const unsaved = !known
        ? deviceChannels.length > 0
        : (saved.length !== deviceChannels.length
            || saved.some((channel, i) => channel !== deviceChannels[i]));
    drawSavedNote('devctl-channels-saved', unsaved,
        t('devctl.channels_saved', 'These are the channels the device starts on.'));
    // Nothing to write when there is no drive, nothing to write when the file
    // already says this, and nothing to write when the device reported no
    // channels at all.
    $disabled('devctl-channels-save',
        !deviceSavedDrive || !unsaved || !deviceChannels.length);
}

function saveDeviceChannels() {
    saveDeviceSetting('/device/channels/save', 'devctl-channels-save',
        t('devctl.channels_save_failed', 'The channels could not be saved to the device'));
}

// ── the UV build's spectral channel ─────────────────────────────────────────
// One sensor with three photodiodes (UVA / UVB / UVC), not a multiplexer, so
// this is a choice of one channel rather than a set of active ones — a row of
// radio-style buttons, not checkboxes, and no "pending" state to protect: one
// press is the whole edit, so it is sent on the press.
//
// Two capabilities, because two generations of firmware answer here. "uvchannel"
// says only that Right cycles the channel, and on that build the panel stays the
// readout it has always been. "uvchanset" says UVCHAN: will set it outright, and
// that is what turns the readout into a selector — an operator after UVC should
// not have to press Next until it comes round.

let deviceUvChannels = null;     // null = not asked for on this connection
let deviceUvChannelPending = false;

function deviceSupportsUvChannel(state) {
    return (state.caps || []).indexOf('uvchannel') !== -1;
}

function deviceSupportsUvChannelSet(state) {
    return (state.caps || []).indexOf('uvchanset') !== -1;
}

function renderDeviceUvChannel(state) {
    const panel = document.getElementById('devctl-uvchannel');
    if (!panel) return;
    if (!deviceSupportsUvChannel(state)) {
        panel.classList.add('hidden');
        return;
    }
    panel.classList.remove('hidden');
    if (deviceSavedConfig === null) loadDeviceSavedConfig();

    const channel = state.uvchan || '';
    $text('devctl-uvchannel-current', channel || '—');

    // The note says how the channel is changed, and that differs by build.
    const note = document.getElementById('devctl-uvchannel-note');
    if (note) {
        note.textContent = deviceSupportsUvChannelSet(state)
            ? t('devctl.uvchannel_note_set',
                'Pick one, or cycle it on the device with Right. Runtime only until it is saved.')
            : t('devctl.uvchannel_note',
                'Cycled on the device with Right. Runtime only until it is saved.');
    }

    if (deviceSupportsUvChannelSet(state)) {
        if (deviceUvChannels === null) {
            loadDeviceUvChannels();
        } else {
            drawDeviceUvChannels(channel);
        }
    } else {
        const strip = document.getElementById('devctl-uvchannel-boxes');
        if (strip) {
            strip.innerHTML = '';
            strip.classList.add('hidden');
        }
    }

    const saved = deviceSavedConfig ? deviceSavedConfig.channel : undefined;
    const unsaved = !!channel && saved !== channel;
    drawSavedNote('devctl-uvchannel-saved', unsaved,
        t('devctl.uvchannel_saved', 'This is the channel the device starts on.'));
    $disabled('devctl-uvchannel-save', !deviceSavedDrive || !unsaved || !channel);
}

// The names come from the device (UVCHAN?), not from a UVA/UVB/UVC table here:
// the panel already labels its calibration fields from CALIBTAGS? for the same
// reason, and a build that grows a fourth photodiode should not need this file
// edited to show it.
async function loadDeviceUvChannels() {
    if (deviceUvChannelPending) return;
    deviceUvChannelPending = true;
    try {
        const res = await fetch('/device/uvchannel');
        const data = await res.json();
        if (data.status === 'success' && Array.isArray(data.channels)) {
            deviceUvChannels = data.channels;
            if (deviceState) drawDeviceUvChannels(deviceState.uvchan || '');
        }
        // A failure leaves the list null so the next poll asks again.
    } catch (err) {
        /* same: retried by the next poll */
    } finally {
        deviceUvChannelPending = false;
    }
}

// A row of chips drawn on every state poll. Rebuilt only when the list itself
// changes; otherwise the existing buttons are returned for an in-place update.
// Rebuilding every 1.5 s dropped a keyboard user's focus to <body> (§2.36).
function syncDeviceChipRow(host, names, build) {
    const key = JSON.stringify(names);
    if (host.dataset.chips !== key || host.children.length !== names.length) {
        host.innerHTML = '';
        names.forEach((name, index) => host.appendChild(build(name, index)));
        host.dataset.chips = key;
    }
    return Array.from(host.children);
}

function drawDeviceUvChannels(current) {
    const strip = document.getElementById('devctl-uvchannel-boxes');
    if (!strip || !deviceUvChannels) return;
    strip.classList.remove('hidden');
    const buttons = syncDeviceChipRow(strip, deviceUvChannels, (name) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'devctl-menu-item';
        // textContent, not innerHTML: this is device output, and the controller
        // is the one place a garbled serial line reaches the DOM.
        button.textContent = name;
        button.addEventListener('click', () => setDeviceUvChannel(name));
        return button;
    });
    buttons.forEach((button, index) => {
        const name = deviceUvChannels[index];
        button.classList.toggle('devctl-menu-item--open', name === current);
        // Only the in-flight request disables a chip, never "this one is already
        // selected". The blanket :disabled rule is (0,11,1) and repaints the
        // fill grey, so disabling the live channel would strip the --open mark
        // off the one chip the mark exists for. Re-picking the current channel
        // is a harmless no-op on the device, exactly as re-opening the current
        // entry is on the menu bar.
        button.disabled = deviceUvChannelPending;
        button.setAttribute('data-hint',
            `${t('devctl.uvchannel_pick_hint', 'Measure on this spectral channel')} — ${name}`);
    });
}

async function setDeviceUvChannel(name) {
    if (deviceUvChannelPending) return;
    deviceUvChannelPending = true;
    drawDeviceUvChannels(name);   // disables the row while the press is in flight
    try {
        const res = await fetch('/device/uvchannel', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channel: name }),
        });
        const data = await res.json();
        if (data.status === 'success') {
            deviceUvChannelPending = false;
            if (data.state) applyDeviceState(data.state);
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
        } else {
            showDeviceControlError(data.message || t('devctl.uvchannel_failed',
                'The device refused that spectral channel'));
        }
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    }
    deviceUvChannelPending = false;
    if (deviceState) drawDeviceUvChannels(deviceState.uvchan || '');
}

function saveDeviceUvChannel() {
    saveDeviceSetting('/device/uvchannel/save', 'devctl-uvchannel-save',
        t('devctl.uvchannel_save_failed', 'The channel could not be saved to the device'));
}

// ── the sensors' gain and integration time ──────────────────────────────────
// Never set from here. Gain and integration time are dialled in on the device's
// Raw Count screen — the panel's own keypad presses those keys — or picked by
// the device itself on Auto (AUTORANGE, below). What the host adds is the one
// thing the device cannot do for itself: make the result outlive a power cycle,
// by writing configuration.json on the CIRCUITPY drive.
//
// The KEYS differ per build (`gain`/`integration_time`, `gain_sensor_90`,
// `gain_sensor_<channel>`), so they come from the device (SENSCFG?) and are
// written back verbatim. Nothing here assembles a key name; a host that guessed
// would write one the firmware never reads, and the setting would simply not
// stick with nothing on screen to point at.

let deviceSensorCfg = null;      // {settings, saved, drive} — null = not asked yet
let deviceSensorCfgSeen = null;  // the STATE signature the cache above was read at
let deviceSensorCfgPending = false;

// What the sensors are set to, as one comparable string.
//
// The keyed settings cost a serial round trip, so they are cached — but the
// cache holds BOTH halves of the comparison, and the running half goes stale the
// moment the operator turns the gain on the device. It did: the panel kept the
// values from its first read, they still matched the file, and Save stayed
// greyed out however many times the gain was changed.
//
// The other panels do not have this problem because they cache only the *saved*
// half and read the running half from the 1.5 s poll. STATE carries `gains`,
// `itimes` and `chans` on every one of those polls, so the change is already on
// the wire — this turns it into the signal to re-read the keyed settings, and
// costs nothing until something actually moves.
function deviceSensorSignature(state) {
    return [
        (state.chans || []).join(','),
        (state.gains || []).join(','),
        (state.itimes || []).join(','),
    ].join('|');
}

function deviceSupportsSensorConfig(state) {
    return (state.caps || []).indexOf('senscfg') !== -1;
}

function deviceSupportsAutoRange(state) {
    return (state.caps || []).indexOf('autorange') !== -1;
}

let deviceAutoRangePending = false;

// Whether an auto range's result is written to the device unasked
// (device_autorange_autosave). The server checks it too; this only decides
// whether the panel asks.
function deviceAutorangeAutosaveOn() {
    return typeof USER_SETTINGS === 'undefined' || USER_SETTINGS.device_autorange_autosave !== false;
}

function deviceSupportsHoldReload(state) {
    return (state.caps || []).indexOf('holdreload') !== -1;
}

// One attempt per connection at saving a power-on auto range (STATE arboot=1).
// A failure is said once and left to the Save button, not retried every poll.
let deviceBootRangeSaveTried = false;

function renderDeviceSensorConfig(state) {
    const panel = document.getElementById('devctl-sensorcfg');
    if (!panel) return;
    if (!deviceSupportsSensorConfig(state)) {
        panel.classList.add('hidden');
        return;
    }
    panel.classList.remove('hidden');

    // Before the cache check below: Auto does not depend on the keyed settings,
    // and has to be there on the first frame rather than after a SENSCFG? trip.
    const auto = document.getElementById('devctl-sensorcfg-auto');
    if (auto) {
        auto.classList.toggle('hidden', !deviceSupportsAutoRange(state));
        auto.disabled = deviceAutoRangePending;
    }

    const signature = deviceSensorSignature(state);
    if (deviceSensorCfg === null || deviceSensorCfgSeen !== signature) {
        loadDeviceSensorConfig(signature);
    }
    // Nothing read yet — but a stale cache is still drawn while its replacement
    // is in flight, so the row does not blank out every time a gain is turned.
    if (deviceSensorCfg === null) return;

    const settings = deviceSensorCfg.settings || {};
    const keys = Object.keys(settings);
    $text('devctl-sensorcfg-current', keys.length ? describeSensorSettings(settings) : '\u2014');

    // Unsaved when any key the device reported differs from what the drive
    // holds — including a key the file has never had, which reads as undefined.
    const saved = deviceSensorCfg.saved;
    const unsaved = !!keys.length && (!saved || keys.some(key => saved[key] !== settings[key]));
    drawSavedNote('devctl-sensorcfg-saved', unsaved,
        t('devctl.sensorcfg_saved', 'These are the settings the device starts on.'));
    // Deliberately not gated on the fetch being in flight: a re-read is not a
    // reason to take Save away, and doing so put the button back to grey for a
    // tick every time the operator moved the gain — which is exactly when they
    // are reaching for it.
    $disabled('devctl-sensorcfg-save',
        !deviceSensorCfg.drive || !unsaved || !keys.length);

    // The device ranged by itself at power-on because the saved setting
    // overflowed, and cannot write the file. Save it for the operator — once,
    // restart-free (holdreload), and only while the drive and the setting allow.
    if (state.arboot === 1 && unsaved && deviceSensorCfg.drive && !deviceBootRangeSaveTried
            && deviceAutorangeAutosaveOn() && deviceSupportsHoldReload(state)) {
        deviceBootRangeSaveTried = true;
        saveDeviceBootRange();
    }
}

async function saveDeviceBootRange() {
    try {
        const res = await fetch('/device/sensor-settings/save-boot-range', { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            forgetDeviceSensorConfig();
            showAutoRangeResult(t('devctl.sensorcfg_boot_saved',
                'The saved setting overflowed at power-on, so the device auto-ranged. Saved {setting} to the device.')
                .replace('{setting}', describeSensorSettings(data.saved || {})), false);
            return;
        }
        showAutoRangeResult(`${t('devctl.sensorcfg_boot_unsaved',
            'The saved setting overflowed at power-on, so the device auto-ranged. Save to device to keep it.')} ${data.message || ''}`.trim(), true);
    } catch (err) {
        // The poll reports a lost device; nothing to add here.
    }
}

// "med · 500ms" on a single-sensor build, "sensor_0 med · 500ms" where there is
// more than one. Grouped by the suffix the device's own key carries, so a build
// that names its positions something new needs no change here.
function describeSensorSettings(settings) {
    const groups = new Map();
    for (const key of Object.keys(settings)) {
        const match = /^(gain|itime|integration_time)(?:_(.+))?$/.exec(key);
        if (!match) continue;
        const name = match[2] || '';
        if (!groups.has(name)) groups.set(name, {});
        groups.get(name)[match[1] === 'gain' ? 'gain' : 'itime'] = settings[key];
    }
    const parts = [];
    for (const [name, pair] of groups) {
        const value = [pair.gain, pair.itime].filter(Boolean).join(' \u00b7 ');
        parts.push(name ? `${name} ${value}` : value);
    }
    return parts.join('   ') || '\u2014';
}

async function loadDeviceSensorConfig(signature) {
    if (deviceSensorCfgPending) return;
    deviceSensorCfgPending = true;
    // Recorded before the request, not after: a gain turned while it is in
    // flight then reads as stale on the next tick, instead of being baked in as
    // the state this answer describes.
    deviceSensorCfgSeen = signature;
    try {
        const res = await fetch('/device/sensor-settings');
        const data = await res.json();
        if (data.status === 'success') {
            deviceSensorCfg = data;
            if (deviceState) renderDeviceSensorConfig(deviceState);
        } else {
            deviceSensorCfgSeen = null;
        }
    } catch (err) {
        // Forget the signature too, or the next poll would take this failure
        // for an up-to-date answer and never ask again.
        deviceSensorCfgSeen = null;
    } finally {
        deviceSensorCfgPending = false;
    }
}

// Re-read rather than patch the cache: the write reboots the board, and what
// matters afterwards is what the FILE holds, which is the thing being asserted.
function forgetDeviceSensorConfig() {
    deviceSensorCfg = null;
    deviceSensorCfgSeen = null;
}

function saveDeviceSensorSettings() {
    forgetDeviceSensorConfig();
    saveDeviceSetting('/device/sensor-settings/save', 'devctl-sensorcfg-save',
        t('devctl.sensorcfg_save_failed', 'The settings could not be saved to the device'));
}

// Auto: the device ranges on what is in the holder and re-blanks there.
//
// The firmware does the work and decides which sensors it covers (the
// selected one, every channel, the 180°); this only asks, waits — seconds, not
// a poll period — and says what came of it. The new settings arrive on the next
// poll's gains/itimes like a keypad change does, which is also what re-reads
// the keyed settings and lights Save.
async function autoRangeDevice() {
    if (deviceAutoRangePending) return;
    deviceAutoRangePending = true;
    $disabled('devctl-sensorcfg-auto', true);
    showAutoRangeResult(t('devctl.sensorcfg_auto_running',
        'Auto ranging on what is in the holder…'), false);
    try {
        const res = await fetch('/device/sensor-settings/auto', { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            forgetDeviceSensorConfig();
            const fills = data.fill || [];
            const unsaved = !data.saved && !!data.save_error;
            const dim = fills.some(fill => fill < AUTO_RANGE_DIM_FILL);
            showAutoRangeResult(describeAutoRange(fills, data.on || [], data.saved, data.save_error),
                dim || unsaved);
            return;
        }
        showAutoRangeResult('', false);
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
        } else {
            showDeviceControlError(data.message || t('devctl.sensorcfg_auto_failed',
                'The device could not auto range'));
        }
    } catch (err) {
        showAutoRangeResult('', false);
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        deviceAutoRangePending = false;
        $disabled('devctl-sensorcfg-auto', false);
    }
}

// Under this share of full scale even the chosen (most sensitive that fits)
// setting leaves most of the ADC unused — the light, not the range, is the
// problem, and the operator is the one who can fix it.
const AUTO_RANGE_DIM_FILL = 0.1;

// "74%" on the single-sensor build; "180: 74%", "UVA: 50%", or
// "0: 74% · 2: 71%" where the device names what it ranged (the "on" list).
//
// `saved` is what the server wrote to configuration.json (auto-save on), or
// null; `saveError` says why an attempted save did not happen.
function describeAutoRange(fills, on, saved, saveError) {
    const parts = fills.map((fill, i) => {
        const pct = `${Math.round(fill * 100)}%`;
        return on[i] ? `${on[i]}: ${pct}` : pct;
    });
    let text = (saved
        ? t('devctl.sensorcfg_auto_done_saved',
            'Ranged at {fill} of full scale, re-blanked there, and saved to the device.')
        : t('devctl.sensorcfg_auto_done',
            'Ranged at {fill} of full scale and re-blanked there. Save to device to keep it.'))
        .replace('{fill}', parts.join(' \u00b7 ') || '\u2014');
    if (!saved && saveError) {
        text += ' ' + t('devctl.sensorcfg_auto_not_saved', 'Not saved automatically: {reason}')
            .replace('{reason}', saveError);
    }
    if (fills.some(fill => fill < AUTO_RANGE_DIM_FILL)) {
        text += ' ' + t('devctl.sensorcfg_auto_dim',
            'The light is dim even at the most sensitive setting — check the LED and the cuvette.');
    }
    return text;
}

function showAutoRangeResult(text, warn) {
    const note = document.getElementById('devctl-sensorcfg-auto-result');
    if (!note) return;
    note.textContent = text;
    note.classList.toggle('hidden', !text);
    note.classList.toggle('devctl-caveat--warn', !!warn);
}

function readDeviceChannelBoxes() {
    return Array.from(document.querySelectorAll('#devctl-channel-boxes input:checked'))
        .map(input => parseInt(input.value, 10));
}

function onDeviceChannelToggle() {
    devicePendingChannels = readDeviceChannelBoxes();
    const apply = document.getElementById('devctl-channels-apply');
    if (apply) apply.disabled = !devicePendingChannels.length;
    // On the tick, not on the next poll: 1.5 s is long enough to untick a box,
    // read the panel, and conclude the change already took.
    renderDeviceChannelsPending((deviceState && deviceState.chans) || []);
}

async function applyDeviceChannels() {
    const channels = readDeviceChannelBoxes();
    if (!channels.length) return;
    const apply = document.getElementById('devctl-channels-apply');
    if (apply) apply.disabled = true;
    try {
        const res = await fetch('/device/channels', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channels: channels }),
        });
        const data = await res.json();
        if (data.status === 'success') {
            devicePendingChannels = null;
            if (data.state) applyDeviceState(data.state);
            return;
        }
        showDeviceControlError(data.message || t('devctl.channels_failed', 'The device refused that channel set'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        if (apply) apply.disabled = false;
    }
}

// ── the device's menu, as a bar ──────────────────────────────────────────────
// The entries are built on the device (default measurements + every key in its
// calibrations.json + Concentration / About / Settings), so the host has to ask
// for them: `GET /device/menu` once, then `POST` an index to open one. The list
// changes only when the device reboots, which is why it is not part of the
// 1.5 s state poll — `menupos` in the state is what moves.

let deviceMenuItems = null;      // null = not fetched yet for this connection
let deviceMenuPending = false;   // a fetch or a selection is in flight

function deviceSupportsMenu(state) {
    return (state.caps || []).indexOf('menu') !== -1;
}

function renderDeviceMenu(state) {
    const panel = document.getElementById('devctl-menu');
    if (!panel) return;
    if (!deviceSupportsMenu(state)) {
        // An older build cannot list its menu, and a bar that guessed the
        // entries would be a bar that opens the wrong one.
        panel.classList.add('hidden');
        return;
    }
    panel.classList.remove('hidden');
    if (deviceMenuItems === null) {
        loadDeviceMenu();
        return;
    }
    drawDeviceMenuItems(state);
}

async function loadDeviceMenu() {
    if (deviceMenuPending) return;
    deviceMenuPending = true;
    try {
        const res = await fetch('/device/menu');
        const data = await res.json();
        if (data.status === 'success' && Array.isArray(data.items)) {
            deviceMenuItems = data.items;
            if (deviceState) drawDeviceMenuItems(deviceState);
        }
        // A failure leaves the list null so the next poll asks again — the
        // device may simply have been mid-rebuild when the question arrived.
    } catch (err) {
        /* same: retried by the next poll */
    } finally {
        deviceMenuPending = false;
    }
}

function drawDeviceMenuItems(state) {
    const host = document.getElementById('devctl-menu-items');
    if (!host || !deviceMenuItems) return;

    // The device highlights one entry (`menupos`) and is *on* one of them
    // (`meas`, or the screen it opened) — two different things, and the bar
    // shows both: the highlighted entry is where the keypad's Up/Down sit, the
    // open one is what the device is actually doing.
    const openName = deviceMenuOpenName(state);
    const buttons = syncDeviceChipRow(host, deviceMenuItems, (item, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'devctl-menu-item';
        button.textContent = item || `#${index + 1}`;
        button.addEventListener('click', () => selectDeviceMenu(index));
        return button;
    });
    buttons.forEach((button, index) => {
        const item = deviceMenuItems[index];
        button.classList.toggle('devctl-menu-item--open', !!openName && item === openName);
        button.classList.toggle('devctl-menu-item--cursor', index === state.menupos);
        button.disabled = deviceMenuPending;
        button.setAttribute('data-hint', t('devctl.menu_open_hint', 'Open on the device') + ` — ${item}`);
    });
}

// Which menu entry each non-Measure mode IS, by the names the firmware branches
// give them. Resolved against the device's OWN list rather than returned blind:
// the calibration screen is "Cal Factor" on three builds and "Sensor Cal" on the
// multi-channel one, so a fixed string would mark nothing on half the fleet —
// which is exactly what CALIBRATION did before it was listed here at all.
const DEVICE_MODE_ENTRIES = {
    SETTINGS: ['Settings'],
    CONCENTRATION: ['Concentration'],
    CALIBRATION: ['Cal Factor', 'Sensor Cal'],
};

// The first of `names` the device actually has, or null.
function deviceMenuEntryNamed(names) {
    if (!deviceMenuItems) return null;
    for (const name of names) {
        if (deviceMenuItems.indexOf(name) !== -1) return name;
    }
    return null;
}

// Which entry the device currently has open. In Measure that is the measurement
// itself; every other screen is a menu entry, reached from the menu.
//
// MESSAGE needs the firmware's `msg` — the message screen's own header — to be
// told apart: About is a menu entry and gets the mark, an error is not and must
// not. Builds that do not send `msg` mark nothing there, which is what the whole
// bar did for those modes before.
function deviceMenuOpenName(state) {
    if (state.mode === 'MEASURE') return state.meas || null;
    if (state.mode === 'MESSAGE') {
        return state.msg === 'About' ? deviceMenuEntryNamed(['About']) : null;
    }
    const names = DEVICE_MODE_ENTRIES[state.mode];
    return names ? deviceMenuEntryNamed(names) : null;
}

async function selectDeviceMenu(index) {
    if (deviceMenuPending) return;
    deviceMenuPending = true;
    if (deviceState) drawDeviceMenuItems(deviceState);   // disables the row
    try {
        const res = await fetch('/device/menu', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ index: index }),
        });
        const data = await res.json();
        if (data.status === 'success') {
            deviceMenuPending = false;
            if (data.state) applyDeviceState(data.state);
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        showDeviceControlError(data.message || t('devctl.menu_failed', 'The device refused that menu entry'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        deviceMenuPending = false;
        if (deviceState) drawDeviceMenuItems(deviceState);
    }
}

// ── concentration ───────────────────────────────────────────────────────────
// The value the device sends as metadata with every session. Its keypad can only
// *step* it (+1, +10, +100 and back), so dialling in 250 was twelve presses; the
// firmware's CONC: takes it whole. The panel is mounted **only while the device
// is on its Concentration screen**, because that is the screen the value belongs
// to — the same rule the device itself follows.

let deviceConcUnits = null;    // null = not fetched yet for this connection
let deviceConcPending = false;
// True once the operator has typed or picked something not yet sent. Without it
// the 1.5 s poll would overwrite a half-typed value with the device's.
let deviceConcDirty = false;

function deviceSupportsConcentration(state) {
    return (state.caps || []).indexOf('conc') !== -1;
}

function renderDeviceConcentration(state) {
    const panel = document.getElementById('devctl-conc');
    if (!panel) return;
    const onScreen = state.mode === 'CONCENTRATION' && deviceSupportsConcentration(state);
    panel.classList.toggle('hidden', !onScreen);
    if (!onScreen) {
        // Leaving the screen drops the half-made edit with it: it was an edit to
        // a screen the device is no longer on.
        deviceConcDirty = false;
        return;
    }
    if (deviceConcUnits === null) {
        loadDeviceConcentrationUnits(state);
        return;
    }
    drawDeviceConcentration(state);
}

async function loadDeviceConcentrationUnits(state) {
    if (deviceConcPending) return;
    deviceConcPending = true;
    try {
        const res = await fetch('/device/concentration');
        const data = await res.json();
        if (data.status === 'success' && Array.isArray(data.units)) {
            deviceConcUnits = data.units;
            if (deviceState) drawDeviceConcentration(deviceState);
        }
    } catch (err) {
        /* retried by the next poll */
    } finally {
        deviceConcPending = false;
    }
}

function drawDeviceConcentration(state) {
    const unitSelect = document.getElementById('devctl-conc-unit');
    const input = document.getElementById('devctl-conc-value');
    const current = document.getElementById('devctl-conc-current');
    if (!unitSelect || !input || !current) return;

    // "" is the firmware's "not applicable" — here it means Unknown, which is a
    // value on this screen and not a blank one.
    const value = (state.conc === undefined || state.conc === null || state.conc === '')
        ? null : state.conc;
    const unit = state.cunit || '';
    current.textContent = value === null
        ? `${t('devctl.conc_unknown_value', 'Unknown')}${unit ? ' ' + unit : ''}`
        : `${value}${unit ? ' ' + unit : ''}`;

    fillDeviceUnitSelect(unitSelect, deviceConcUnits);
    // The device's own value and unit are what the fields show until the
    // operator touches them — then they are the operator's until sent.
    if (!deviceConcDirty) {
        input.value = value === null ? '' : value;
        if (unit) unitSelect.value = unit;
    }
    input.disabled = deviceConcPending;
    unitSelect.disabled = deviceConcPending;
    $disabled('devctl-conc-set', deviceConcPending);
    $disabled('devctl-conc-unknown', deviceConcPending);
}

function $disabled(id, disabled) {
    const el = document.getElementById(id);
    if (el) el.disabled = !!disabled;
}

function onDeviceConcentrationEdited() {
    deviceConcDirty = true;
}

function applyDeviceConcentration() {
    const input = document.getElementById('devctl-conc-value');
    if (!input) return;
    const text = input.value.trim();
    if (text === '') {
        // An empty box is not an accident to be rejected — it is Unknown, and
        // there is a button that says so; use it rather than guessing.
        showDeviceControlError(t('devctl.conc_empty',
            'Enter a value, or use Unknown to clear it on the device'));
        return;
    }
    const value = Number(text);
    if (!isFinite(value) || value < 0) {
        showDeviceControlError(t('devctl.conc_invalid', 'Concentration must be zero or more'));
        return;
    }
    sendDeviceConcentration(value);
}

function clearDeviceConcentration() {
    sendDeviceConcentration(null);
}

async function sendDeviceConcentration(value) {
    if (deviceConcPending) return;
    const unitSelect = document.getElementById('devctl-conc-unit');
    const unit = unitSelect ? unitSelect.value : '';
    deviceConcPending = true;
    if (deviceState) drawDeviceConcentration(deviceState);
    try {
        const res = await fetch('/device/concentration', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ value: value, unit: unit || undefined }),
        });
        const data = await res.json();
        if (data.status === 'success') {
            // Sent: the fields go back to following the device, which is now the
            // authority on what the concentration is.
            deviceConcDirty = false;
            deviceConcPending = false;
            if (data.state) applyDeviceState(data.state);
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        showDeviceControlError(data.message || t('devctl.conc_failed', 'The device refused that concentration'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        deviceConcPending = false;
        if (deviceState) drawDeviceConcentration(deviceState);
    }
}

// ── settings (timeout + interval) ───────────────────────────────────────────
// The Settings screen's own pair. Same shape as the concentration form and the
// same rule: mounted only while the device is on that screen. The device is the
// authority on whether the pair is legal — the timeout has to outlast the
// interval, or a run times out before its first reading — so the refusal comes
// back from it rather than being second-guessed here.

let deviceTimingUnits = null;
let deviceTimingPending = false;
let deviceTimingDirty = false;

function deviceSupportsTiming(state) {
    return (state.caps || []).indexOf('timing') !== -1;
}

function renderDeviceTiming(state) {
    const panel = document.getElementById('devctl-timing');
    if (!panel) return;
    const onScreen = state.mode === 'SETTINGS' && deviceSupportsTiming(state);
    panel.classList.toggle('hidden', !onScreen);
    if (!onScreen) {
        deviceTimingDirty = false;
        return;
    }
    if (deviceTimingUnits === null) {
        loadDeviceTimingUnits();
        return;
    }
    drawDeviceTiming(state);
}

async function loadDeviceTimingUnits() {
    if (deviceTimingPending) return;
    deviceTimingPending = true;
    try {
        const res = await fetch('/device/timing');
        const data = await res.json();
        if (data.status === 'success' && Array.isArray(data.units)) {
            deviceTimingUnits = data.units;
            if (deviceState) drawDeviceTiming(deviceState);
        }
    } catch (err) {
        /* retried by the next poll */
    } finally {
        deviceTimingPending = false;
    }
}

function drawDeviceTiming(state) {
    const current = document.getElementById('devctl-timing-current');
    const timeoutValue = document.getElementById('devctl-timeout-value');
    const timeoutUnit = document.getElementById('devctl-timeout-unit');
    const intervalValue = document.getElementById('devctl-interval-value');
    const intervalUnit = document.getElementById('devctl-interval-unit');
    if (!current || !timeoutValue || !timeoutUnit || !intervalValue || !intervalUnit) return;

    // "" is the firmware's "not applicable": for the timeout it means the run
    // has no timeout at all, which is a setting rather than a blank.
    const hasTimeout = state.timeout !== undefined && state.timeout !== null && state.timeout !== '';
    if (current) {
        const timeoutText = hasTimeout
            ? `${state.timeout} ${state.timeoutunit || ''}`.trim()
            : t('devctl.timing_none', 'no timeout');
        current.textContent = `${timeoutText} · ${state.interval || '—'} ${state.intervalunit || ''}`.trim();
    }

    fillDeviceUnitSelect(timeoutUnit, deviceTimingUnits);
    fillDeviceUnitSelect(intervalUnit, deviceTimingUnits);
    if (!deviceTimingDirty) {
        timeoutValue.value = hasTimeout ? state.timeout : '';
        if (state.timeoutunit) timeoutUnit.value = state.timeoutunit;
        intervalValue.value = (state.interval === undefined || state.interval === null) ? '' : state.interval;
        if (state.intervalunit) intervalUnit.value = state.intervalunit;
    }
    for (const el of [timeoutValue, timeoutUnit, intervalValue, intervalUnit]) {
        el.disabled = deviceTimingPending;
    }
    $disabled('devctl-timing-set', deviceTimingPending);
    $disabled('devctl-timing-none', deviceTimingPending);
}

function fillDeviceUnitSelect(select, units) {
    if (!select || !units || select.options.length === units.length) return;
    select.innerHTML = '';
    units.forEach(name => {
        const option = document.createElement('option');
        option.value = name;
        option.textContent = name;
        select.appendChild(option);
    });
}

function onDeviceTimingEdited() {
    deviceTimingDirty = true;
}

function applyDeviceTiming() {
    sendDeviceTiming(false);
}

function clearDeviceTimeout() {
    sendDeviceTiming(true);
}

async function sendDeviceTiming(noTimeout) {
    if (deviceTimingPending) return;
    const timeoutText = (document.getElementById('devctl-timeout-value') || {}).value || '';
    const intervalText = (document.getElementById('devctl-interval-value') || {}).value || '';
    const timeoutUnit = (document.getElementById('devctl-timeout-unit') || {}).value || '';
    const intervalUnit = (document.getElementById('devctl-interval-unit') || {}).value || '';

    const interval = Number(intervalText);
    if (intervalText.trim() === '' || !isFinite(interval) || interval <= 0) {
        showDeviceControlError(t('devctl.timing_interval_invalid', 'Interval must be more than zero'));
        return;
    }
    let timeout = null;
    if (!noTimeout) {
        if (timeoutText.trim() === '') {
            showDeviceControlError(t('devctl.timing_timeout_empty',
                'Enter a timeout, or use No timeout to run until stopped'));
            return;
        }
        timeout = Number(timeoutText);
        if (!isFinite(timeout) || timeout < 0) {
            showDeviceControlError(t('devctl.timing_timeout_invalid', 'Timeout must be zero or more'));
            return;
        }
    }

    deviceTimingPending = true;
    if (deviceState) drawDeviceTiming(deviceState);
    try {
        const res = await fetch('/device/timing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                timeout_value: timeout,
                timeout_unit: timeout === null ? undefined : timeoutUnit,
                interval_value: interval,
                interval_unit: intervalUnit,
            }),
        });
        const data = await res.json();
        if (data.status === 'success') {
            deviceTimingDirty = false;
            deviceTimingPending = false;
            if (data.state) applyDeviceState(data.state);
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        // The device's own reason ("timeout is not longer than the interval") is
        // the actionable part, so it is shown rather than a generic refusal.
        showDeviceControlError(data.message || t('devctl.timing_failed', 'The device refused those settings'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        deviceTimingPending = false;
        if (deviceState) drawDeviceTiming(deviceState);
    }
}

// ── raw count calibration ───────────────────────────────────────────────────
// Equalising what the channels count when every holder shows them the same LED
// (the firmware's raw_count_calibration.md). Mounted only while the device is on
// its Sensor Cal screen, for the same reason the Concentration and Settings
// forms are: that is the screen the operator set the conditions up on.
//
// On a device that can derive the factors ("calauto" in caps) this is
// deliberately not an editable form: the numbers come from a measurement, not
// from a preference, and the one thing a human should be typing is the array
// into configuration.json — which is why the array is shown to be copied rather
// than offered as four inputs to nudge.
//
// The single-measurement builds cannot derive anything — a factor is one
// element measured against the others, and their elements look at different
// wavelengths or different angles on purpose — so there the operator IS the
// source of the number, and the same panel grows one field per factor and drops
// the Calibrate button. Which one is decided by caps, not by counting entries:
// a build with several channels that still cannot compare them exists (the UV
// one), and guessing from the array length would offer it a pass it refuses.

let deviceCalibPending = false;
let deviceCalibFactors = null;
// What configuration.json on the drive holds, and where that drive is. Null
// means "not looked yet"; a null `saved` with a known drive means the file has
// no factors in it.
let deviceCalibSaved = null;
let deviceCalibDrive = null;
// The device's factor revision as of the last array we fetched. The device
// bumps rcfrev on every accepted change, so this is how a calibration run from
// the keypad — which the panel never sees the reply to — gets picked up.
let deviceCalibRevision = null;
// What the device calls each entry of the array (CALIBTAGS?), or null on a
// firmware too old to say — the fields are then numbered.
let deviceCalibTags = null;
// Set once the operator types in a factor field, and cleared when the array is
// sent or re-read. Keeps the poll's redraw from overwriting a half-typed value,
// the same rule the concentration field follows.
let deviceCalibDirty = false;

function deviceSupportsCalibration(state) {
    return (state.caps || []).indexOf('calib') !== -1;
}

// Can the device measure its own factors, or does the operator supply them?
function deviceSupportsAutoCalibration(state) {
    return (state.caps || []).indexOf('calauto') !== -1;
}

function renderDeviceCalibration(state) {
    const panel = document.getElementById('devctl-calib');
    if (!panel) return;
    const onScreen = state.mode === 'CALIBRATION' && deviceSupportsCalibration(state);
    panel.classList.toggle('hidden', !onScreen);
    if (!onScreen) return;
    // Re-read whenever the device says its factors moved. Without this the
    // panel keeps showing the array it fetched when the screen opened, and an
    // operator who calibrated on the keypad — or pressed Clear — sees stale
    // numbers and would save them over the good ones.
    const revision = state.rcfrev;
    const changed = revision !== undefined && revision !== null && revision !== deviceCalibRevision;
    if (deviceCalibFactors === null || changed) {
        loadDeviceCalibration(revision);
        return;
    }
    drawDeviceCalibration(state);
}

async function loadDeviceCalibration(revision) {
    if (deviceCalibPending) return;
    deviceCalibPending = true;
    try {
        const res = await fetch('/device/calibration');
        const data = await res.json();
        if (data.status === 'success' && Array.isArray(data.factors)) {
            deviceCalibFactors = data.factors;
            deviceCalibTags = Array.isArray(data.tags) && data.tags.length ? data.tags : null;
            deviceCalibSaved = Array.isArray(data.saved) ? data.saved : null;
            deviceCalibDrive = data.drive || null;
            // The array just came from the device, so whatever was half-typed
            // is answered rather than clobbered.
            deviceCalibDirty = false;
            // Only once the read succeeded: a failed fetch must leave the
            // revision alone so the next poll tries again.
            if (revision !== undefined) deviceCalibRevision = revision;
            if (deviceState) drawDeviceCalibration(deviceState);
        }
    } catch (err) {
        /* retried by the next poll */
    } finally {
        deviceCalibPending = false;
    }
}

// True when the running factors are not what the drive would restore on the
// next power cycle — including the case where the file has none at all.
function deviceCalibrationUnsaved() {
    if (!deviceCalibFactors) return false;
    if (!deviceCalibSaved) return deviceCalibFactors.some(factor => Math.abs(factor - 1) > 0.0005);
    if (deviceCalibSaved.length !== deviceCalibFactors.length) return true;
    // 1e-4 is the precision the array is written with, so anything finer is a
    // rounding artefact of the round trip rather than a real difference.
    return deviceCalibFactors.some((factor, i) => Math.abs(factor - deviceCalibSaved[i]) > 0.0001);
}

function drawDeviceCalibration(state) {
    // The live line reads from STATE's rcf — the ACTIVE channels, tagged with
    // the channel they belong to, exactly as the values and gains above are.
    const factors = state.rcf || [];
    const channels = state.chans || [];
    $text('devctl-calib-current', factors.length
        ? factors.map((factor, i) => {
            // `chans` is empty on a build with no multiplexer; there the entry
            // is named by the device (CALIBTAGS?) instead of by channel number.
            const tag = channels[i] != null ? '@' + channels[i]
                : (deviceCalibTags && deviceCalibTags[i]) || '';
            return `×${Number(factor).toFixed(3)}${tag ? ' ' + tag : ''}`;
        }).join('   ')
        : '—');

    // The copyable line is the WHOLE array from /device/calibration, because
    // that is the shape configuration.json holds. On the multi-channel build it
    // is indexed by multiplexer channel, and writing back only the active ones
    // would blank the factor of every holder not currently in use.
    const array = document.getElementById('devctl-calib-array');
    if (array) {
        array.textContent = deviceCalibFactors
            ? `"raw_count_factor": [${deviceCalibFactors.map(f => Number(f).toFixed(4)).join(', ')}]`
            : '—';
    }

    // Saved / unsaved, and where. The device cannot write its own
    // configuration.json, so every pass is runtime-only until this says
    // otherwise — and "the numbers look right" gives the operator no clue
    // which of the two states they are in.
    const unsaved = deviceCalibrationUnsaved();
    const savedNote = document.getElementById('devctl-calib-saved');
    if (savedNote) {
        savedNote.classList.toggle('devctl-caveat--warn', unsaved);
        if (!deviceCalibDrive) {
            savedNote.textContent = t('devctl.calib_no_drive',
                'No CIRCUITPY drive mounted — the factors cannot be saved and will be lost at the next power cycle.');
        } else if (unsaved) {
            savedNote.textContent = `${t('devctl.calib_unsaved',
                'Not saved — the device will lose these at the next power cycle.')} ${deviceCalibDrive}`;
        } else {
            savedNote.textContent = `${t('devctl.calib_saved',
                'Saved to the device.')} ${deviceCalibDrive}`;
        }
    }
    $disabled('devctl-calib-save', deviceCalibPending || !deviceCalibDrive || !unsaved);

    // A pass, or fields to type in? Everything below hangs off this: the two
    // are alternatives, not a form with a button beside it.
    const auto = deviceSupportsAutoCalibration(state);
    const run = document.getElementById('devctl-calib-run');
    if (run) run.classList.toggle('hidden', !auto);
    const autoHow = document.getElementById('devctl-calib-auto-how');
    if (autoHow) autoHow.classList.toggle('hidden', !auto);
    const manualHow = document.getElementById('devctl-calib-manual-how');
    if (manualHow) manualHow.classList.toggle('hidden', auto);
    const editor = document.getElementById('devctl-calib-edit');
    if (editor) editor.classList.toggle('hidden', auto);
    if (!auto) drawDeviceCalibrationFields();
    // The heading describes a pass across holders, which is not what this is on
    // a device that has one sensing element per thing it measures.
    const note = document.getElementById('devctl-calib-note');
    if (note) {
        note.textContent = auto
            ? t('devctl.calib_note',
                'Makes every cuvette holder report the same count from the same LED.')
            : t('devctl.calib_note_manual',
                'Scales what this instrument counts, so it agrees with the one you calibrated against.');
    }

    // Fewer than two channels and there is nothing to scale against — the
    // device refuses the pass ("only channel 0 active: need 2 to compare").
    // Say so before the press rather than after it, and take the button away:
    // an enabled Calibrate that always fails reads as a broken device. Only
    // ever about the pass, so it stays down on a device that has none.
    const tooFew = auto && channels.length < 2;
    const warning = document.getElementById('devctl-calib-warn');
    if (warning) warning.classList.toggle('hidden', !tooFew);
    $disabled('devctl-calib-run', deviceCalibPending || tooFew);
    $disabled('devctl-calib-apply', deviceCalibPending || !deviceCalibFactors);
    // Clear stays live. Factors set earlier (or loaded from configuration.json)
    // are still in force on the channel that is active, and resetting them is
    // exactly what an operator narrowing down to one channel may want.
    $disabled('devctl-calib-clear', deviceCalibPending);
}

// One number field per factor, named the way the device names them.
//
// Rebuilt only when the shape changes (a different device, a firmware that
// answers CALIBTAGS? where the last one did not); a rebuild on every poll would
// take the caret out of the field being typed in and drop the value with it.
// The values themselves follow the device until the operator touches one —
// deviceCalibDirty, the rule the concentration field already follows.
function drawDeviceCalibrationFields() {
    const host = document.getElementById('devctl-calib-fields');
    if (!host) return;
    const factors = deviceCalibFactors || [];
    const label = i => (deviceCalibTags && deviceCalibTags[i]) || `#${i}`;
    const shape = factors.map((factor, i) => label(i)).join('|');
    if (host.dataset.shape !== shape) {
        host.dataset.shape = shape;
        host.textContent = '';
        factors.forEach((factor, i) => {
            const wrap = document.createElement('label');
            wrap.className = 'devctl-calib-field';
            const name = document.createElement('span');
            name.className = 'devctl-label';
            name.textContent = label(i);
            const input = document.createElement('input');
            input.type = 'number';
            input.className = 'devctl-value--num';
            // The bounds the firmware enforces, so the browser refuses what the
            // device would have refused — and the step is the keypad's fine
            // step, so the arrows here and the buttons there agree.
            input.min = '0.1';
            input.max = '10';
            input.step = '0.01';
            input.id = `devctl-calib-factor-${i}`;
            input.addEventListener('input', () => { deviceCalibDirty = true; });
            wrap.appendChild(name);
            wrap.appendChild(input);
            host.appendChild(wrap);
        });
    }
    if (deviceCalibDirty) return;
    factors.forEach((factor, i) => {
        const input = document.getElementById(`devctl-calib-factor-${i}`);
        if (input) input.value = Number(factor).toFixed(3);
    });
}

// Send what is in the fields (CALIB: through /device/calibration).
//
// The whole array goes, not just the fields that changed: a short list is
// padded with 1.0 on the device, which would clear every entry the operator did
// not touch.
function applyDeviceCalibrationEdits() {
    if (!deviceCalibFactors) return;
    const factors = [];
    for (let i = 0; i < deviceCalibFactors.length; i++) {
        const input = document.getElementById(`devctl-calib-factor-${i}`);
        const value = Number(input ? input.value : deviceCalibFactors[i]);
        if (!isFinite(value) || value < 0.1 || value > 10) {
            // Named, because with four fields on screen "a factor is out of
            // range" leaves the operator hunting for which one.
            const label = (deviceCalibTags && deviceCalibTags[i]) || `#${i}`;
            showDeviceControlError(`${label}: ${t('devctl.calib_range',
                'a factor must be between 0.1 and 10')}`);
            return;
        }
        factors.push(value);
    }
    deviceCalibDirty = false;
    sendDeviceCalibration({ factors: factors });
}

function runDeviceCalibration() {
    sendDeviceCalibration({ run: true });
}

function clearDeviceCalibration() {
    // Spelled out: the route refuses an empty body rather than treating it as a
    // discard, because throwing away a bench session's calibration should be
    // something a request asked for.
    deviceCalibDirty = false;
    sendDeviceCalibration({ clear: true });
}

// Write the running factors into the device's own configuration.json.
//
// The board reloads when its filesystem changes, so this restarts it — which is
// what makes the calibration survive a power cycle, and is also why the link is
// re-established afterwards rather than reused. The poll picks the device back
// up on its own once it has booted.
async function saveDeviceCalibration() {
    if (deviceCalibPending) return;
    deviceCalibPending = true;
    if (deviceState) drawDeviceCalibration(deviceState);
    try {
        const res = await fetch('/device/calibration/save', { method: 'POST' });
        const data = await res.json();
        if (data.status === 'success') {
            deviceCalibSaved = data.saved || null;
            deviceCalibDrive = data.drive || null;
            // The device is rebooting, so its revision counter restarts from
            // zero and the cached array must be re-read once it answers again.
            deviceCalibRevision = null;
            setDeviceControlStatus('offline', t('devctl.calib_saved_reloading',
                'Saved — the device is restarting'));
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        showDeviceControlError(data.message || t('devctl.calib_save_failed',
            'The factors could not be saved to the device'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        deviceCalibPending = false;
        if (deviceState) drawDeviceCalibration(deviceState);
    }
}

async function sendDeviceCalibration(payload) {
    if (deviceCalibPending) return;
    deviceCalibPending = true;
    if (deviceState) drawDeviceCalibration(deviceState);
    try {
        const res = await fetch('/device/calibration', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.status === 'success') {
            if (Array.isArray(data.factors)) deviceCalibFactors = data.factors;
            // What the device now holds is what the fields should show.
            deviceCalibDirty = false;
            deviceCalibPending = false;
            if (data.state) applyDeviceState(data.state);
            return;
        }
        if (res.status === 409) {
            setDeviceControlStatus('busy', t('devctl.busy',
                'Unavailable while a reading session is running'));
            return;
        }
        // The device's refusal names the holder to look at ("channel 2 reading
        // zero: LED off?"), which is the whole point of showing it.
        showDeviceControlError(data.message || t('devctl.calib_failed',
            'The device refused the calibration'));
    } catch (err) {
        showDeviceControlError(t('devctl.offline', 'No colorimeter found'));
    } finally {
        deviceCalibPending = false;
        if (deviceState) drawDeviceCalibration(deviceState);
    }
}

// ── wiring ──────────────────────────────────────────────────────────────────

document.addEventListener('DOMContentLoaded', () => {
    const section = document.getElementById('device-control-section');
    if (!section) return;
    if (!deviceControlEnabled()) section.classList.add('hidden');
    // The switch remembers its position across reloads: a user who parked the
    // port for a firmware update should not find the app holding it again after
    // the browser reloads.
    const linkToggle = document.getElementById('devctl-link-toggle');
    if (linkToggle && typeof USER_SETTINGS !== 'undefined') {
        linkToggle.checked = USER_SETTINGS.device_link_enabled !== false;
    }
    // Typing in the concentration fields takes them off the poll's redraw until
    // the value is sent (see deviceConcDirty).
    const concValue = document.getElementById('devctl-conc-value');
    const concUnit = document.getElementById('devctl-conc-unit');
    if (concValue) concValue.addEventListener('input', onDeviceConcentrationEdited);
    if (concUnit) concUnit.addEventListener('change', onDeviceConcentrationEdited);
    for (const id of ['devctl-timeout-value', 'devctl-interval-value',
                      'devctl-timeout-unit', 'devctl-interval-unit']) {
        const el = document.getElementById(id);
        if (el) el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', onDeviceTimingEdited);
    }
    // Nothing else to wire: the panel starts collapsed, and expanding it is what
    // starts the poll. A run beginning or ending is picked up by that same poll
    // (the route answers 409 for the duration), so the panel needs no hook into
    // the reading lifecycle to stay honest.
});

let deviceResizeTimer = null;
window.addEventListener('resize', () => {
    if (deviceResizeTimer) clearTimeout(deviceResizeTimer);
    deviceResizeTimer = setTimeout(remeasureDeviceLabels, 200);
});

// Stop touching the port when the tab goes away — a hidden tab polling a serial
// device is the kind of thing that keeps a port busy for no one's benefit.
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        stopDevicePolling();
    } else if (deviceControlExpanded() && deviceControlEnabled()) {
        startDevicePolling();
    }
});
