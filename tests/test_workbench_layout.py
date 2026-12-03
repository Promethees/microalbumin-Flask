"""Guards for the optional Workbench layout (`ui_layout`, Rule.md §2.41).

The layout is a CSS-first switch: two `display: contents` wrappers inside
`#main-content`, a body class stamped server-side, and one style block that
only applies on a wide, tall window. These tests pin the pieces that would let
the default (stacked) layout drift, or let the workbench block break the
design-system rules (tokens only, never inside the generated classic layer).
"""
import json
import os
import re
from html.parser import HTMLParser
from pathlib import Path

import pytest

import user_settings

REPO = Path(__file__).resolve().parents[1]
CSS = (REPO / 'static' / 'style.css').read_text(encoding='utf-8')
JS = REPO / 'static' / 'script'
LANGS = ('en', 'vi', 'zh', 'fr', 'ja', 'ru', 'ko')

WB_KEYS = (
    'settings.ui_layout', 'settings.ui_layout.help', 'settings.ui_layout.stacked',
    'settings.ui_layout.workbench', 'settings.ui_layout.narrow_note',
    'wb.jump.aria', 'wb.jump.folder', 'wb.jump.reading', 'wb.jump.controller',
    'wb.jump.calibration', 'wb.jump.files',
    # Round 2: resizable / collapsible panes.
    'wb.splitter.rail', 'wb.splitter.controls', 'wb.splitter.hint',
    'wb.toggle.rail.collapse', 'wb.toggle.rail.expand',
    'wb.toggle.controls.collapse', 'wb.toggle.controls.expand',
    'settings.wb_reset_panes', 'settings.wb_reset_panes.help',
    'settings.wb_reset_panes.button', 'settings.wb_reset_panes.done',
)

# Sections that belong to each pane, in DOM order.
CONTROL_PANE = ('main-directory-section', 'log-cdc-data', 'device-control-section',
                'measure-point-fab', 'reading-control-fab',
                'cal-json-sel-section', 'file-selection')
STAGE = ('report-console-section', 'data-display-section')


class _Ancestry(HTMLParser):
    """Record, for every element with an id, the ids of its open ancestors."""

    VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link',
            'meta', 'source', 'track', 'wbr'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []          # [(tag, id)]
        self.parents = {}        # id -> [ancestor ids]
        self.body_class = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'body':
            self.body_class = a.get('class', '')
        if a.get('id'):
            self.parents[a['id']] = [i for _, i in self.stack if i]
        if tag not in self.VOID:
            self.stack.append((tag, a.get('id')))

    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                del self.stack[i:]
                break


def _render(client, monkeypatch, **overrides):
    real_load = user_settings.load

    def fake_load():
        s = real_load()
        s.update(overrides)
        return s

    monkeypatch.setattr(user_settings, 'load', fake_load)
    rv = client.get('/')
    assert rv.status_code == 200
    p = _Ancestry()
    p.feed(rv.get_data(as_text=True))
    return p, rv.get_data(as_text=True)


# ── Template ──────────────────────────────────────────────────────────────────

def test_stacked_default_has_no_workbench_class(client, monkeypatch):
    p, _ = _render(client, monkeypatch, ui_layout='stacked', ui_style='instrument')
    assert 'layout-workbench' not in p.body_class.split()


def test_workbench_setting_stamps_the_body_class(client, monkeypatch):
    p, _ = _render(client, monkeypatch, ui_layout='workbench', ui_style='instrument')
    assert 'layout-workbench' in p.body_class.split()
    assert 'ui-classic' not in p.body_class.split()


def test_layout_and_style_are_orthogonal(client, monkeypatch):
    p, _ = _render(client, monkeypatch, ui_layout='workbench', ui_style='classic')
    assert set(p.body_class.split()) >= {'ui-classic', 'layout-workbench'}


