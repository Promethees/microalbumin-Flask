/* ---------------------------------------------------------------------------
   Source colours: steps of one sequential ramp, read from the CSS tokens.

   `--ramp-1..--ramp-10` in style.css are a single hue stepped on lightness, with
   their own range per theme. sourceRamp(n) spreads n series across those ten
   stops (interpolating in sRGB between adjacent stops when n > 10), so two
   sources next to each other are next to each other in colour too. Reading the
   tokens instead of hardcoding hex keeps the chart, the source labels and the
   panel chrome on one palette, and makes a theme switch a repaint.
--------------------------------------------------------------------------- */
/* The classic UI style keeps its original 16-entry categorical palette, because
   that is what "the previous look" means; the instrument style uses the ramp. */
const CLASSIC_PLOT_COLORS = [
    'rgb(75, 192, 192)', 'rgb(255, 99, 132)', 'rgba(190, 136, 9, 1)',
    'rgb(54, 162, 235)', 'rgb(153, 102, 255)', 'rgba(139, 144, 75, 1)',
    'rgba(228, 87, 246, 1)', 'rgba(44, 136, 115, 1)', 'rgba(255, 159, 64, 1)',
    'rgba(199, 199, 199, 1)', 'rgba(83, 102, 255, 1)', 'rgba(255, 102, 178, 1)',
    'rgba(60, 179, 113, 1)', 'rgba(255, 140, 0, 1)', 'rgba(100, 149, 237, 1)',
    'rgba(216, 191, 216, 1)'
];

/* Which visual language is active. Read off the class the server stamped on
   <body> rather than USER_SETTINGS, so it is right even before that object is
   defined and can never disagree with what is on screen. */
function isClassicUI() {
    return document.body.classList.contains('ui-classic');
}

/* Workbench layout (ui_layout, Rule.md §2.41). Same rule as isClassicUI():
   read the server-stamped body class, never the setting. The layout only
   applies while the window meets WB_MQ (the same media query as style.css);
   below it the page is the stacked layout, so callers must ask every time. */
const WB_MQ = '(min-width: 1200px) and (min-height: 680px)';

function isWorkbenchLayout() {
    return document.body.classList.contains('layout-workbench') &&
        !!(window.matchMedia && window.matchMedia(WB_MQ).matches);
}

/* Bring `el` into view inside its own scroll pane, never the page. For the
   data display that means the stage's top, where the sticky chart lives. */
function revealInPane(el) {
    if (!el) return;
    // A collapsed pane is expanded first (workbench-panes.js).
    if (typeof ensureWorkbenchPaneOpen === 'function') ensureWorkbenchPaneOpen(el);
    if (el.id === 'data-display-section' || el.id === 'chart-container') {
        const stage = document.getElementById('wb-stage');
        if (stage) { stage.scrollTop = 0; return; }
    }
    let scroller = el.parentElement;
    while (scroller && scroller !== document.body) {
        const oy = getComputedStyle(scroller).overflowY;
        if ((oy === 'auto' || oy === 'scroll') &&
            scroller.scrollHeight > scroller.clientHeight + 2) break;
        scroller = scroller.parentElement;
    }
    if (!scroller || scroller === document.body) return;
    const r = el.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    // Honour the pane's scroll-padding: in the stage it is the pinned chart,
    // and a control revealed at the scrollport's raw top sits under it.
    const pad = parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0;
    if (r.top < sr.top + pad || r.bottom > sr.bottom) {
        scroller.scrollTop += r.top - sr.top - pad - 4;
    }
}

/* The visible jump targets, in pane order. */
function _workbenchJumpTargets() {
    return [...document.querySelectorAll('#wb-jumpbar [data-wb-target]')]
        .filter(btn => !btn.classList.contains('hidden'))
        .map(btn => ({ btn, el: document.getElementById(btn.getAttribute('data-wb-target')) }))
        .filter(x => x.el);
}

/* aria-current follows the section whose top has passed the jump bar's
   bottom edge (the last such one). Recomputed on pane scroll, after a mode
   change, and after a jump. */
function markWorkbenchCurrent() {
    const bar = document.getElementById('wb-jumpbar');
    if (!bar || !isWorkbenchLayout()) return;
    const edge = bar.getBoundingClientRect().bottom + 8;
    const targets = _workbenchJumpTargets();
    let current = targets.length ? targets[0].btn : null;
    targets.forEach(({ btn, el }) => {
        if (el.getBoundingClientRect().top <= edge) current = btn;
    });
    bar.querySelectorAll('[data-wb-target]').forEach(btn => {
        if (btn === current) btn.setAttribute('aria-current', 'true');
        else btn.removeAttribute('aria-current');
    });
}

/* Give the control pane exactly the trailing room its last visible section
   needs to scroll up to the jump bar (the ::after spacer), so every jump
   lands — without a screen of blank pane when it is not needed. */
function sizeWorkbenchTail() {
    const pane = document.getElementById('wb-controls');
    const bar = document.getElementById('wb-jumpbar');
    if (!pane || !bar) return;
    if (!isWorkbenchLayout() || document.body.classList.contains('wb-controls-collapsed')) {
        pane.style.removeProperty('--wb-controls-tail');
        return;
    }
    const targets = _workbenchJumpTargets();
    const last = targets.length ? targets[targets.length - 1].el : null;
    if (!last) { pane.style.setProperty('--wb-controls-tail', '0px'); return; }
    // Everything from the last section's top to the end of the pane's content
    // (excluding the spacer itself) must fill the pane below the bar.
    const current = parseFloat(pane.style.getPropertyValue('--wb-controls-tail')) || 0;
    const below = (pane.scrollHeight - current) -
        (last.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop);
    const need = Math.max(0, Math.ceil(pane.clientHeight - bar.offsetHeight - below));
    if (need !== current) pane.style.setProperty('--wb-controls-tail', need + 'px');
}

