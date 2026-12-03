/* Workbench panes: drag-resizable, collapsible rail and control pane.
 *
 * Rule.md §2.41. Loaded after index.js (it uses isWorkbenchLayout(),
 * sizeWorkbenchStageClearance(), sizeWorkbenchTail(), markWorkbenchCurrent()).
 *
 * - Two splitters (`.wb-splitter`, role="separator") live in the gutters of
 *   #main-content's grid. Pointer drag (pointer capture, so mouse, touch and
 *   pen all work), arrow keys (±16 px, Shift ±64), Home/End (min/max), Enter
 *   (collapse/expand), double-click (default width).
 * - Widths are CSS variables on <body> (--wb-rail-w, --wb-controls-w),
 *   re-clamped to the window so the stage always keeps WB_STAGE_MIN px. The
 *   stored preference is never rewritten by a window resize, only by the user.
 * - Collapsing turns a pane into a strip (body classes wb-rail-collapsed /
 *   wb-controls-collapsed, stamped server-side too). Its content stays laid
 *   out but is visibility: hidden and `inert`, so Tab skips it and
 *   shortcuts.js (which treats inert/hidden controls as absent) announces a
 *   hidden control's shortcut as unavailable. The reading FABs are never made
 *   inert: with the control pane collapsed they are the transport.
 * - Anything that needs a control inside a collapsed pane calls
 *   ensureWorkbenchPaneOpen(el) first (revealInPane, the jump bar, the guide).
 * - Sizes and collapsed state persist as user settings, saved debounced.
 */