def test_unknown_stored_layout_renders_stacked(client, monkeypatch):
    # Only the exact value reaches the class attribute (fail-open to stacked).
    p, _ = _render(client, monkeypatch, ui_layout='"><script>')
    assert 'layout-workbench' not in p.body_class
    assert '<script>' not in p.body_class


def test_wrappers_hold_the_right_sections(client, monkeypatch):
    p, _ = _render(client, monkeypatch)
    for sid in CONTROL_PANE:
        assert 'wb-controls' in p.parents[sid], sid
        assert 'main-content' in p.parents[sid], sid
    for sid in STAGE:
        assert 'wb-stage' in p.parents[sid], sid
        assert 'wb-controls' not in p.parents[sid], sid
    # The footer spans both panes and sits outside either wrapper.
    assert p.parents['footer'][-1] == 'main-content'
    assert p.parents['wb-controls'][-1] == 'main-content'
    assert p.parents['wb-stage'][-1] == 'main-content'
    assert 'wb-controls' in p.parents['wb-jumpbar']


def test_wrappers_keep_dom_order(client, monkeypatch):
    _, html = _render(client, monkeypatch)
    order = ['wb-controls', 'wb-jumpbar', *CONTROL_PANE, 'wb-stage', *STAGE, 'footer']
    pos = [html.index(f'id="{i}"') for i in order]
    assert pos == sorted(pos)


def test_jumpbar_targets_exist_and_are_translated(client, monkeypatch):
    _, html = _render(client, monkeypatch)
    bar = html[html.index('<nav id="wb-jumpbar"'):]
    bar = bar[:bar.index('</nav>')]
    assert 'data-i18n-aria="wb.jump.aria"' in bar
    targets = re.findall(r'data-wb-target="([^"]+)"', bar)
    assert targets == ['main-directory-section', 'log-cdc-data',
                       'device-control-section', 'cal-json-sel-section',
                       'file-selection']
    for t in targets:
        assert f'id="{t}"' in html
    # Static markup + data-i18n, never a role on the wrappers.
    assert len(re.findall(r'data-i18n="wb\.jump\.', bar)) == 5
    assert not re.search(r'id="wb-(controls|stage)"[^>]*role=', html)


def test_controls_width_variable_is_applied_on_load():
    tpl = (REPO / 'templates' / 'index.html').read_text(encoding='utf-8')
    assert ("setProperty('--wb-controls-w', (USER_SETTINGS.workbench_controls_width || 420) + 'px')"
            in tpl)


# ── CSS ───────────────────────────────────────────────────────────────────────

def _wb_block():
    start = CSS.index('WORKBENCH LAYOUT (ui_layout)')
    end = CSS.index('END WORKBENCH LAYOUT')
    return CSS[start:end]


def test_stacked_wrappers_are_display_contents():
    block = _wb_block()
    head = block[:block.index('@media')]
    assert re.search(r'#wb-controls,\s*#wb-stage\s*\{\s*display:\s*contents;', head)
    assert re.search(r'#wb-jumpbar,?[^{]*\{\s*display:\s*none;', head)


def test_workbench_rules_are_behind_the_breakpoint_and_body_class():
    block = _wb_block()
    media = block[block.index('@media (min-width: 1200px) and (min-height: 680px)'):]
    # Every selector inside the media block is scoped to the body class.
    rules = re.sub(r'/\*.*?\*/', '', media, flags=re.S)
    selectors = [x for x in re.findall(r'([^{};]+)\{', rules)
                 if not x.strip().startswith('@')]       # skip the @media rules
    for sel in selectors:
        for part in sel.split(','):
            assert part.strip().startswith('body.layout-workbench'), part


def test_workbench_block_uses_tokens_only():
    code = re.sub(r'/\*.*?\*/', '', _wb_block(), flags=re.S)
    assert not re.search(r'#[0-9a-fA-F]{3,8}\b', code)
    assert 'rgb(' not in code and 'rgba(' not in code
    assert 'hsl(' not in code and 'gradient' not in code