/* Keep the stage clear of the fixed top-right cluster (User Guide, Shutdown,
   and the session timer when it is shown). Measured, not guessed: a
   translated label can wrap and make the cluster taller. */
function sizeWorkbenchStageClearance() {
    if (!isWorkbenchLayout()) { document.body.style.removeProperty('--wb-stage-clear'); return; }
    const cluster = document.getElementById('top-right-controls');
    const main = document.getElementById('main-content');
    if (!cluster || !main || main.classList.contains('hidden')) return;
    const need = Math.ceil(cluster.getBoundingClientRect().bottom - main.getBoundingClientRect().top) + 8;
    if (need > 0) document.body.style.setProperty('--wb-stage-clear', need + 'px');
}

/* Jump bar: hide a button whose section the mode hides (MODE_VISIBILITY stays
   authoritative), so the bar never offers a jump to nothing. */
function syncWorkbenchJumpbar() {
    document.querySelectorAll('#wb-jumpbar [data-wb-target]').forEach(btn => {
        const target = document.getElementById(btn.getAttribute('data-wb-target'));
        // The .hidden class, not the hidden attribute: the base button rule's
        // display would override the attribute's UA style.
        btn.classList.toggle('hidden', !target || target.classList.contains('hidden'));
    });
    sizeWorkbenchTail();
    markWorkbenchCurrent();
}

function initWorkbenchJumpbar() {
    const bar = document.getElementById('wb-jumpbar');
    const pane = document.getElementById('wb-controls');
    if (!bar || !pane) return;
    const reduceMotion = () => !!(window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    bar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-wb-target]');
        if (!btn) return;
        const target = document.getElementById(btn.getAttribute('data-wb-target'));
        if (!target) return;
        if (!isWorkbenchLayout()) {
            target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
            return;
        }
        sizeWorkbenchTail();
        // Scroll only the control pane, so the section's top lands just
        // under the sticky bar (scrollIntoView would also nudge the page).
        const delta = target.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
        pane.scrollTo({ top: pane.scrollTop + delta, behavior: reduceMotion() ? 'auto' : 'smooth' });
    });
    let ticking = false;
    pane.addEventListener('scroll', () => {
        if (ticking) return;
        ticking = true;
        requestAnimationFrame(() => { ticking = false; markWorkbenchCurrent(); });
    }, { passive: true });

    // Re-measure when anything that moves the panes or the cluster changes:
    // a section collapsing, the window crossing the breakpoint, the strip
    // opening (a body class), the timer widget appearing, or <main> showing.
    let pending = false;
    const relayout = () => {
        if (pending) return;
        pending = true;
        requestAnimationFrame(() => {
            pending = false;
            sizeWorkbenchStageClearance();
            sizeWorkbenchTail();
            markWorkbenchCurrent();
        });
    };
    window.addEventListener('resize', relayout);
    if (window.ResizeObserver) {
        const ro = new ResizeObserver(relayout);
        ro.observe(pane);
        [...pane.children].forEach(c => ro.observe(c));
        const cluster = document.getElementById('top-right-controls');
        if (cluster) ro.observe(cluster);
    }
    if (window.MutationObserver) {
        const mo = new MutationObserver(relayout);
        mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
        const main = document.getElementById('main-content');
        if (main) mo.observe(main, { attributes: true, attributeFilter: ['class'] });
    }
    syncWorkbenchJumpbar();
    relayout();
}

function _rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
    return [h, s, l];
}

/* The ramp's base colour (`chart_ramp_color`), or null for the theme tokens. */
function rampBaseColor() {
    const v = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS)
        ? USER_SETTINGS.chart_ramp_color : null;
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim()))
        ? v.trim() : null;
}

function rampStops() {
    const css = getComputedStyle(document.body);
    const stops = [];
    for (let i = 1; i <= 10; i++) {
        const v = css.getPropertyValue(`--ramp-${i}`).trim();
        if (v) stops.push(v);
    }
    // A stylesheet that failed to load must not take the chart down with it.
    const base = stops.length ? stops : ['#b85207', '#d98558', '#ffc3a4'];

    // A user-chosen base re-hues the ramp rather than replacing it. Each stop
    // keeps the *lightness* the tokens were validated on (monotonic, >= 3:1
    // against the well, Rule.md 2.33) and takes the pick's hue; its saturation
    // is scaled by how saturated the pick is relative to the ramp's own middle,
    // so a muted choice mutes the whole ramp and a grey one greys it out — which
    // is why there is no separate greyscale palette.
    const picked = rampBaseColor();
    if (!picked) return base;

    const hsl = base.map((c) => _rgbToHsl(_hexToRgb(c)));
    const [ph, ps] = _rgbToHsl(_hexToRgb(picked));
    const mid = hsl[Math.floor(hsl.length / 2)][1] || 1;
    const satScale = Math.max(0, Math.min(2, ps / mid));
    // Hex out, not `hsl(...)`: sourceRamp() interpolates between adjacent stops
    // with _hexToRgb() when there are more series than stops, and an hsl string
    // would parse to NaN there — exactly the 12-source case this exists for.
    return hsl.map(([, s, l]) =>
        _hslToHex(ph, Math.max(0, Math.min(1, s * satScale)), l));
}

function _hslToHex(h, s, l) {
    const f = (n) => {
        const k = (n + h * 12) % 12;
        const a = s * Math.min(l, 1 - l);
        const v = l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
        return Math.round(255 * v);
    };
    return '#' + [f(0), f(8), f(4)]
        .map((v) => v.toString(16).padStart(2, '0')).join('');
}

