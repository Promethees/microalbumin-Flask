// Keyboard shortcuts + the in-app shortcut booklet (Rule.md "Keyboard
// Shortcuts": §2.40 on `main`, §2.16 on `online`).
//
// Shared VERBATIM between `main` (desktop) and `online` (web): each action names
// the control it drives, and an action whose control is not in this page's
// markup (the reading transport on `online`, App Settings on `online`) is left
// out of the booklet and never fires. Do not fork this file per branch — add a
// control to the markup and the action appears by itself.
//
// Rules the handler keeps:
//   - Every shortcut is a CLICK on the real control, so a shortcut can never do
//     something the button would refuse (a disabled Stop stays disabled).
//   - Alt (⌥ Option on a Mac) + a key, matched on `event.code`, not
//     `event.key`: Option+R types "®" on a Mac, and a French/Vietnamese layout
//     moves the letters around — the physical key is what the booklet shows.
//   - The one single-character shortcut is `?`, which is why the whole set can
//     be switched off (WCAG 2.1.4). The switch is `keyboard_shortcuts_enabled`:
//     a user setting on `main`, a per-browser preference on `online`.
//   - Nothing fires while the user is typing (text field, select, editable
//     region), while an IME composition is open, or while a dialog is open —
//     a dialog owns the keyboard, and Esc already closes it.
//   - Letters the browsers keep for themselves are not used: Alt+D (address
//     bar), Alt+F / Alt+E (Chrome menu), and Firefox's menu-bar letters
//     F E V S B T H.