def test_workbench_is_outside_the_generated_classic_layer():
    begin = CSS.index('BEGIN GENERATED CLASSIC LAYER')
    end = CSS.index('END GENERATED CLASSIC LAYER')
    assert 'layout-workbench' not in CSS[begin:end]
    assert 'wb-' not in CSS[begin:end]
    wb = CSS.index('WORKBENCH LAYOUT (ui_layout)')
    assert not (begin < wb < end)


def test_wrappers_never_create_a_containing_block():
    # A transform/filter/contain on a wrapper would re-anchor the fixed FABs.
    code = re.sub(r'/\*.*?\*/', '', _wb_block(), flags=re.S)
    for m in re.finditer(r'([^{}]*#wb-(?:controls|stage)[^{}]*)\{([^}]*)\}', code):
        sel, body = m.groups()
        if '>' in sel or ' .' in sel.split('#wb-')[-1]:
            continue    # a rule on a descendant, not the wrapper itself
        for prop in ('transform', 'filter', 'backdrop-filter', 'contain', 'will-change'):
            assert not re.search(rf'(^|[;\s]){prop}\s*:', body), (sel, prop)


# ── JS ────────────────────────────────────────────────────────────────────────

def test_js_reads_the_class_not_the_setting():
    src = (JS / 'index.js').read_text(encoding='utf-8')
    fn = src[src.index('function isWorkbenchLayout()'):]
    fn = fn[:fn.index('\n}\n')]
    assert "classList.contains('layout-workbench')" in fn
    assert 'USER_SETTINGS' not in fn
    # Same media query as the stylesheet.
    assert "const WB_MQ = '(min-width: 1200px) and (min-height: 680px)';" in src
    assert '@media (min-width: 1200px) and (min-height: 680px)' in CSS


def test_jumpbar_follows_mode_visibility():
    src = (JS / 'index.js').read_text(encoding='utf-8')
    fn = src[src.index('function applyModeVisibility('):]
    fn = fn[:fn.index('\n}\n')]
    assert 'syncWorkbenchJumpbar()' in fn


def test_scroll_when_visible_has_a_workbench_branch():
    src = (JS / 'navigation.js').read_text(encoding='utf-8')
    fn = src[src.index('function scrollWhenVisible('):]
    head = fn[:fn.index('const isVisible')]
    assert 'isWorkbenchLayout()' in head and 'revealInPane(' in head


def test_update_plot_preserves_the_stage_scroll():
    src = (JS / 'data-display.js').read_text(encoding='utf-8')
    fn = src[src.index('function updatePlot('):]
    fn = fn[:fn.index('calibrateRoutine')]
    assert "getElementById('wb-stage')" in fn
    assert fn.count('wbStage.scrollTop = stageScrollPosition') == 2


def test_settings_modal_reloads_on_layout_change():
    src = (JS / 'init.js').read_text(encoding='utf-8')
    assert "ui_layout: 'stacked'," in src
    assert 'workbench_controls_width: 420,' in src
    assert "getElementById('swal-ui-layout')" in src
    assert "(formValues.ui_layout || 'stacked') !== prevUiLayout" in src
    # Round 2: the px field is gone, replaced by a reset button.
    assert 'swal-wb-controls-width' not in src
    assert 'id="swal-wb-reset-panes"' in src


def test_settings_defaults_match_backend():
    src = (JS / 'init.js').read_text(encoding='utf-8')
    assert user_settings.DEFAULTS['ui_layout'] == 'stacked'
    assert user_settings.DEFAULTS['workbench_controls_width'] == 420
    assert f"workbench_controls_width: {user_settings.DEFAULTS['workbench_controls_width']}," in src


def test_shortcuts_js_does_not_mention_the_layout():
    # shortcuts.js is shared verbatim with `online` (Rule.md §2.40); the
    # workbench keeps every control laid out precisely so it needs no change.
    src = (JS / 'shortcuts.js').read_text(encoding='utf-8')
    assert 'workbench' not in src.lower() and 'wb-' not in src