function _hexToRgb(hex) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function sourceRamp(count) {
    if (isClassicUI()) return CLASSIC_PLOT_COLORS;
    const stops = rampStops();
    const n = Math.max(1, count | 0);
    if (n === 1) return [stops[stops.length - 1]];
    const out = [];
    for (let i = 0; i < n; i++) {
        const t = (i / (n - 1)) * (stops.length - 1);
        const lo = Math.floor(t);
        const hi = Math.min(stops.length - 1, lo + 1);
        const f = t - lo;
        if (f === 0 || lo === hi) {
            out.push(stops[lo]);
            continue;
        }
        const a = _hexToRgb(stops[lo]);
        const b = _hexToRgb(stops[hi]);
        const mix = a.map((v, k) => Math.round(v + (b[k] - v) * f));
        out.push(`rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`);
    }
    return out;
}

/* ---------------------------------------------------------------------------
   Bulk palette choice ("Line styles" panel, `chart_palette`).

   `ramp` is the default and what Rule.md 2.33 argues for: sources are ordered,
   so their colours are ordered. The two alternatives exist for the case that
   argument does not cover — a file with more sources than the ten-stop ramp can
   keep apart, where neighbouring series become one indistinguishable band. They
   are a user's explicit choice, never the default, and neither introduces a new
   hardcoded series colour: `distinct` reuses the classic categorical palette
   already defined above, `grey` is generated.
--------------------------------------------------------------------------- */
function seriesPalette(count) {
    const mode = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS)
        ? USER_SETTINGS.chart_palette : 'ramp';
    if (mode === 'distinct') return CLASSIC_PLOT_COLORS;
    return sourceRamp(count);
}

/* Dash patterns for `chart_dash_mode: "cycle"`. Solid first, so a single-source
   file looks exactly as it always did. */
const SERIES_DASHES = [[], [6, 4], [2, 3], [8, 3, 2, 3], [12, 4], [1, 3]];

function seriesDash(index) {
    const mode = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS)
        ? USER_SETTINGS.chart_dash_mode : 'none';
    if (mode !== 'cycle') return [];
    return SERIES_DASHES[index % SERIES_DASHES.length];
}

function seriesLineWidth() {
    const w = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS)
        ? Number(USER_SETTINGS.chart_line_width) : 2;
    return Number.isFinite(w) ? Math.max(1, Math.min(6, w)) : 2;
}

function initDefaultState() {
    [
        'point-json-exp-section',
        'cal-json-exp-section',
        'select-quantity-section',
        'derived-concentration-section',
        'set-exp-point-section',
        'turn-cal-section',
        'select-regress-algo',
        'select-time-point',
        'export-coef'
    ].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    ['terminate-script-btn', 'go-to-btn'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.remove('blinking');
    });
}

// Is the SSE session stream currently delivering this run's rows and log text?
// When it is, the fallback polls below stand down. Guarded rather than calling
// isLiveStreamActive() directly so that a missing live-stream.js degrades to the
// old polling behaviour instead of throwing inside a setInterval callback.
function liveStreamCarrying() {
    return typeof isLiveStreamActive === 'function' && isLiveStreamActive();
}

const AppState = {
    myChart: null,
    scriptRunning: false,
    currentMeasurementMode: modeDiv.getAttribute('data-value'),
    currentFile: null,
    prevFile: null,
    currentJSON: null,
    currentJSONcontent: null,
    refCalPoint: null,
    globalAnalysis: null,
    prevDropdownEntries: null,
    exp_json_content: null,
    currentDirectory: DATA_ROOT,
    exportPath: DATA_ROOT,
    processedExpPath: DATA_ROOT,
    processedCdcPath: DATA_ROOT,
    jsonPath: JSON_ROOT,
    chartInstances: {},
    responseData: null,
    metaData: null,
    lightDisplay: !document.body.classList.contains('dark'),
    globalEstimatedValue: null,
    multiSource: false,
    numSources: 1,
    // Shared chart palette — report.js preview/export charts read this too.
    //
    // The sources of a multi-source file are the standards of one series, read
    // through the cuvettes of consecutive multiplexer channels: ORDERED data.
    // A cycled categorical palette (the old 16 rainbow entries) threw away that
    // order and made source 3 look unrelated to source 4. These are steps of one
    // sequential ramp instead — `--ramp-1..10` in style.css, re-stepped per theme
    // and validated for monotonic lightness and >= 3:1 against the plot well.
    // It is a getter so a theme switch repaints from the live tokens.
    get plotColors() {
        // Sized to the file's own source count so the series span the whole ramp:
        // three sources are dark / middle / light, not the first three steps. Every
        // consumer indexes with `% length`, so a short array stays safe.
        return seriesPalette(Math.max(2, this.numSources || 1));
    },
    quantity_input: temp_quantity_input,
    report_root_path: REPORT_ROOT,

    currentReportSubject: null,
    lastAnalyses: null,

    // File Selection table state (CSV files). fileMeta maps name -> {mtime, display};
    // fileNames is the last filtered list currently shown; fileSortOrder is the active
    // sort order ("name_asc" | "name_desc" | "date_asc" | "date_desc").
    fileMeta: (typeof FILE_META !== 'undefined' && FILE_META) ? FILE_META : {},
    fileNames: [],
    fileSortOrder: (typeof FILE_SORT_ORDER !== 'undefined' && FILE_SORT_ORDER) ? FILE_SORT_ORDER : 'date_desc',
    // Per-file identity (name -> {measurement, unit, concen_unit}) for the CSV and
    // calibration-JSON tables — drives the identity badge and the CSV↔JSON pairing
    // match. Refreshed from /browse and /get_json_cal alongside *Meta.
    fileIdentity: (typeof FILE_IDENTITY !== 'undefined' && FILE_IDENTITY) ? FILE_IDENTITY : {},
    jsonIdentity: (typeof CAL_JSON_IDENTITY !== 'undefined' && CAL_JSON_IDENTITY) ? CAL_JSON_IDENTITY : {},
    // Modified-date metadata + last-rendered names for the calibration-JSON table
    // (#json-table) and the report-subject folder table (#file-table in report mode).
    // Both reuse fileSortOrder as the shared sort preference.
    jsonMeta: (typeof CAL_JSON_META !== 'undefined' && CAL_JSON_META) ? CAL_JSON_META : {},
    jsonNames: [],
    reportMeta: {},
    reportNames: [],
    reset: function () {
        this.myChart = null;
        // Stop a run only if this page is driving one. A page load always
        // arrives with scriptRunning false, so a reload (F5, or a language or
        // style change) leaves the logger alone and resyncRunningSession()
        // picks the run back up (Rule.md §2.39).
        // statusCheckInterval covers the server dying mid-run: the status poll's
        // error handler clears scriptRunning first, but the page is still
        // showing the run and must go back to idle.
        const stopRun = this.scriptRunning
            || (typeof statusCheckInterval !== 'undefined' && statusCheckInterval !== null);
        this.scriptRunning = false;
        // Mirror the selected mode button rather than hard-coding "kinetics", so the
        // internal mode and the #measurement-mode highlight never desync. init.js sets
        // the button on load (kinetics on a restart-reset, else USER_SETTINGS.default_mode);
        // fall back to "kinetics" if the button is somehow unset.
        this.currentMeasurementMode = (typeof modeDiv !== 'undefined' && modeDiv.getAttribute('data-value')) || "kinetics";
        this.currentFile = null;
        this.currentJSON = null;
        this.currentJSONcontent = null;
        this.refCalPoint = null;
        this.globalAnalysis = null;
        this.prevDropdownEntries = null;
        this.currentReportSubject = null;
        this.exp_json_content = null;
        this.responseData = null;
        this.metaData = null;
        this.globalEstimatedValue = null;
        this.lastAnalyses = null;
        this.currentDirectory = DATA_ROOT;
        this.exportPath = DATA_ROOT;
        this.multiSource = false;
        this.numSources = 1;
        if (this.chartInstances) {
            Object.keys(this.chartInstances).forEach(key => delete this.chartInstances[key]);
        }
        if (stopRun) terminateScript();
    }
};