(function () {
    'use strict';

    const WB_STAGE_MIN = 480;
    const WB_GAP = 16;
    const RAIL = { min: 200, max: 480, strip: 40 };
    const CONTROLS = { min: 320, max: 720, strip: 28, def: 420 };
    const SAVE_DEBOUNCE_MS = 400;

    const settings = () => (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS) ? USER_SETTINGS : {};
    const active = () => typeof isWorkbenchLayout === 'function' && isWorkbenchLayout();
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    // The user's preferences (what is saved). null rail = the 23.5vw default.
    const pref = {
        rail: null,
        controls: CONTROLS.def,
        railCollapsed: false,
        controlsCollapsed: false,
    };

    function railDefault() { return Math.round(window.innerWidth * 0.235); }
    function edge() { return window.innerWidth * 0.013; }
    function available() { return window.innerWidth - 2 * edge() - 2 * WB_GAP; }

    /* The widths actually laid out, given the window. The stage keeps
       WB_STAGE_MIN: the control pane gives way first, then the rail. */
    function effective() {
        let rail = clamp(pref.rail == null ? railDefault() : pref.rail, RAIL.min, RAIL.max);
        let controls = clamp(pref.controls, CONTROLS.min, CONTROLS.max);
        const railCol = () => (pref.railCollapsed ? RAIL.strip : rail);
        const ctrlCol = () => (pref.controlsCollapsed ? CONTROLS.strip : controls);
        let over = railCol() + ctrlCol() + WB_STAGE_MIN - available();
        if (over > 0 && !pref.controlsCollapsed) {
            const give = Math.min(over, controls - CONTROLS.min);
            controls -= give; over -= give;
        }
        if (over > 0 && !pref.railCollapsed) {
            const give = Math.min(over, rail - RAIL.min);
            rail -= give; over -= give;
        }
        return {
            rail: Math.round(rail),
            controls: Math.round(controls),
            railMax: Math.max(RAIL.min, Math.min(RAIL.max, available() - ctrlCol() - WB_STAGE_MIN)),
            controlsMax: Math.max(CONTROLS.min, Math.min(CONTROLS.max, available() - railCol() - WB_STAGE_MIN)),
        };
    }

    // ── Collapsed content: hidden by CSS, made inert here ────────────────────

    function railHidden() {
        return ['logo', 'title', 'toggleContainer', 'top-left-scrollable', 'top-right']
            .map(id => document.getElementById(id)).filter(Boolean);
    }

    function controlsHidden() {
        const pane = document.getElementById('wb-controls');
        if (!pane) return [];
        return [...pane.children].filter(c => !c.classList.contains('reading-fab'));
    }

    function setInert(els, on) {
        els.forEach(el => {
            if (on) { el.setAttribute('inert', ''); el.setAttribute('data-wb-inert', ''); }
            else if (el.hasAttribute('data-wb-inert')) { el.removeAttribute('inert'); el.removeAttribute('data-wb-inert'); }
        });
    }

    function syncToggle(which, collapsed) {
        const btn = document.getElementById('wb-' + which + '-toggle');
        if (!btn) return;
        const key = 'wb.toggle.' + which + (collapsed ? '.expand' : '.collapse');
        const fallback = {
            'wb.toggle.rail.collapse': 'Hide the side panel',
            'wb.toggle.rail.expand': 'Show the side panel',
            'wb.toggle.controls.collapse': 'Hide the control panel',
            'wb.toggle.controls.expand': 'Show the control panel',
        }[key];
        const label = (typeof t === 'function') ? t(key, fallback) : fallback;
        btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
        btn.setAttribute('aria-label', label);
        btn.setAttribute('data-hint', label);
        btn.setAttribute('data-i18n-aria', key);
        btn.setAttribute('data-i18n-hint', key);
    }

    // ── Apply ────────────────────────────────────────────────────────────────

    function apply() {
        const body = document.body;
        const on = active();
        // Classes are what the CSS reads; they are harmless outside the media
        // query, but inert is not — it must only apply while workbench is on.
        body.classList.toggle('wb-rail-collapsed', pref.railCollapsed && body.classList.contains('layout-workbench'));
        body.classList.toggle('wb-controls-collapsed', pref.controlsCollapsed && body.classList.contains('layout-workbench'));
        setInert(railHidden(), on && pref.railCollapsed);
        setInert(controlsHidden(), on && pref.controlsCollapsed);
        syncToggle('rail', pref.railCollapsed);
        syncToggle('controls', pref.controlsCollapsed);

        if (!on) {
            body.style.removeProperty('--wb-rail-w');
            body.style.removeProperty('--wb-controls-w');
            return;
        }
        const eff = effective();
        body.style.setProperty('--wb-rail-w', eff.rail + 'px');
        body.style.setProperty('--wb-controls-w', eff.controls + 'px');
        const sRail = document.getElementById('wb-splitter-rail');
        const sCtrl = document.getElementById('wb-splitter-controls');
        if (sRail) {
            sRail.setAttribute('aria-valuemin', String(RAIL.min));
            sRail.setAttribute('aria-valuemax', String(Math.round(eff.railMax)));
            sRail.setAttribute('aria-valuenow', String(pref.railCollapsed ? RAIL.strip : eff.rail));
        }
        if (sCtrl) {
            sCtrl.setAttribute('aria-valuemin', String(CONTROLS.min));
            sCtrl.setAttribute('aria-valuemax', String(Math.round(eff.controlsMax)));
            sCtrl.setAttribute('aria-valuenow', String(pref.controlsCollapsed ? CONTROLS.strip : eff.controls));
        }
        // Clearance, jump-bar tail and aria-current depend on these widths.
        requestAnimationFrame(() => {
            if (typeof sizeWorkbenchStageClearance === 'function') sizeWorkbenchStageClearance();
            if (typeof sizeWorkbenchTail === 'function') sizeWorkbenchTail();
            if (typeof markWorkbenchCurrent === 'function') markWorkbenchCurrent();
        });
    }

    // ── Persistence (debounced, through the settings POST) ──────────────────

    let saveTimer = null;
    const dirty = {};
    function save(keys) {
        keys.forEach(k => { dirty[k] = true; });
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
            const map = {
                workbench_rail_width: pref.rail,
                workbench_controls_width: pref.controls,
                workbench_rail_collapsed: pref.railCollapsed,
                workbench_controls_collapsed: pref.controlsCollapsed,
            };
            const body = {};
            Object.keys(dirty).forEach(k => { body[k] = map[k]; delete dirty[k]; });
            Object.assign(settings(), body);
            fetch('/settings', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            }).catch(() => {});
        }, SAVE_DEBOUNCE_MS);
    }

    // ── Public API ───────────────────────────────────────────────────────────

    function setCollapsed(which, collapsed, opts) {
        const key = which === 'rail' ? 'railCollapsed' : 'controlsCollapsed';
        if (pref[key] === !!collapsed) return;
        pref[key] = !!collapsed;
        apply();
        if (!opts || opts.save !== false) {
            save([which === 'rail' ? 'workbench_rail_collapsed' : 'workbench_controls_collapsed']);
        }
    }

    /* Expand whichever collapsed pane holds `el`. Returns true if it did. */
    function ensureOpen(el) {
        if (!el || !active()) return false;
        let opened = false;
        if (pref.controlsCollapsed) {
            const pane = document.getElementById('wb-controls');
            if (pane && pane.contains(el) && !el.closest('.reading-fab')) {
                setCollapsed('controls', false); opened = true;
            }
        }
        if (pref.railCollapsed && railHidden().some(h => h.contains(el))) {
            setCollapsed('rail', false); opened = true;
        }
        return opened;
    }

    function resetPanes() {
        pref.rail = null;
        pref.controls = CONTROLS.def;
        pref.railCollapsed = false;
        pref.controlsCollapsed = false;
        apply();
        save(['workbench_rail_width', 'workbench_controls_width',
            'workbench_rail_collapsed', 'workbench_controls_collapsed']);
    }

    // ── Shortcuts into a collapsed pane (Rule.md §2.41) ─────────────────────
    // shortcuts.js (shared verbatim with `online`, never edited here) treats an
    // inert control as absent, so with a pane collapsed Alt+R / K / L / 1–4
    // were announced as unavailable. This capture-phase listener runs first,
    // with the same gates (Alt only — no Ctrl/Meta/Shift, no repeat/IME, not
    // while typing or in a dialog, shortcuts enabled), and opens the pane that
    // holds the target control, so shortcuts.js then clicks the real control.
    const SHORTCUT_TARGETS = {
        KeyR: () => document.getElementById('run-script-btn'),
        KeyK: () => document.getElementById('file-search'),
        KeyL: () => document.getElementById('toggleContainer'),
        Digit1: () => document.querySelector('#measurement-mode button[data-mode="kinetics"]'),
        Digit2: () => document.querySelector('#measurement-mode button[data-mode="point"]'),
        Digit3: () => document.querySelector('#measurement-mode button[data-mode="calibrate"]'),
        Digit4: () => document.querySelector('#measurement-mode button[data-mode="report"]'),
    };

    function isTyping(target) {
        if (!target || target === document.body) return false;
        if (target.isContentEditable) return true;
        const tag = target.tagName;
        if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
        if (tag !== 'INPUT') return false;
        const type = (target.getAttribute('type') || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
    }

    function shortcutsEnabled() {
        if (window.OkapiShortcuts && typeof window.OkapiShortcuts.isEnabled === 'function') {
            return window.OkapiShortcuts.isEnabled();
        }
        return false;   // no shortcuts.js, nothing to help
    }

    function onShortcutKeydown(e) {
        if (!active() || !(pref.railCollapsed || pref.controlsCollapsed)) return;
        if (e.defaultPrevented || e.repeat || e.isComposing || e.keyCode === 229) return;
        if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        const code = (e.code || '').replace(/^Numpad(\d)$/, 'Digit$1');
        const target = SHORTCUT_TARGETS[code];
        if (!target || !shortcutsEnabled()) return;
        if (isTyping(e.target)) return;
        if (typeof Swal !== 'undefined' && typeof Swal.isVisible === 'function' && Swal.isVisible()) return;
        const el = target();
        // Only for a control that would be usable once shown: not one hidden
        // by the current mode, and not a disabled one (Alt+R during a run).
        if (!el || el.disabled || el.closest('.hidden')) return;
        ensureOpen(el);
    }
    document.addEventListener('keydown', onShortcutKeydown, true);

    window.ensureWorkbenchPaneOpen = ensureOpen;
    window.setWorkbenchPaneCollapsed = setCollapsed;
    window.resetWorkbenchPanes = resetPanes;
    window.applyWorkbenchPanes = apply;

    // ── Splitter behaviour ───────────────────────────────────────────────────

    function setWidth(which, px, opts) {
        const eff = effective();
        if (which === 'rail') pref.rail = Math.round(clamp(px, RAIL.min, eff.railMax));
        else pref.controls = Math.round(clamp(px, CONTROLS.min, eff.controlsMax));
        apply();
        if (!opts || opts.save !== false) {
            save([which === 'rail' ? 'workbench_rail_width' : 'workbench_controls_width']);
        }
    }

    function currentWidth(which) {
        const eff = effective();
        return which === 'rail' ? eff.rail : eff.controls;
    }

    function bindSplitter(which) {
        const sep = document.getElementById('wb-splitter-' + which);
        const toggle = document.getElementById('wb-' + which + '-toggle');
        if (!sep) return;
        const range = () => (which === 'rail'
            ? { min: RAIL.min, max: effective().railMax }
            : { min: CONTROLS.min, max: effective().controlsMax });
        // Left edge of the pane being resized (its width = pointer x - this).
        const paneLeft = () => {
            if (which === 'rail') return edge();
            const pane = document.getElementById('wb-controls');
            return pane ? pane.getBoundingClientRect().left : 0;
        };
        const isCollapsed = () => (which === 'rail' ? pref.railCollapsed : pref.controlsCollapsed);

        if (toggle) {
            toggle.addEventListener('click', () => setCollapsed(which, !isCollapsed()));
        }

        let dragging = false;
        let pointerId = null;
        sep.addEventListener('pointerdown', (e) => {
            if (!active() || (e.pointerType === 'mouse' && e.button !== 0)) return;
            if (isCollapsed()) setCollapsed(which, false);
            dragging = true;
            pointerId = e.pointerId;
            try { sep.setPointerCapture(e.pointerId); } catch (_) { /* old engines */ }
            sep.classList.add('is-dragging');
            document.body.classList.add('wb-resizing');
            e.preventDefault();
        });
        let raf = 0, lastX = 0;
        sep.addEventListener('pointermove', (e) => {
            if (!dragging || e.pointerId !== pointerId) return;
            lastX = e.clientX;
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                setWidth(which, lastX - paneLeft(), { save: false });
            });
        });
        const end = (e) => {
            if (!dragging || (e && e.pointerId !== pointerId)) return;
            dragging = false;
            try { sep.releasePointerCapture(pointerId); } catch (_) { /* already released */ }
            pointerId = null;
            sep.classList.remove('is-dragging');
            document.body.classList.remove('wb-resizing');
            save([which === 'rail' ? 'workbench_rail_width' : 'workbench_controls_width']);
        };
        sep.addEventListener('pointerup', end);
        sep.addEventListener('pointercancel', end);
        sep.addEventListener('lostpointercapture', end);

        sep.addEventListener('dblclick', () => {
            if (!active()) return;
            if (which === 'rail') pref.rail = null; else pref.controls = CONTROLS.def;
            if (isCollapsed()) setCollapsed(which, false);
            apply();
            save([which === 'rail' ? 'workbench_rail_width' : 'workbench_controls_width']);
        });

        sep.addEventListener('keydown', (e) => {
            if (!active() || e.altKey || e.ctrlKey || e.metaKey) return;
            const r = range();
            let next = null;
            switch (e.key) {
                case 'ArrowLeft': next = currentWidth(which) - (e.shiftKey ? 64 : 16); break;
                case 'ArrowRight': next = currentWidth(which) + (e.shiftKey ? 64 : 16); break;
                case 'Home': next = r.min; break;
                case 'End': next = r.max; break;
                case 'Enter':
                    e.preventDefault();
                    setCollapsed(which, !isCollapsed());
                    return;
                default: return;
            }
            e.preventDefault();
            if (isCollapsed()) setCollapsed(which, false);
            setWidth(which, next);
        });
    }

    // ── Init ─────────────────────────────────────────────────────────────────

    function init() {
        const s = settings();
        pref.rail = (typeof s.workbench_rail_width === 'number') ? s.workbench_rail_width : null;
        pref.controls = (typeof s.workbench_controls_width === 'number') ? s.workbench_controls_width : CONTROLS.def;
        pref.railCollapsed = s.workbench_rail_collapsed === true;
        pref.controlsCollapsed = s.workbench_controls_collapsed === true;
        bindSplitter('rail');
        bindSplitter('controls');
        let pending = false;
        window.addEventListener('resize', () => {
            if (pending) return;
            pending = true;
            requestAnimationFrame(() => { pending = false; apply(); });
        });
        apply();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