# ── i18n ──────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize('lang', LANGS)
def test_every_catalog_has_the_workbench_keys(lang):
    cat = json.loads((REPO / 'ui_translations' / f'{lang}.json').read_text(encoding='utf-8'))
    for k in WB_KEYS:
        assert isinstance(cat.get(k), str) and cat[k].strip(), (lang, k)
    # Technical units stay in English.
    assert '1200 px' in cat['settings.ui_layout.narrow_note']
    assert 'settings.workbench_controls_width' not in cat   # retired with the px field


# ── Fix round 1 (QA report B1–B10) ────────────────────────────────────────────

def _media_rule(selector_fragment):
    block = _wb_block()
    i = block.index(selector_fragment)
    return block[i:block.index('}', i)]


def test_pinned_chart_is_opaque_in_every_style():
    # B2: classic's --panel is 80 % alpha; content scrolls under the chart.
    rule = _media_rule('body.layout-workbench #chart-container {')
    assert 'background: var(--panel-solid);' in rule
    for block in (':root {', 'body.dark {', 'body.ui-classic {', 'body.ui-classic.dark {'):
        body = CSS[CSS.index(block):]
        body = body[:body.index('}')]
        m = re.search(r'--panel-solid:\s*(#[0-9a-fA-F]{6})\s*;', body)
        assert m, f'{block} must define an opaque --panel-solid'


def test_stage_scroll_padding_clears_the_pinned_chart():
    # B1 / B4: focus and scrollIntoView must land below the pinned chart.
    rule = _media_rule('#wb-stage:has(> #data-display-section:not(.hidden))')
    assert 'scroll-padding-top: calc(var(--wb-chart-h) + 8px);' in rule
    chart = _media_rule('body.layout-workbench #chart-container {')
    assert 'height: var(--wb-chart-h);' in chart
    assert '--wb-chart-h: min(62vh, var(--wb-chart-max, 600px));' in _wb_block()
    init = (JS / 'init.js').read_text(encoding='utf-8')
    assert init.count("setProperty('--wb-chart-max'") == 2   # load + live save


def test_stage_clearance_fallback_covers_the_button_cluster():
    # B3: User Guide over Shutdown is ~88px; the no-JS fallback must clear it,
    # and index.js measures the cluster for the real value.
    m = re.search(r'--wb-stage-clear:\s*(\d+)px;', _wb_block())
    assert m and int(m.group(1)) >= 92
    src = (JS / 'index.js').read_text(encoding='utf-8')
    fn = src[src.index('function sizeWorkbenchStageClearance()'):]
    fn = fn[:fn.index('\n}\n')]
    assert "getElementById('top-right-controls')" in fn
    assert "setProperty('--wb-stage-clear'" in fn


def test_forced_colors_marks_the_current_jump_item():
    # B7: colour alone is replaced in forced-colors; a shape must change.
    block = _wb_block()
    i = block.index('@media (forced-colors: active)', block.index('#wb-jumpbar button[aria-current="true"]'))
    rule = block[i:block.index('}', i)]
    assert '#wb-jumpbar button[aria-current="true"]' in rule
    assert 'text-decoration: underline' in rule
    assert 'border-width' in rule


def test_jump_targets_can_reach_the_bar():
    # B5: a sized trailing spacer, recomputed with the layout.
    assert re.search(r'#wb-controls::after\s*\{[^}]*height:\s*var\(--wb-controls-tail, 0px\)',
                     _wb_block())
    src = (JS / 'index.js').read_text(encoding='utf-8')
    assert "setProperty('--wb-controls-tail'" in src