// Set initial checkbox states and toggle quantity visibility based on passed isFullDisplay
const fullDisplayCheckboxes = document.querySelectorAll('input[id^="full-display-"]');
fullDisplayCheckboxes.forEach(cb => cb.checked = isFullDisplay);
const quantityLabels = document.querySelectorAll('label[id^="quantity-checkboxes-"]');
quantityLabels.forEach(ql => {
    if (isFullDisplay) {
        ql.classList.remove('hidden');
    } else {
        ql.classList.add('hidden');
    }
});

const input = document.getElementById("window-size");


// Render the regression-function description (title + MathJax formula) and the
// selected-quantity label for the active calibration mode. Called on page init
// (below) and from toggleMode() in data-handling.js.
function updateRegressionDescription() {
    const select = document.getElementById("exp-json-regress-algo");
    const selected = select.value;
    const desc = descriptions[selected];
    document.getElementById("func-desc").innerHTML = `
        <h2>${desc.title}</h2>
        <p>${desc.math}</p>
        <p>${desc.text}</p>
      `;
    MathJax.typeset();
    if (calDiv.getAttribute('data-value') === "kinetics") {
        const sel_quant = document.querySelector("#regressed-quantity");
        document.querySelector("#selected-quantity").textContent = sel_quant.options[sel_quant.selectedIndex].dataset.original;
    } else {
        const sel_time = document.querySelector("#regressed-time-point");
        if (sel_time.value) {
            document.querySelector("#selected-quantity").textContent = "Endpoint Value at " + sel_time.value + " minute";
        } else {
            document.querySelector("#selected-quantity").textContent = "Endpoint Value";
        }
    }
}

const descriptions = {
    polynomial: {
        title: "Polynomial Function (Second Degree)",
        math: "\\[ [S] = ax^2 + bx + c \\]",
        text: "A second-degree polynomial function, also known as a quadratic function, has the form \\( ax^2 + bx + c \\), where \\( a \\neq 0 \\), \\( [S] \\) is <span class=\"sel-quantity\">Initial Analyte Concentration</span>, \\( x \\) is <span class=\"sel-quantity\" id=\"selected-quantity\"></span>."
    },
    linear: {
        title: "Linear Function",
        math: "\\[ [S] = ax + b \\]",
        text: "A linear function represents a straight line with slope \\( a \\) and y-intercept \\( b \\). It models relationships with a constant rate of change, where \\( [S] \\) is <span class=\"sel-quantity\">Initial Analyte Concentration</span>, \\( x \\) is <span class=\"sel-quantity\" id=\"selected-quantity\"></span>."
    },
    logarithmic: {
        title: "Logarithmic Function",
        math: "\\[ [S] = a \\ln(x + b) + c \\]",
        text: "A logarithmic function, based on the natural logarithm, grows slowly for large \\( x \\). It’s used to model phenomena like growth rates or data with diminishing returns, where \\( [S] \\) is <span class=\"sel-quantity\">Initial Analyte Concentration</span>, \\( x \\) is <span class=\"sel-quantity\" id=\"selected-quantity\"></span>, \\( a \\) scales the curve and \\( b \\), \\( c \\) shifts it along the coordinates."
    },
    exponential: {
        title: "Exponential Function",
        math: "\\[ [S] = a e^{bx} + c \\]",
        text: "An exponential function grows or decays rapidly based on the exponent \\( bx \\). It’s used for processes like population growth or radioactive decay, where \\( [S] \\) is <span class=\"sel-quantity\">Initial Analyte Concentration</span>, \\( x \\) is <span class=\"sel-quantity\" id=\"selected-quantity\"></span>, \\( a \\) is the initial value, \\( b \\) determines the rate, while \\( c \\) shifts it."
    },
    'Michaelis-Menten': {
        title: "Michaelis-Menten Function",
        math: "\\[ [S] = \\frac{K_m x}{V_{\\max} - x} \\]",
        text: "The Michaelis-Menten function models enzyme kinetics, where \\( x \\) is <span class=\"sel-quantity\" id=\"selected-quantity\"></span>, \\( V_{\\max} \\) is the maximum rate, \\( [S] \\) is <span class=\"sel-quantity\">Initial Analyte Concentration</span>, and \\( K_m \\) is the analyte concentration at half \\( V_{\\max} \\)."
    }
};

