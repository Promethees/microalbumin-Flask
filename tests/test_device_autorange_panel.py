"""The Sensor settings row's Auto button (AUTORANGE, Rule.md §2.35).

Shown only to firmware announcing `autorange`; on a press it asks, waits, and
says what came of it — the fill per sensor, the sensors' names when the device
gives them, and a warning when even the best setting leaves the ADC nearly
empty. Runs the real device-control.js in a Node VM with the DOM stubbed, as
test_device_sensor_panel.py does.
"""

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
SCRIPT = REPO / 'static' / 'script' / 'device-control.js'

HARNESS = r"""
const fs = require('fs'), vm = require('vm');
const els = {};
const el = id => els[id] || (els[id] = {
    id, disabled: false, textContent: '', classes: new Set(),
    classList: {
        add(c) { this._o.classes.add(c); }, remove(c) { this._o.classes.delete(c); },
        toggle(c, on) { if (on) this._o.classes.add(c); else this._o.classes.delete(c); },
    },
    setAttribute() {}, addEventListener() {}, appendChild() {}, innerHTML: '',
});
const getEl = id => { const e = el(id); e.classList._o = e; return e; };

const plan = JSON.parse(process.env.EOK_PLAN);
const calls = [];
const ctx = {
    document: { addEventListener() {}, getElementById: getEl, querySelectorAll: () => [] },
    window: { addEventListener() {} },
    console, Map, Object, JSON, Promise, RegExp, Math,
    setTimeout, clearTimeout, setInterval, clearInterval,
    t: (key, fallback) => fallback,
    fetch: async (url, opts) => {
        calls.push([url, (opts || {}).method || 'GET']);
        if (url === '/device/sensor-settings/auto') {
            return { status: plan.http, json: async () => plan.reply };
        }
        if (url === '/device/sensor-settings/save-boot-range') {
            return { status: 200, json: async () => ({ status: 'success',
                                                       saved: { gain: 'max', integration_time: '100ms' } }) };
        }
        return { status: 200, json: async () => Object.assign({ status: 'success', drive: null,
                                                     saved: {}, settings: {} }, plan.sensorcfg || {}) };
    },
    getBtnChecked: () => true,
    Swal: undefined,
    USER_SETTINGS: plan.settings || {},
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.env.EOK_SCRIPT, 'utf8'), ctx);
vm.runInContext(`$text = () => {}; drawSavedNote = () => {};
                 setDeviceControlStatus = (k, s) => { __out.status = k; };
                 showDeviceControlError = m => { __out.error = m; };`,
                Object.assign(ctx, { __out: {} }));

(async () => {
    const out = ctx.__out;
    const state = { mode: 'MEASURE', caps: plan.caps, chans: [], gains: ['max'], itimes: ['100ms'],
                    arboot: plan.arboot || 0 };
    ctx.deviceState = state;
    // Three polls: the first reads the keyed settings, the next two must not
    // fire a second save.
    for (let i = 0; i < 3; i++) {
        ctx.renderDeviceSensorConfig(state);
        await new Promise(r => setTimeout(r, 5));
    }
    out.bootSaves = calls.filter(c => c[0] === '/device/sensor-settings/save-boot-range').length;
    out.bootNote = getEl('devctl-sensorcfg-auto-result').textContent;
    out.autoHidden = getEl('devctl-sensorcfg-auto').classes.has('hidden');
    if (plan.press) {
        await ctx.autoRangeDevice();
        const note = getEl('devctl-sensorcfg-auto-result');
        out.note = note.textContent;
        out.noteHidden = note.classes.has('hidden');
        out.warn = note.classes.has('devctl-caveat--warn');
        out.buttonDisabled = getEl('devctl-sensorcfg-auto').disabled;
        out.calls = calls.filter(c => c[0] === '/device/sensor-settings/auto');
    }
    process.stdout.write(JSON.stringify(out));
})();
"""


def _run(**plan):
    node = shutil.which('node')
    if not node:
        pytest.skip('node is not installed')
    plan.setdefault('caps', ['senscfg', 'autorange'])
    plan.setdefault('press', False)
    plan.setdefault('http', 200)
    plan.setdefault('reply', {})
    env = dict(os.environ, EOK_PLAN=json.dumps(plan), EOK_SCRIPT=str(SCRIPT))
    result = subprocess.run([node, '-e', HARNESS], capture_output=True, text=True,
                            env=env, timeout=30)
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def test_auto_is_offered_only_to_firmware_that_can_do_it():
    assert _run(caps=['senscfg', 'autorange'])['autoHidden'] is False
    assert _run(caps=['senscfg'])['autoHidden'] is True


def test_a_press_posts_once_and_reports_the_fill():
    out = _run(press=True, reply={'status': 'success', 'fill': [0.742], 'on': []})
    assert out['calls'] == [['/device/sensor-settings/auto', 'POST']]
    assert '74%' in out['note']
    assert out['noteHidden'] is False and out['warn'] is False
    assert out['buttonDisabled'] is False


def test_several_sensors_are_named_as_the_device_names_them():
    out = _run(press=True, reply={'status': 'success', 'fill': [0.74, 0.712], 'on': ['0', '2']})
    assert '0: 74%' in out['note'] and '2: 71%' in out['note']


def test_a_dim_holder_is_called_out():
    """The light, not the range, is the problem — and the operator can fix it."""
    out = _run(press=True, reply={'status': 'success', 'fill': [0.04], 'on': ['180']})
    assert '180: 4%' in out['note']
    assert 'dim' in out['note']
    assert out['warn'] is True


def test_a_refusal_shows_the_device_reason_and_clears_the_note():
    out = _run(press=True, http=502, reply={'status': 'failure', 'message': 'too bright'})
    assert out['error'] == 'too bright'
    assert out['noteHidden'] is True
    assert out['buttonDisabled'] is False


def test_a_running_session_reads_as_busy():
    out = _run(press=True, http=409, reply={'status': 'busy'})
    assert out['status'] == 'busy'
    assert 'error' not in out


BOOT_RANGED = {'drive': '/Volumes/CIRCUITPY',
               'settings': {'gain': 'max', 'integration_time': '100ms'},
               'saved': {'gain': 'max', 'integration_time': '400ms'}}


def test_a_power_on_auto_range_is_saved_once():
    out = _run(caps=['senscfg', 'autorange', 'holdreload'], arboot=1, sensorcfg=BOOT_RANGED)
    assert out['bootSaves'] == 1
    assert 'max' in out['bootNote'] and '100ms' in out['bootNote']


@pytest.mark.parametrize('plan', [
    dict(caps=['senscfg', 'autorange', 'holdreload'], arboot=0, sensorcfg=BOOT_RANGED),
    dict(caps=['senscfg', 'autorange'], arboot=1, sensorcfg=BOOT_RANGED),
    dict(caps=['senscfg', 'autorange', 'holdreload'], arboot=1,
         sensorcfg=dict(BOOT_RANGED, drive=None)),
    dict(caps=['senscfg', 'autorange', 'holdreload'], arboot=1, sensorcfg=BOOT_RANGED,
         settings={'device_autorange_autosave': False}),
], ids=['not-boot-ranged', 'no-holdreload', 'no-drive', 'autosave-off'])
def test_a_power_on_auto_range_is_left_alone_otherwise(plan):
    assert _run(**plan)['bootSaves'] == 0