def test_mode_change_recomputes_aria_current():
    # B6: syncWorkbenchJumpbar (run on every mode change) re-marks.
    src = (JS / 'index.js').read_text(encoding='utf-8')
    fn = src[src.index('function syncWorkbenchJumpbar()'):]
    fn = fn[:fn.index('\n}\n')]
    assert 'markWorkbenchCurrent()' in fn and 'sizeWorkbenchTail()' in fn


def test_docked_transport_fits_the_pane():
    # B9: content-box max-width let the padded bar overhang by 28px.
    rule = _media_rule('body.layout-workbench #reading-control-fab.reading-fab,')
    assert 'box-sizing: border-box;' in rule
    assert 'max-width: calc(var(--wb-controls-col) - 16px);' in rule


def test_guide_reveals_every_step_in_workbench():
    src = (JS / 'user-guide.js').read_text(encoding='utf-8')
    assert src.count('this._revealStepTarget(') == 2
    fn = src[src.index('    _revealStepTarget(el, step) {'):]
    fn = fn[:fn.index('\n    }\n')]
    assert 'isWorkbenchLayout()' in fn


def test_settings_reset_button_restores_every_pane_key():
    # B8 is moot now: the px field is replaced by "Reset pane sizes".
    src = (JS / 'init.js').read_text(encoding='utf-8')
    fn = src[src.index('function _wbResetPanesFromSettings('):]
    fn = fn[:fn.index('\n}\n')]
    for k in ('workbench_controls_width', 'workbench_rail_width',
              'workbench_rail_collapsed', 'workbench_controls_collapsed'):
        assert k in fn
    assert 'resetWorkbenchPanes()' in fn
    for k in ('workbench_rail_width: null', 'workbench_rail_collapsed: false',
              'workbench_controls_collapsed: false'):
        assert k + ',' in src


# ── Round 2: resizable / collapsible panes ────────────────────────────────────