input.addEventListener("keydown", function (e) {
    // Allow: ArrowUp, ArrowDown, Tab, etc.
    if (
        ["ArrowUp", "ArrowDown", "Tab"].includes(e.key)
    ) return;

    // Prevent all other key presses
    e.preventDefault();
});

function clearCache() {
    $.ajax({
        url: '/clear_cache',
        type: 'POST',
        success: function (response) {
            if (response.status === 'success' && response.action === 'clear_storage') {
                // Clear localStorage and sessionStorage
                localStorage.clear();
                sessionStorage.clear();
                $append("log-display", "Client-side cache cleared.\n");
                // Optionally reload the page to ensure fresh content
                window.location.reload(true); // true forces reload from server, bypassing cache
            } else {
                $append("log-display", `Error clearing cache: ${response.message}\n`);
            }
        },
        error: function (jqXHR, textStatus, errorThrown) {
            console.error("Clear cache AJAX error:", textStatus, errorThrown);
            $append("log-display", "Error: Failed to clear cache\n");
        }
    });
}

function checkServerStatus() {
    $.get('/ping')
        .done(function () {
            if (!serverAvailable) {
                console.info('Server is back up, resuming polling...');
                serverAvailable = true;
            }
        })
        .fail(function () {
            if (serverAvailable) {
                console.warn('Server is down, pausing polling, clearing cache and resetting state...');
                clearCache();
                serverAvailable = false;
                AppState.reset();
            }
        });
}

$(document).ready(function () {
    AppState.reset();
    initWorkbenchJumpbar();

    // When server is Down, reset global variables
    serverCheckInterval = setInterval(checkServerStatus, 5000);

    initDefaultState();

    // Realize the selected mode's section layout on load. init.js sets the
    // #measurement-mode button (kinetics on a restart-reset, else USER_SETTINGS.default_mode)
    // and AppState.reset() mirrors it; switchingModes applies the matching sections (and, for
    // report mode, the report directory) that previously only ran on a button click — so a
    // non-kinetics default_mode no longer comes up with the kinetics layout. Runs after
    // initDefaultState() because that hides sections point/calibrate modes need shown. Silent:
    // this is the default layout, not a user-initiated switch.
    const _initialMode = modeDiv.getAttribute('data-value') || 'kinetics';
    switchingModes(_initialMode, { silent: true });
    // Only now pick up a run already going: reset() and switchingModes() above
    // stop a run when scriptRunning is set, and must see it still false.
    if (typeof resyncRunningSession === 'function') resyncRunningSession();
    if (_initialMode === 'calibrate') $hidden(["num-sources-section"]);

    // Load data subfolders into the picker and selects; auto-select saved preference.
    // Skipped in report mode — switchingModes pointed the directory at the report root, and
    // selecting a data subfolder would override it.
    loadDataFolders().then(function () {
        if (_initialMode !== 'report' && typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS.default_subfolder) {
            const container = document.getElementById('data-folder-list');
            if (container) {
                const item = container.querySelector(
                    `div[data-name="${CSS.escape(USER_SETTINGS.default_subfolder.toLowerCase())}"]`
                );
                if (item) item.click();
            }
        }
    });
    if (typeof loadReportSubjectsForPicker === 'function') loadReportSubjectsForPicker();

    // Poll logs every 2 seconds if script is running.
    // Fallback only: while the SSE session stream is carrying the run, log text
    // is pushed as deltas and re-fetching the whole log file would both duplicate
    // the work and fight the stream over #log-display (see live-stream.js).
    logInterval = setInterval(function () {
        if (!serverAvailable) return;
        if (AppState.scriptRunning && !liveStreamCarrying()) {
            fetchLogs();
        }
    }, 2000);

    // Periodically update file table every 0.5 seconds
    updateInterval = setInterval(function () {
        if (!serverAvailable) return;
        // Nobody is looking at a hidden tab's file table; it catches up on the
        // visibilitychange below instead of polling in the background.
        if (!document.hidden) updateDirectory(AppState.currentDirectory, false);

        chartFallbackTick();

        if (!AppState.currentJSON) {
            $hidden(["derived-concentration-section"]);
        }


    }, 500);

    // Add click event to each button
    modeButtons.forEach(mode => {
        mode.addEventListener('click', () => {
            selectButton(mode, modeButtons, modeDiv);
            switchingModes(modeDiv.getAttribute('data-value'));
            if (modeDiv.getAttribute('data-value') === "calibrate") {
                $hidden(["num-sources-section"]);
            }
            saveUserSetting('default_mode', modeDiv.getAttribute('data-value'));
            deselectFile();
            deselectFile("#json-table");
        });
    });

    document.getElementById('window-size')?.addEventListener('change', function () {
        const ws = parseInt(this.value, 10);
        if (!isNaN(ws) && ws >= 2) saveUserSetting('default_window_size', ws);
    });

    document.getElementById("cal-json-exp-section").addEventListener("change", () => {
        AppState.currentFile = null;
    });

    calButtons.forEach(cal => {
        cal.addEventListener('click', () => {
            selectButton(cal, calButtons, calDiv);
            switchingCalModes(calDiv.getAttribute('data-value'));
            deselectFile();
        })
    })

    document.getElementById('data-display-section')
        .classList.toggle('hidden', !AppState.currentFile);

    // Initialize dynamic widths for range inputs
    ['range-value-start', 'range-value-end'].forEach(id => {
        const el = document.getElementById(id);
        if (el && typeof adjustInputWidth === 'function') {
            adjustInputWidth(el);
        }
    });

    updateRegressionDescription();
});