(function () {
    'use strict';

    const SETTING_KEY = 'keyboard_shortcuts_enabled';
    const IS_MAC = /mac|iphone|ipad/i.test(
        (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
    const ALT_LABEL = IS_MAC ? '⌥ Option' : 'Alt';

    const tr = (key, fallback) => (typeof t === 'function' ? t(key, fallback) : fallback);

    // ── The control behind an action ─────────────────────────────────────────

    function _visible(el) {
        if (!el || !el.getClientRects().length) return false;
        if (el.closest('[inert]')) return false;
        return getComputedStyle(el).visibility !== 'hidden';
    }

    // First of `ids` that is on screen and enabled — the reading transport has
    // both an inline and a floating copy, and only one is showing at a time.
    function _usable(ids) {
        for (const id of ids) {
            const el = document.getElementById(id);
            if (_visible(el) && !el.disabled) return el;
        }
        return null;
    }

    function _present(ids) {
        return ids.some(id => document.getElementById(id));
    }

    const clickOne = (...ids) => ({
        controls: () => ids.map(id => document.getElementById(id)).filter(Boolean),
        present: () => _present(ids),
        run: () => { const el = _usable(ids); if (!el) return false; el.click(); return true; },
    });

    function modeAction(mode) {
        const sel = '#measurement-mode button[data-mode="' + mode + '"]';
        return {
            controls: () => [document.querySelector(sel)].filter(Boolean),
            present: () => !!document.querySelector(sel),
            run: () => {
                const btn = document.querySelector(sel);
                if (!_visible(btn) || btn.disabled) return false;
                btn.click();
                return true;
            },
        };
    }

    // ── The registry (what the booklet lists, in order) ─────────────────────

    const GROUPS = [
        { id: 'general', key: 'shortcuts.group.general', fallback: 'General' },
        { id: 'modes', key: 'shortcuts.group.modes', fallback: 'Measurement mode' },
        { id: 'reading', key: 'shortcuts.group.reading', fallback: 'Colorimeter reading' },
    ];

    const SHORTCUTS = [
        { id: 'booklet', group: 'general', code: 'Slash', alsoQuestion: true,
          key: 'shortcuts.action.booklet', fallback: 'Show the keyboard shortcuts',
          controls: () => [document.getElementById('shortcuts-btn')].filter(Boolean),
          present: () => true, run: () => { open(); return true; } },
        { id: 'guide', group: 'general', code: 'KeyG',
          key: 'shortcuts.action.guide', fallback: 'Start or stop the User Guide',
          ...clickOne('user-guide-btn') },
        { id: 'ai', group: 'general', code: 'KeyA',
          key: 'shortcuts.action.ai', fallback: 'Open or close the AI Assistant',
          ...clickOne('okapi-ai-fab') },
        { id: 'settings', group: 'general', code: 'Comma', label: ',',
          key: 'shortcuts.action.settings', fallback: 'Open App Settings',
          ...clickOne('settingsBtn') },
        { id: 'theme', group: 'general', code: 'KeyL',
          key: 'shortcuts.action.theme', fallback: 'Switch theme (light / dark / system)',
          ...clickOne('toggleContainer') },
        { id: 'search', group: 'general', code: 'KeyK',
          key: 'shortcuts.action.search', fallback: 'Search the file list',
          controls: () => [document.getElementById('file-search')].filter(Boolean),
          present: () => !!document.getElementById('file-search'),
          run: () => {
              const el = document.getElementById('file-search');
              if (!_visible(el) || el.disabled) return false;
              el.focus();
              el.select();
              return true;
          } },

        { id: 'mode_kinetics', group: 'modes', code: 'Digit1', label: '1',
          key: 'shortcuts.action.mode_kinetics', fallback: 'kinetics mode', ...modeAction('kinetics') },
        { id: 'mode_point', group: 'modes', code: 'Digit2', label: '2',
          key: 'shortcuts.action.mode_point', fallback: 'point mode', ...modeAction('point') },
        { id: 'mode_calibrate', group: 'modes', code: 'Digit3', label: '3',
          key: 'shortcuts.action.mode_calibrate', fallback: 'calibrate mode', ...modeAction('calibrate') },
        { id: 'mode_report', group: 'modes', code: 'Digit4', label: '4',
          key: 'shortcuts.action.mode_report', fallback: 'report mode', ...modeAction('report') },

        { id: 'start', group: 'reading', code: 'KeyR',
          key: 'shortcuts.action.start', fallback: 'Start reading',
          ...clickOne('run-script-btn') },
        { id: 'stop', group: 'reading', code: 'KeyX',
          key: 'shortcuts.action.stop', fallback: 'Stop reading',
          ...clickOne('terminate-script-btn', 'reading-fab-stop', 'measure-fab-stop') },
        { id: 'pause', group: 'reading', code: 'KeyP',
          key: 'shortcuts.action.pause', fallback: 'Pause or resume reading',
          ...clickOne('pause-reading-btn', 'reading-fab-pause') },
        { id: 'measure', group: 'reading', code: 'KeyM',
          key: 'shortcuts.action.measure', fallback: 'Measure now (record one Turn)',
          ...clickOne('measure-point-btn', 'measure-fab-btn') },
    ];

    const _keyLabel = s => s.label || s.code.replace(/^Key/, '').replace(/^Digit/, '');
    const _chord = s => (s.code === 'Slash' ? '/' : _keyLabel(s));
    // The value of aria-keyshortcuts, which names keys the way the spec does.
    const _ariaChord = s => 'Alt+' + (s.code === 'Comma' ? ',' : s.code === 'Slash' ? '/' : _keyLabel(s));

    // ── Enabled? ─────────────────────────────────────────────────────────────

    function isEnabled() {
        if (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS && SETTING_KEY in USER_SETTINGS) {
            return USER_SETTINGS[SETTING_KEY] !== false;
        }
        try { return localStorage.getItem(SETTING_KEY) !== 'false'; } catch (e) { return true; }
    }

    function setEnabled(on) {
        on = !!on;
        if (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS && typeof saveUserSetting === 'function') {
            saveUserSetting(SETTING_KEY, on);          // main: user_settings.json
        } else {
            try { localStorage.setItem(SETTING_KEY, on ? 'true' : 'false'); } catch (e) { /* private window */ }
        }
        _syncAriaKeyshortcuts();
        _announce(on ? tr('shortcuts.enabled_on', 'Keyboard shortcuts on')
                     : tr('shortcuts.enabled_off', 'Keyboard shortcuts off'));
    }

    // Screen readers read aria-keyshortcuts out with the control's name, so a
    // switched-off set must not keep advertising itself.
    function _syncAriaKeyshortcuts() {
        const on = isEnabled();
        SHORTCUTS.forEach(s => s.controls().forEach(el => {
            if (on) el.setAttribute('aria-keyshortcuts', s.alsoQuestion ? 'Shift+? ' + _ariaChord(s) : _ariaChord(s));
            else el.removeAttribute('aria-keyshortcuts');
        }));
    }

    function _announce(msg) {
        if (typeof announce === 'function') announce(msg);
    }

    // ── The key handler ──────────────────────────────────────────────────────

    function _isTyping(target) {
        if (!target || target === document.body) return false;
        if (target.isContentEditable) return true;
        const tag = target.tagName;
        if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (tag !== 'INPUT') return false;
        const type = (target.getAttribute('type') || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
    }

    function _dialogOpen() {
        return typeof Swal !== 'undefined' && typeof Swal.isVisible === 'function' && Swal.isVisible();
    }

    function _match(e) {
        if (e.ctrlKey || e.metaKey) return null;         // AltGr arrives as Ctrl+Alt on Windows
        if (!e.altKey) {
            // Shift+/ on a US layout; `key` covers the layouts that put ? elsewhere.
            return (e.key === '?') ? SHORTCUTS[0] : null;
        }
        if (e.shiftKey) return null;
        const code = e.code === 'NumpadDivide' ? 'Slash' : e.code.replace(/^Numpad(\d)$/, 'Digit$1');
        return SHORTCUTS.find(s => s.code === code) || null;
    }

    function _onKeydown(e) {
        if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229) return;
        if (!isEnabled()) return;
        const s = _match(e);
        if (!s) return;
        if (_isTyping(e.target) || _dialogOpen()) return;
        if (!s.present()) return;                         // not in this build — let the key through
        e.preventDefault();
        const name = tr(s.key, s.fallback);
        if (s.run()) {
            if (s.id !== 'booklet') _announce(name);
            if (typeof logEvent === 'function') logEvent('shortcut', s.id);
        } else {
            _announce(tr('shortcuts.unavailable', '{name} is not available right now').replace('{name}', name));
        }
    }

    // ── The booklet ──────────────────────────────────────────────────────────
    // Built with DOM calls, not string markup: every label is a catalog string,
    // and French/Russian copies carry apostrophes (Rule.md §2.22).

    function _el(tag, cls, text) {
        const el = document.createElement(tag);
        if (cls) el.className = cls;
        if (text != null) el.textContent = text;
        return el;
    }

    function _kbd(text) {
        return _el('kbd', 'kbd-key', text);
    }

    function _chordNode(s) {
        const wrap = _el('span', 'kbd-chord');
        wrap.appendChild(_kbd(ALT_LABEL));
        wrap.appendChild(document.createTextNode(' + '));
        wrap.appendChild(_kbd(_chord(s)));
        if (s.alsoQuestion) {
            wrap.appendChild(document.createTextNode(' ' + tr('shortcuts.or', 'or') + ' '));
            wrap.appendChild(_kbd('?'));
        }
        return wrap;
    }

    function _buildBooklet() {
        const root = _el('div', 'shortcuts-booklet');
        root.id = 'shortcuts-booklet';

        root.appendChild(_el('p', 'shortcuts-intro',
            tr('shortcuts.intro', 'Hold Alt (⌥ Option on a Mac) and press a key. Shortcuts do nothing while you are typing in a field or while a dialog is open — press Tab or click outside the field first.')));

        GROUPS.forEach(g => {
            const rows = SHORTCUTS.filter(s => s.group === g.id && s.present());
            if (!rows.length) return;
            const section = _el('section', 'shortcuts-group');
            const headingId = 'shortcuts-group-' + g.id;
            const h = _el('h3', 'shortcuts-group-title', tr(g.key, g.fallback));
            h.id = headingId;
            section.appendChild(h);
            const table = _el('table', 'shortcuts-table');
            table.setAttribute('aria-labelledby', headingId);
            const thead = _el('thead');
            const hr = _el('tr');
            const th1 = _el('th', null, tr('shortcuts.col.keys', 'Keys'));
            const th2 = _el('th', null, tr('shortcuts.col.action', 'Action'));
            th1.scope = 'col'; th2.scope = 'col';
            hr.appendChild(th1); hr.appendChild(th2);
            thead.appendChild(hr);
            table.appendChild(thead);
            const tbody = _el('tbody');
            rows.forEach(s => {
                const tr_ = _el('tr');
                const k = _el('td', 'shortcuts-keys');
                k.appendChild(_chordNode(s));
                tr_.appendChild(k);
                tr_.appendChild(_el('td', null, tr(s.key, s.fallback)));
                tbody.appendChild(tr_);
            });
            table.appendChild(tbody);
            section.appendChild(table);
            root.appendChild(section);
        });

        const escRow = _el('p', 'shortcuts-note');
        escRow.appendChild(_kbd('Esc'));
        escRow.appendChild(document.createTextNode(' ' + tr('shortcuts.esc', 'closes any open dialog, this one included.')));
        root.appendChild(escRow);

        const toggle = _el('label', 'shortcuts-toggle');
        const cb = _el('input');
        cb.type = 'checkbox';
        cb.id = 'shortcuts-enabled-toggle';
        cb.checked = isEnabled();
        cb.addEventListener('change', () => setEnabled(cb.checked));
        toggle.appendChild(cb);
        toggle.appendChild(document.createTextNode(' ' + tr('shortcuts.enable', 'Enable keyboard shortcuts')));
        root.appendChild(toggle);

        return root;
    }

    function open() {
        const btn = document.getElementById('shortcuts-btn');
        if (typeof Swal === 'undefined') return;
        if (btn) btn.setAttribute('aria-expanded', 'true');
        Swal.fire({
            title: tr('shortcuts.title', 'Keyboard shortcuts'),
            html: _buildBooklet(),
            width: 'min(92vw, 620px)',
            showCloseButton: true,
            confirmButtonText: tr('common.close', 'Close'),
            customClass: { popup: 'shortcuts-popup' },
        }).then(() => {
            if (btn) {
                btn.setAttribute('aria-expanded', 'false');
                btn.focus();
            }
        });
    }

    function init() {
        const btn = document.getElementById('shortcuts-btn');
        if (btn) btn.addEventListener('click', open);
        _syncAriaKeyshortcuts();
        // The AI FAB and the floating transport are injected after load.
        setTimeout(_syncAriaKeyshortcuts, 1500);
    }

    document.addEventListener('keydown', _onKeydown);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.OkapiShortcuts = { open, isEnabled, setEnabled, list: () => SHORTCUTS.filter(s => s.present()) };
})();