class _Tags(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.by_id = {}

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get('id'):
            self.by_id[a['id']] = (tag, a)


@pytest.mark.parametrize('pane,controls', [('rail', 'top-left-scrollable'),
                                           ('controls', 'wb-controls')])
def test_splitters_are_accessible_separators(client, monkeypatch, pane, controls):
    _, html = _render(client, monkeypatch, ui_layout='workbench')
    t = _Tags()
    t.feed(html)
    tag, a = t.by_id[f'wb-splitter-{pane}']
    assert a['role'] == 'separator' and a['tabindex'] == '0'
    assert a['aria-orientation'] == 'vertical'
    assert a['aria-controls'] == controls and controls in t.by_id
    for k in ('aria-valuemin', 'aria-valuemax', 'aria-valuenow'):
        assert a[k].isdigit()
    assert a['data-i18n-aria'] == f'wb.splitter.{pane}' and a['aria-label']
    tag, b = t.by_id[f'wb-{pane}-toggle']
    assert tag == 'button' and b['type'] == 'button'
    assert b['aria-expanded'] == 'true' and b['aria-controls'] == controls
    assert b['data-i18n-aria'] == f'wb.toggle.{pane}.collapse' and b['data-hint']


def test_gutters_sit_between_the_panes(client, monkeypatch):
    _, html = _render(client, monkeypatch)
    order = ['wb-gutter-rail', 'wb-controls', 'wb-gutter-controls', 'wb-stage', 'footer']
    pos = [html.index(f'id="{i}"') for i in order]
    assert pos == sorted(pos)
    p = _Ancestry()
    p.feed(html)
    for g in ('wb-gutter-rail', 'wb-gutter-controls'):
        assert p.parents[g][-1] == 'main-content'


@pytest.mark.parametrize('rail,controls', [(True, False), (False, True), (True, True)])
def test_collapsed_state_is_stamped_server_side(client, monkeypatch, rail, controls):
    p, _ = _render(client, monkeypatch, ui_layout='workbench',
                   workbench_rail_collapsed=rail, workbench_controls_collapsed=controls)
    cls = p.body_class.split()
    assert ('wb-rail-collapsed' in cls) == rail
    assert ('wb-controls-collapsed' in cls) == controls


def test_collapsed_classes_never_reach_stacked(client, monkeypatch):
    p, _ = _render(client, monkeypatch, ui_layout='stacked',
                   workbench_rail_collapsed=True, workbench_controls_collapsed=True)
    assert 'wb-' not in p.body_class


def test_panes_script_is_loaded_after_index_js():
    tpl = (REPO / 'templates' / 'index.html').read_text(encoding='utf-8')
    assert tpl.index("script/index.js") < tpl.index("script/workbench-panes.js")


def test_gutters_hidden_outside_workbench():
    block = _wb_block()
    head = block[:block.index('@media')]
    assert re.search(r'\.wb-gutter\s*\{\s*display:\s*none;', head)


def test_splitter_css_has_grip_focus_and_forced_colors():
    block = _wb_block()
    assert re.search(r'\.wb-splitter\s*\{[^}]*cursor:\s*col-resize', block)
    assert re.search(r'\.wb-splitter\s*\{[^}]*touch-action:\s*none', block)
    assert '.wb-splitter:focus-visible {' in block
    fc = block[block.index('@media (forced-colors: active)', block.index('.wb-splitter')):]
    fc = fc[:fc.index('\n    }\n')]
    assert '.wb-splitter' in fc and 'Highlight' in fc


def test_collapsed_panes_keep_content_laid_out_and_fabs_free():
    block = _wb_block()
    rule = block[block.index('body.layout-workbench.wb-controls-collapsed #wb-controls > :not(.reading-fab) {'):]
    rule = rule[:rule.index('}')]
    assert 'visibility: hidden;' in rule and 'display: none' not in rule
    # The transport re-docks over the stage when the control pane is a strip.
    assert 'body.layout-workbench.wb-controls-collapsed #reading-control-fab.reading-fab' in block


PANES_JS = (JS / 'workbench-panes.js')


def test_panes_js_contract():
    src = PANES_JS.read_text(encoding='utf-8')
    # Pointer capture, so touch and pen drag too.
    assert 'setPointerCapture' in src and "'pointerdown'" in src
    # Keyboard model.
    for key in ("'ArrowLeft'", "'ArrowRight'", "'Home'", "'End'", "'Enter'"):
        assert key in src
    assert '(e.shiftKey ? 64 : 16)' in src
    assert "'dblclick'" in src
    # Inert, never on the FABs; and only while workbench is on.
    assert "setAttribute('inert'" in src
    assert "!c.classList.contains('reading-fab')" in src
    assert 'on && pref.controlsCollapsed' in src and 'on && pref.railCollapsed' in src
    # The stage keeps its minimum; limits match the server.
    assert 'const WB_STAGE_MIN = 480;' in src
    assert f"min: {user_settings.WB_RAIL_MIN}, max: {user_settings.WB_RAIL_MAX}" in src
    assert f"min: {user_settings.WB_CONTROLS_MIN}, max: {user_settings.WB_CONTROLS_MAX}" in src
    # Public hooks used by index.js / user-guide.js / init.js.
    for name in ('ensureWorkbenchPaneOpen', 'setWorkbenchPaneCollapsed',
                 'resetWorkbenchPanes', 'applyWorkbenchPanes'):
        assert f'window.{name} =' in src


def test_reveal_paths_expand_a_collapsed_pane():
    idx = (JS / 'index.js').read_text(encoding='utf-8')
    fn = idx[idx.index('function revealInPane('):]
    fn = fn[:fn.index('\n}\n')]
    assert 'ensureWorkbenchPaneOpen(el)' in fn
    guide = (JS / 'user-guide.js').read_text(encoding='utf-8')
    fn = guide[guide.index('    _revealStepTarget(el, step) {'):]
    fn = fn[:fn.index('\n    }\n')]
    assert 'ensureWorkbenchPaneOpen(el)' in fn