// Per-mode element visibility. Applied by applyModeVisibility(); the arrays
// are the exact hide/show sets the four mode functions used inline before.
const MODE_VISIBILITY = {
    kinetics: {
        hide: [
            'select-quantity-section',
            'point-json-exp-section',
            'cal-json-exp-section',
            'set-exp-point-section',
            'turn-cal-section',
            'select-time-point',
            'select-regress-algo',
            'export-coef',
            'func-desc',
            'report-console-section',
            // Turn axis is a point-mode-only concept (Rule §2.27).
            'cdc-axis-control',
        ],
        show: [
            'window-size-section',
            'cal-json-sel-section',
            'kinetics-lines',
            'json-display',
            'export-analysis',
            'range-display',
            'range-display-header',
            'range-collapse',
            'time-unit-row',
            'log-cdc-data',
            'options-section',
            'source-options',
            'normalize-mode-section',
            'select-source-to-export',
            'split-source-section',
            'open-all-analysis-section',
            'top-left-dir-section',
            'main-directory-section',
        ],
    },
    report: {
        hide: [
            'point-json-exp-section',
            'cal-json-exp-section',
            'select-quantity-section',
            'derived-concentration-section',
            'set-exp-point-section',
            'turn-cal-section',
            'select-regress-algo',
            'select-time-point',
            'export-coef',
            'window-size-section',
            'cal-json-sel-section',
            'kinetics-lines',
            'json-display',
            'export-analysis',
            'range-display',
            'log-cdc-data',
            'options-section',
            'source-options',
            'normalize-mode-section',
            'select-source-to-export',
            'split-source-section',
            'data-display-section',
            'num-sources-section',
            'top-left-dir-section',
            'main-directory-section',
        ],
        show: [
            'report-console-section',
            'file-selection',
        ],
    },
    point: {
        hide: [
            'window-size-section',
            'select-quantity-section',
            'point-json-exp-section',
            'kinetics-lines',
            'cal-json-exp-section',
            'select-time-point',
            'select-regress-algo',
            'export-coef',
            'func-desc',
            'report-console-section',
            // Default hidden in point mode; applyTurnCalUI() shows it (and hides
            // set-exp-point-section) only for a Turn file (Rule §2.27).
            'turn-cal-section',
            // Point mode has no per-source kinetics analysis panels, so the
            // Expand/Collapse-all-analyses toggle is meaningless here.
            'open-all-analysis-section',
            // Display range (From/To + Save Range/Normalize) does not apply in
            // point mode; the Time unit selector (time-unit-row) is kept.
            'range-display-header',
            'range-collapse',
        ],
        show: [
            'cal-json-sel-section',
            'json-display',
            'export-analysis',
            'set-exp-point-section',
            'range-display',
            'log-cdc-data',
            'options-section',
            'source-options',
            'normalize-mode-section',
            'select-source-to-export',
            'split-source-section',
            'top-left-dir-section',
            'main-directory-section',
            'cdc-axis-control',
        ],
    },
    calibrate: {
        hide: [
            'point-json-exp-section',
            'cal-json-sel-section',
            'kinetics-lines',
            'json-display',
            'export-analysis',
            'turn-cal-section',
            'range-display',
            'full-display-section',
            'split-source-section',
            'log-cdc-data',
            'window-size-section',
            'options-section',
            'source-options',
            'normalize-mode-section',
            'select-source-to-export',
            'source-options',
            'num-sources-section',
            'report-console-section',
        ],
        show: [
            'cal-json-exp-section',
            'select-regress-algo',
            'export-coef',
            'func-desc',
            'open-all-analysis-section',
            'top-left-dir-section',
            'main-directory-section',
        ],
    },
};

function applyModeVisibility(mode) {
    const cfg = MODE_VISIBILITY[mode];
    $hidden(cfg.hide, true);
    $hidden(cfg.show, false);
    // Turn is a point-mode-only axis (Rule §2.27). Outside point mode, actively
    // DISABLE the Turn checkbox rather than merely hiding its control — a hidden
    // but still-checked box would make a kinetics/calibrate CDC capture record
    // axis:'turn' (runScript reads cdc-axis-turn.checked regardless of mode).
    // Re-entering point mode restores the box from the saved cdc_axis default;
    // USER_SETTINGS is never touched so the user's default is preserved.
    const axisBox = document.getElementById('cdc-axis-turn');
    if (axisBox) {
        if (mode === 'point') {
            axisBox.disabled = false;
            axisBox.checked = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS.cdc_axis === 'turn');
        } else {
            axisBox.checked = false;
            axisBox.disabled = true;
        }
    }
    // The Auto/Manual run-mode control is point-mode + Turn only (Rule §2.27).
    if (typeof updateRunModeVisibility === 'function') updateRunModeVisibility();
    syncWorkbenchJumpbar();
}

// Shared header reset for the file-based modes (kinetics / point / calibrate).
function setFileSelectionHeader() {
    const label = document.getElementById("file-selection-label");
    if (label) label.textContent = "File Selection";
    const tableHeader = document.getElementById("file-table-header-name");
    if (tableHeader) tableHeader.innerText = "File Name";
    const searchInput = document.getElementById("file-search");
    if (searchInput) searchInput.placeholder = "Search: name [meas] [unit] [concen]";
}

function kineticsModeBehaviour() {
    applyModeVisibility('kinetics');
    setFileSelectionHeader();
}


function reportModeBehaviour() {
    applyModeVisibility('report');

    // Reposition/Focus folder browser
    document.getElementById("file-selection").classList.remove('hidden');
    document.getElementById("report-console-section").classList.add('hidden');

    // Update Header
    const label = document.getElementById("file-selection-label");
    if (label) label.textContent = "Folder Selection";
    document.getElementById("file-search").placeholder = "Search subject folders...";
}

function pointModeBehaviour() {
    applyModeVisibility('point');
    setFileSelectionHeader();
}




function calModeBehaviour() {
    applyModeVisibility('calibrate');
    setFileSelectionHeader();

    // Configure range input
    const rangeValue = document.getElementById('range-value');
    if (rangeValue) {
        rangeValue.value = '';
        rangeValue.disabled = true;
        rangeValue.placeholder = 'Disabled in Calibration mode';
    }

    // Conditional behavior
    if (calDiv.getAttribute('data-value') === 'kinetics') calKineticsBehaviour();
    else calPointBehaviour();

    // Only stop a run this page is driving. The initial mode is applied on
    // every page load, and default_mode may be calibrate: an unconditional
    // stop here killed a running reading on reload (Rule.md §2.39).
    if (AppState.scriptRunning) terminateScript();

    AppState.numSources = 1;

    document.getElementById('filter-source').checked = false;
    document.getElementById('normalize-mode').checked = false;
}


function calKineticsBehaviour() {
    document.getElementById('select-quantity-section')?.classList.remove('hidden');
    document.getElementById('select-time-point')?.classList.add('hidden');
}

function calPointBehaviour() {
    document.getElementById('select-quantity-section')?.classList.add('hidden');
    document.getElementById('select-time-point')?.classList.remove('hidden');
}

// Refresh the file table as soon as a hidden tab is shown again (the poll
// skips the directory while the tab is hidden).
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && serverAvailable && AppState.currentDirectory) {
        updateDirectory(AppState.currentDirectory, false);
    }
});

let isUpdatingDirectory = false;
function updateDirectory(path, deselect, changeToCalibrate = false) {
    if (isUpdatingDirectory && !deselect) {
        return Promise.resolve();
    }
    isUpdatingDirectory = true;

    if (AppState.currentMeasurementMode !== "calibrate" && AppState.currentMeasurementMode !== "report") {
        //Change #cal-mode-select in the background before switching to calibrate mode
        calDiv.setAttribute('data-value', `${AppState.currentMeasurementMode}`);
        calButtons.forEach(button => {
            if (button.getAttribute('data-mode') === AppState.currentMeasurementMode) {
                button.classList.add('selected');
            } else {
                button.classList.remove('selected');
            }
        })
    }
    if (changeToCalibrate) {
        selectButton(modeButtons[2], modeButtons, modeDiv);
        AppState.currentMeasurementMode = "calibrate";
        AppState.currentFile = null;
        calModeBehaviour();
    }

    const browsePromise = new Promise((resolve) => {
        $.post('/browse', { path: path }, function (response) {
            if (response.status === 'success') {
                AppState.currentDirectory = response.path;
                if (getBtnChecked("same-dir-as-data")) {
                    AppState.exportPath = response.path;
                }
                if (typeof updateFolderListSelection === 'function') {
                    updateFolderListSelection(response.path);
                }
                $hidden(["error-message"]);

                // Refresh per-file modified-date metadata for the File Selection table.
                AppState.fileMeta = response.files_meta || {};
                AppState.fileIdentity = response.files_identity || {};

                // updateFileTable returns a Promise
                if (AppState.currentMeasurementMode !== 'report') {
                    updateFileTable(response.files, deselect).then(resolve);
                } else {
                    resolve();
                }
                if (deselect) {
                    deselectFile();
                }
            } else {
                $showText("error-message", response.message);
                resolve();
            }
        }).fail(function (jqXHR, textStatus, errorThrown) {
            console.error("AJAX error:", textStatus, errorThrown);
            $showText("error-message", "Error updating directory");
            resolve();
        });
    });

    const jsonPromise = new Promise((resolve) => {
        if (AppState.currentMeasurementMode === 'report') {
            $.get('/get_report_subjects', function (response) {
                if (response.status === 'success') {
                    AppState.reportMeta = response.subjects_meta || {};
                    updateReportTable(response.subjects);
                }
                resolve();
            }).fail(resolve);
        } else {
            $.get('/get_json_cal', { mode: AppState.currentMeasurementMode, numSources: AppState.numSources },
                function (response) {
                    AppState.jsonMeta = response.files_meta || {};
                    AppState.jsonIdentity = response.files_identity || {};
                    updateJSONTable(response.files);
                    resolve();
                }).fail(resolve);
        }
    });

    return Promise.all([browsePromise, jsonPromise]).finally(() => {
        isUpdatingDirectory = false;
    });
}

// The 500 ms tick's chart half. Same fallback split as the log poll: with the
// stream up, rows arrive as rows and the chart is redrawn because a measurement
// landed, not because this timer fired. The fallback test runs on every tick,
// not only when currentFile changed — a stream that closes mid-run has already
// marked the file drawn, and the chart froze at the last pushed row
// (Rule.md §2.31).
function chartFallbackTick() {
    if (!AppState.currentFile) return;
    if (AppState.scriptRunning && !liveStreamCarrying()) {
        // Nullify previous file so that graphics can be redrawn
        AppState.prevFile = null;
        drawMeasurementChart();
    } else if (AppState.currentFile !== AppState.prevFile) {
        AppState.prevFile = AppState.currentFile;
    }
}

function drawMeasurementChart() {
    fetchData(AppState.currentFile, AppState.currentJSONcontent);
    document.getElementById("cal-time-unit").textContent = getTimeUnitValue().slice(0, -1);
}

// Rebuild the per-source export checkbox group (#exp-source-checkboxes) from the
// current AppState.numSources. Users tick exactly the sources they want exported;
// the "All" master checkbox ticks/unticks every source at once. All sources are
// selected by default (mirrors the old "ALL" dropdown default).
function updateMultiSourceExportOptions() {
    const container = document.getElementById('exp-source-checkboxes');
    if (!container) return;
    container.innerHTML = '';

    // "All" master toggle
    const allLabel = document.createElement('label');
    allLabel.className = 'exp-source-option';
    const allCb = document.createElement('input');
    allCb.type = 'checkbox';
    allCb.id = 'exp-source-all';
    allCb.checked = true;
    allCb.addEventListener('change', onExpSourceAllToggle);
    allLabel.appendChild(allCb);
    allLabel.appendChild(document.createTextNode(' All'));
    container.appendChild(allLabel);

    // One checkbox per source
    for (let i = 1; i <= AppState.numSources; i++) {
        const label = document.createElement('label');
        label.className = 'exp-source-option';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'exp-source-cb';
        cb.value = String(i);
        cb.checked = true;
        cb.addEventListener('change', onExpSourceItemToggle);
        label.appendChild(cb);
        label.appendChild(document.createTextNode(' ' + i));
        container.appendChild(label);
    }
    updateExpSourceSummary();
}

// Refresh the dropdown trigger's summary text from the current selection.
function updateExpSourceSummary() {
    const summary = document.getElementById('exp-source-summary');
    if (!summary) return;
    const total = document.querySelectorAll('#exp-source-checkboxes .exp-source-cb').length;
    const selected = getSelectedExportSources();
    let text;
    if (total === 0) text = 'No sources';
    else if (selected.length === 0) text = 'None selected';
    else if (selected.length === total) text = total === 1 ? 'Source 1' : 'All sources';
    else if (selected.length <= 3) text = 'Source ' + selected.join(', ');
    else text = selected.length + ' sources';
    summary.textContent = text;
}

// Open/close the export-source dropdown panel.
function toggleExpSourceDropdown(e) {
    if (e) e.stopPropagation();
    const dd = document.getElementById('exp-source-dropdown');
    const panel = document.getElementById('exp-source-checkboxes');
    const toggle = document.getElementById('exp-source-toggle');
    if (!dd || !panel) return;
    const willOpen = panel.hidden;
    panel.hidden = !willOpen;
    dd.classList.toggle('open', willOpen);
    if (toggle) toggle.setAttribute('aria-expanded', String(willOpen));
}

function closeExpSourceDropdown() {
    const dd = document.getElementById('exp-source-dropdown');
    const panel = document.getElementById('exp-source-checkboxes');
    const toggle = document.getElementById('exp-source-toggle');
    if (panel) panel.hidden = true;
    if (dd) dd.classList.remove('open');
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
}

// Close the export-source dropdown when clicking anywhere outside it.
document.addEventListener('click', function (e) {
    const dd = document.getElementById('exp-source-dropdown');
    if (dd && !dd.contains(e.target)) closeExpSourceDropdown();
});

// Return the selected source indices (1-based), in display order.
function getSelectedExportSources() {
    const selected = [];
    document.querySelectorAll('#exp-source-checkboxes .exp-source-cb').forEach(cb => {
        if (cb.checked) selected.push(parseInt(cb.value, 10));
    });
    return selected;
}

// "All" toggled -> apply its state to every source checkbox, then re-estimate.
function onExpSourceAllToggle() {
    const all = document.getElementById('exp-source-all');
    const checked = !!(all && all.checked);
    document.querySelectorAll('#exp-source-checkboxes .exp-source-cb')
        .forEach(cb => { cb.checked = checked; });
    updateExpSourceSummary();
    if (typeof updatePointEstimate === 'function') updatePointEstimate();
}

// A single source toggled -> keep "All" in sync (ticked only when every source
// is ticked), then re-estimate.
function onExpSourceItemToggle() {
    syncExpSourceAllCheckbox();
    updateExpSourceSummary();
    if (typeof updatePointEstimate === 'function') updatePointEstimate();
}

function syncExpSourceAllCheckbox() {
    const all = document.getElementById('exp-source-all');
    if (!all) return;
    const cbs = Array.from(document.querySelectorAll('#exp-source-checkboxes .exp-source-cb'));
    all.checked = cbs.length > 0 && cbs.every(cb => cb.checked);
}

function switchingModes(mode, opts) {
    // opts.silent: skip the analytics event (used for the initial load-time call,
    // which realizes the default mode's layout rather than reflecting a user switch).
    if (!(opts && opts.silent)) logEvent('mode', 'switch', { mode });
    const currentDir = AppState.currentDirectory;
    const prevMode = AppState.currentMeasurementMode;
    AppState.currentMeasurementMode = mode;
    if (mode !== 'report' && currentDir) {
        const targetDir = prevMode === 'report' ? DATA_ROOT : currentDir;
        updateDirectory(targetDir, true);
    }
    AppState.currentJSON = null;
    AppState.currentJSONcontent = null;
    AppState.currentFile = null;
    document.getElementById("json-display").textContent = "";
    $hidden(["right-deselect-btn"]);

    const mergeBtn = document.getElementById('merge-file-btn');
    if (mergeBtn) mergeBtn.textContent = mode === 'report' ? 'Merge Subjects' : 'Merge Files';

    if (mode !== 'report') {
        if (typeof clearReportSubject === 'function') clearReportSubject();
    }

    if (mode === "kinetics") {
        kineticsModeBehaviour();
    } else if (mode === "point") {
        pointModeBehaviour();
    } else if (mode === "report") {
        reportModeBehaviour();
        updateDirectory(AppState.report_root_path, true);
    } else {
        calModeBehaviour();
    }

    if (AppState.currentMeasurementMode !== "calibrate") {
        updateMultiSourceExportOptions();
    }
};

function switchingCalModes(mode) {
    if (mode === "point") {
        calPointBehaviour();
    } else {
        calKineticsBehaviour();
    }
    deselectFile();
}