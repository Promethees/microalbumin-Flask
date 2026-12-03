"""Long file names in the file / calibration-JSON / report tables (Rule.md §2.41)
and the row wiring that replaced the inline handlers (Rule.md §2.39).

A row used to call `onclick="selectFile('{{ file }}', this)"`: Jinja escapes a
quote to `&#39;`, which the HTML parser decodes back *before* the JS runs, so a
file named `x');alert(1)//.csv` was script. Rows now carry the name in
`data-file` and one delegated listener dispatches `data-row-action` buttons.
"""
import json
import os
import re
import shutil
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from unittest.mock import patch

import pytest

REPO = Path(__file__).resolve().parents[1]
JS = REPO / 'static' / 'script'
CSS = (REPO / 'static' / 'style.css').read_text(encoding='utf-8')
TEMPLATE = (REPO / 'templates' / 'index.html').read_text(encoding='utf-8')

HOSTILE = [
    "Lan's samples.csv",
    "x');alert(1)//.csv",
    'quote"name<b>bold</b>.csv',
    'a&amp;b <script>alert(1)</script>.csv',
    'Mẫu_nước_tiểu_Thông_lần_2.csv',
    'Thông_NFD_name.csv',
    '尿微量白蛋白_样品_第三次测定.csv',
    'back\\slash.csv',
]


def _src(name):
    return (JS / name).read_text(encoding='utf-8')


def _node(harness, **env):
    node = shutil.which('node')
    if node is None:
        pytest.skip('node is not installed')
    out = subprocess.run(
        [node, '-e', harness],
        env={**os.environ, 'EOK_JS': str(JS), **{k: json.dumps(v) for k, v in env.items()}},
        capture_output=True, text=True, timeout=60, check=True)
    return json.loads(out.stdout)


class _Rows(HTMLParser):
    """Collect data-file rows, their action buttons and every on* attribute."""

    def __init__(self, table_id):
        super().__init__(convert_charrefs=True)
        self.table_id, self.inside, self.rows, self.handlers, self.tags = table_id, False, [], [], []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'table':
            self.inside = a.get('id') == self.table_id
        if not self.inside:
            return
        self.tags.append(tag)
        for k, v in attrs:
            if k.startswith('on'):
                self.handlers.append(v)
        if tag == 'tr' and 'data-file' in a:
            self.rows.append({'file': a['data-file'], 'actions': []})
        if tag == 'button' and 'data-row-action' in a and self.rows:
            self.rows[-1]['actions'].append(a['data-row-action'])

    def handle_endtag(self, tag):
        if tag == 'table':
            self.inside = False


# ── Server-rendered rows ─────────────────────────────────────────────────────

def test_template_rows_have_no_inline_file_handlers():
    for fn in ('selectFile', 'deleteFile', 'editFile'):
        assert f'onclick="{fn}(' not in TEMPLATE
    assert TEMPLATE.count('<tr data-file="{{ file }}">') == 2


def test_hostile_names_render_as_data_never_as_markup(client):
    with patch('routes.core_routes.get_file_list', return_value=list(HOSTILE)), \
         patch('routes.core_routes.build_csv_identity', return_value={}), \
         patch('routes.core_routes.build_json_identity', return_value={}):
        html = client.get('/').get_data(as_text=True)
    for table in ('file-table', 'json-table'):
        p = _Rows(table)
        p.feed(html)
        # Every name comes back byte-for-byte from the attribute...
        assert sorted(r['file'] for r in p.rows) == sorted(HOSTILE), table
        # ...each row has its three actions...
        assert all(r['actions'] == ['select', 'delete', 'edit'] for r in p.rows)
        # ...no handler mentions a name, and no name became a tag.
        assert not any(n in h for h in p.handlers for n in HOSTILE)
        assert 'script' not in p.tags and 'b' not in p.tags


# ── JS-rendered rows ─────────────────────────────────────────────────────────

RENDER = r"""
const fs = require('fs'), vm = require('vm'), path = require('path');
const tables = {};
const el = id => (tables[id] = tables[id] || { id, innerHTML: '' });
const ctx = {
    console, document: { getElementById: el },
    USER_SETTINGS: {}, t: (k, fallback) => fallback,
    identityMatch: () => ({ ok: true }), identityMismatchLabel: () => '',
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(process.env.EOK_JS, 'navigation.js'), 'utf8'), ctx);
vm.runInContext('AppState = { fileMeta: {}, jsonMeta: {}, reportMeta: {}, fileIdentity: {}, jsonIdentity: {}, fileSortOrder: "name_asc", currentMeasurementMode: "kinetics" }', ctx);
const names = JSON.parse(process.env.EOK_NAMES);
ctx.renderFileRows(names, true);
const file = tables['file-table'].innerHTML;
ctx.renderJsonRows(names, true);
const json = tables['json-table'].innerHTML;
ctx.renderReportRows(names, true);
const report = tables['file-table'].innerHTML;
process.stdout.write(JSON.stringify({ file, json, report }));
"""


@pytest.fixture(scope='module')
def rendered():
    return _node(RENDER, EOK_NAMES=HOSTILE)


@pytest.mark.parametrize('which,table,actions', [
    ('file', 'file-table', ['select', 'delete', 'edit']),
    ('json', 'json-table', ['select', 'delete', 'edit']),
    ('report', 'file-table', ['select', 'delete-subject', 'edit-subject']),
])
def test_js_rows_carry_the_real_name_in_data_file(rendered, which, table, actions):
    p = _Rows(table)
    p.feed(f'<table id="{table}">{rendered[which]}</table>')
    assert [r['file'] for r in p.rows] == sorted(HOSTILE, key=str.lower) or \
        sorted(r['file'] for r in p.rows) == sorted(HOSTILE)
    assert all(r['actions'] == actions for r in p.rows)
    assert p.handlers == [] or not any(n in h for h in p.handlers for n in HOSTILE)
    assert 'script' not in p.tags and 'b' not in p.tags


def test_row_builders_no_longer_interpolate_names_into_onclick():
    src = _src('navigation.js')
    for fn in ('selectFile', 'deleteFile', 'editFile', 'deleteReportSubject', 'editReportSubject'):
        assert f'onclick="{fn}(' not in src, fn
    assert 'data-file="${_attr(name)}"' in src


def test_one_delegated_listener_keeps_the_handler_names_and_signatures():
    src = _src('navigation.js')
    click = src[src.index('function _fileRowClick'):src.index('let _fileTableObserver')]
    assert "selectFile(name, btn, sel) : selectFile(name, btn)" in click
    assert "deleteFile(name, btn, sel) : deleteFile(name, btn)" in click
    assert "editFile(name, btn, sel) : editFile(name, btn)" in click
    assert 'deleteReportSubject(name, btn)' in click and 'editReportSubject(name, btn)' in click
    # A wide table ignores row clicks; a disabled Select is never forced.
    assert 'if (!_isNarrowFileTable(table)) return;' in click
    assert 'selBtn && !selBtn.disabled' in click
    assert "document.addEventListener('click', _fileRowClick)" in src
    # The signatures themselves are unchanged.
    assert 'async function selectFile(fileName, button, tableSelector = "#file-table")' in _src('data-handling.js')
    assert 'function deleteFile(fileName, button, tableSelector = "#file-table")' in _src('data-handling.js')
    assert 'function editFile(fileName, button, tableSelector = "#file-table")' in _src('edit-file.js')


def test_readers_use_data_file_not_the_name_cell_text():
    nav = _src('navigation.js')
    filt = nav[nav.index('function filterTable'):nav.index('function _rowFileName')]
    assert 'const name = _rowFileName(trs[i]);' in filt
    assert 'layoutFileTable(tableId, freeText);' in filt
    live = nav[nav.index('const rows = document.querySelectorAll("#file-table tr");'):][:300]
    assert '_rowFileName(r) === fileName' in live
    merge = _src('data-handling.js')
    merge = merge[merge.index('function showMergeSubjectsModal'):][:600]
    assert "row.getAttribute('data-file')" in merge


def test_rename_updates_data_file_instead_of_rewriting_handlers():
    src = _src('edit-file.js')
    assert "row.attr('data-file', newFileName);" in src
    assert ".attr('onclick'" not in src
    assert "button:contains(" not in src


# ── Middle ellipsis, highlight ───────────────────────────────────────────────

SPLIT = r"""
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { console, document: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(process.env.EOK_JS, 'navigation.js'), 'utf8'), ctx);
const names = JSON.parse(process.env.EOK_NAMES);
process.stdout.write(JSON.stringify({
    split: names.map(n => ctx._splitFileName(n)),
    ranges: [ctx._matchRanges('Sample_REP12_rep3.csv', 'rep'), ctx._matchRanges('abc', '')],
}));
"""


def test_split_keeps_the_tail_and_never_orphans_a_combining_mark():
    long = 'microalbumin_calibration_standard_series_A_rep12_final.csv'
    nfd = 'Thông_Thông_Thông_Thông.csv'
    r = _node(SPLIT, EOK_NAMES=[long, 'short.csv', nfd, '尿微量白蛋白_样品_第三次测定_最终结果.csv',
                                'name.with.a.very_long_extension_here'])
    (h, t), (h2, t2), (h3, t3), (h4, t4), (h5, t5) = r['split']
    assert h + t == long and t == 'rep12_final.csv'[-12:] and len(t) == 12
    assert (h2, t2) == ('', 'short.csv')
    assert h3 + t3 == nfd and not re.match(r'[̀-ͯ]', t3)
    assert h4 + t4 == '尿微量白蛋白_样品_第三次测定_最终结果.csv' and t4.endswith('.csv')
    # The whole extension stays in the tail even when longer than 12.
    assert t5 == '.very_long_extension_here'
    assert r['ranges'] == [[[7, 10], [13, 16]], []]


def test_highlight_is_built_from_dom_nodes_never_inner_html():
    src = _src('navigation.js')
    for fn in ('_appendMarked', '_fillFileName'):
        body = src[src.index(f'function {fn}'):]
        body = body[:body.index('\n}\n')]
        assert 'innerHTML' not in body, fn
        assert 'createTextNode' in body or 'createElement' in body
    assert "document.createElement('mark')" in src
    # Wide and not searching: one plain text node, the pre-change markup.
    fill = src[src.index('function _fillFileName'):]
    assert 'if (!split) {' in fill[:900]
    assert '_fillFileName(span, name, q, narrow);' in src


def test_hints_only_on_a_narrow_table():
    src = _src('navigation.js')
    lay = src[src.index('function layoutFileTable'):]
    lay = lay[:lay.index('\n}\n')]
    assert 'const clipped = narrow &&' in lay
    assert "if (narrow) { if (!b.hasAttribute('data-hint'))" in lay
    assert 'requestAnimationFrame' in src[src.index('function bindFileTableRows'):][:900]
    assert 'new ResizeObserver' in src


# ── CSS ──────────────────────────────────────────────────────────────────────

def _block():
    start = CSS.index('/* === FILE TABLES: LONG NAMES')
    return CSS[start:CSS.index('/* --- END FILE TABLES: LONG NAMES', start)]


def test_container_query_on_the_table_box():
    b = _block()
    assert re.search(r'\.file-table-container \{\s*container: filetable / inline-size;', b)
    assert '@container filetable (width < 520px)' in b
    # Wide defaults: the narrow-only pieces are off.
    assert re.search(r'\.file-mtime-inline,\s*\.table \.sort-date-narrow,\s*\.file-pair-warn \{\s*display: none;', b)


def test_long_name_block_uses_tokens_only_and_sits_outside_the_classic_layer():
    b = _block()
    rules = re.sub(r'/\*.*?\*/', '', b, flags=re.S)
    assert not re.search(r'#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|gradient\(', rules)
    begin = CSS.find('GENERATED')
    assert begin == -1 or CSS.index('/* === FILE TABLES: LONG NAMES') < begin


def test_narrow_rules_keep_select_accessible_and_text_as_the_name():
    b = _block()
    narrow = b[b.index('@container filetable'):]
    # Visually hidden, never display:none — it stays the keyboard control.
    assert '.table td.row-act-select > button,' in narrow
    assert 'clip-path: inset(50%);' in narrow
    assert 'display: none' not in narrow[narrow.index('.table td.row-act-select'):]
    assert ':focus-visible' in narrow
    assert 'text-overflow: ellipsis;' in narrow
    assert '.table thead th:nth-child(2),\n    .table td.file-mtime {\n        display: none;' in narrow


def test_forced_colors_for_the_highlight():
    b = _block()
    fc = b[b.index('@media (forced-colors: active)'):]
    assert 'background: Mark;' in fc and 'color: MarkText;' in fc


def test_shortcuts_js_untouched_by_the_table_work():
    assert 'data-row-action' not in _src('shortcuts.js')


# ── Round 4: no file-derived text in any inline handler ─────────────────────
# Every `${…}` inside an inline on*="…" handler, per file. Each one is an id,
# an index, a number or a fixed string — none comes from a file, a CSV header
# or a subject name. A new interpolation fails here until it is reviewed;
# file-derived values go in a data-* attribute + a delegated listener instead
# (Rule.md §2.39).
INLINE_HANDLER_ALLOWED = {
    'data-display.js': {'analysis.linearXMax', 'analysis.linearXMin', 'analysisId', 'canvasId',
                        'fullDisplayId', 'i', 'index', 'jsHideText', 'jsShowText', 'quantityId',
                        'rawA.linearXMax', 'rawA.linearXMin'},
    'data-handling.js': {'id'},
    'device-control.js': {'b.name'},
    'edit-file.js': {'UNIT_INPUT_AUTOSIZE'},
    'init.js': {'inputId'},
    'navigation.js': {'key', 'sortFn'},
    'report.js': {'itemID', 'm.id'},
}
_HANDLER = re.compile(r'\son[a-z]+=\\?"([^"]*)"')


def test_no_inline_handler_interpolates_file_derived_text():
    bad = []
    for f in sorted(JS.glob('*.js')):
        if f.name == 'shortcuts.js':
            continue
        allowed = INLINE_HANDLER_ALLOWED.get(f.name, set())
        for m in _HANDLER.finditer(f.read_text(encoding='utf-8')):
            for expr in re.findall(r'\$\{([^}]*)\}', m.group(1)):
                if expr.strip() not in allowed:
                    bad.append((f.name, expr.strip()))
    assert bad == [], bad


def test_no_template_inline_handler_interpolates_jinja():
    for f in sorted((REPO / 'templates').glob('*.html')):
        hits = re.findall(r'\son[a-z]+="[^"]*\{\{[^"]*"', f.read_text(encoding='utf-8'))
        assert hits == [], (f.name, hits)


TURN = r"""
const vm = require('vm');
const table = { innerHTML: '', addEventListener: (t, fn) => { table.listener = [t, fn]; } };
const store = {};
const ctx = {
    document: { getElementById: () => table },
    localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } },
    measNumber: v => (typeof v === 'number' ? v : null), t: (k, f) => f,
    _escHtml: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
};
ctx._attr = s => ctx._escHtml(s).replace(/"/g, '&quot;');
vm.createContext(ctx);
vm.runInContext(JSON.parse(process.env.EOK_FN), ctx);
const name = JSON.parse(process.env.EOK_NAME);
ctx.AppState = { currentFile: name, numSources: 1, metaData: {},
                 responseData: [{ Timestamp: 1, 'Value:1': 0.5 }, { Timestamp: 2, 'Value:1': 0.7 }] };
ctx.renderTurnCalTable();
const unhtml = s => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const keys = [...table.innerHTML.matchAll(/data-store-key="([^"]*)"/g)].map(m => unhtml(m[1]));
// Attribute values removed first: an escaped name may *contain* "onfocus=".
const bare = table.innerHTML.replace(/"[^"]*"/g, '""');
const handlers = [...bare.matchAll(/\son[a-z]+=/g)].length;
// The delegated listener stores the typed value under the real key.
const inp = { value: '12', getAttribute: () => keys[0] };
table.listener[1]({ target: { closest: () => inp } });
process.stdout.write(JSON.stringify({ keys, handlers, autofocus: /\sautofocus/.test(bare),
                                      stored: store[keys[0]], event: table.listener[0] }));
"""

TURN_HOSTILE = HOSTILE + ['x" autofocus onfocus="window.__xss=1" y_0.csv']


@pytest.mark.parametrize('name', TURN_HOSTILE)
def test_turn_cal_table_keeps_the_file_name_out_of_handlers(name):
    src = _src('data-handling.js')
    fn = src[src.index('function renderTurnCalTable'):]
    fn = fn[:fn.index('\n}\n') + 2]
    r = _node(TURN, EOK_FN=fn, EOK_NAME=name)
    assert r['handlers'] == 0 and r['autofocus'] is False
    assert r['keys'] == [f'turn-con-{name}-1', f'turn-con-{name}-2']
    assert r['event'] == 'change' and r['stored'] == '12'


# ── Round 4: why a Select is disabled, visible in the narrow table ──────────

def test_disabled_select_reason_is_a_visible_described_marker():
    src = _src('navigation.js')
    row = src[src.index('function _fileRowHtml'):]
    row = row[:row.index('\n}\n')]
    assert 'aria-describedby' in row and '_pairWarnHtml(warnId, o.disableReason)' in row
    warn = src[src.index('function _pairWarnHtml'):]
    warn = warn[:warn.index('\n}\n')]
    assert "t('files.cannot_pair', 'Cannot pair')" in warn
    assert 'role="img"' in warn and 'data-hint=' in warn and '_attr(reason)' in warn
    # Positional ids keep an unchanged listing byte-identical (_setTableHtml skip).
    assert src.count('warnId: `file-pairwarn-${rowIdx}`') == 1
    assert src.count('warnId: `json-pairwarn-${rowIdx}`') == 1
    b = _block()
    assert '.table .sort-date-narrow,\n.file-pair-warn {\n    display: none;' in b
    narrow = b[b.index('@container filetable'):]
    assert '.table .file-pair-warn {\n        display: inline-block;' in narrow


def test_cannot_pair_string_in_all_seven_catalogs():
    for lang in ('en', 'vi', 'zh', 'fr', 'ja', 'ru', 'ko'):
        cat = json.loads((REPO / 'ui_translations' / f'{lang}.json').read_text(encoding='utf-8'))
        assert cat.get('files.cannot_pair'), lang


# ── Round 4: shortcuts open a collapsed pane first ──────────────────────────

def test_workbench_panes_opens_the_pane_before_shortcuts_js_runs():
    src = _src('workbench-panes.js')
    assert "document.addEventListener('keydown', onShortcutKeydown, true);" in src
    fn = src[src.index('function onShortcutKeydown'):]
    fn = fn[:fn.index('\n    }\n')]
    for gate in ('e.repeat', 'e.isComposing', '!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey',
                 'shortcutsEnabled()', 'isTyping(e.target)', 'Swal.isVisible()', 'ensureOpen(el)'):
        assert gate in fn, gate
    targets = src[src.index('const SHORTCUT_TARGETS'):src.index('function isTyping')]
    assert sorted(re.findall(r'(Key\w|Digit\d):', targets)) == sorted(
        ['KeyR', 'KeyK', 'KeyL', 'Digit1', 'Digit2', 'Digit3', 'Digit4'])
    # The same controls shortcuts.js clicks.
    sc = _src('shortcuts.js')
    for ctl in ("'run-script-btn'", "'file-search'", "'toggleContainer'", '#measurement-mode button[data-mode="'):
        assert ctl in sc and ctl.strip("'") in targets


# ── Swal.fire positional form renders its 2nd argument as HTML ─────────────
# `Swal.fire(title, message, icon)` puts `message` through innerHTML, so a
# server message quoting a folder / file name (`Deleted "<img onerror=…>"`)
# was script. Any dynamic message must use the object form with `text:`.

_SWAL_LITERAL = re.compile(
    r"""^\s*('([^'\\]|\\.)*'|t\('[^']*',\s*'([^'\\]|\\.)*'\))\s*$""")


def _split_top_level_args(s):
    out, depth, cur, q, i = [], 0, '', None, 0
    while i < len(s):
        c = s[i]
        if q:
            cur += c
            if c == '\\' and i + 1 < len(s):
                cur += s[i + 1]
                i += 1
            elif c == q:
                q = None
        elif c in "'\"`":
            q = c
            cur += c
        elif c in '([{':
            depth += 1
            cur += c
        elif c in ')]}':
            depth -= 1
            cur += c
        elif c == ',' and depth == 0:
            out.append(cur)
            cur = ''
        else:
            cur += c
        i += 1
    out.append(cur)
    return out


def _positional_swal_calls(src):
    """Yield (line, args) for each Swal.fire(...) not in object form."""
    for m in re.finditer(r"Swal\.fire\(", src):
        start = m.end()
        if src[start:].lstrip().startswith('{'):
            continue
        depth, i, q = 1, start, None
        while depth and i < len(src) and i < start + 800:
            c = src[i]
            if q:
                if c == '\\':
                    i += 1
                elif c == q:
                    q = None
            elif c in "'\"`":
                q = c
            elif c == '(':
                depth += 1
            elif c == ')':
                depth -= 1
            i += 1
        assert depth == 0, f"unparsed Swal.fire at offset {start}"
        yield src.count('\n', 0, start) + 1, _split_top_level_args(src[start:i - 1])


def test_positional_swal_fire_message_is_a_literal():
    offenders = []
    for path in sorted(JS.glob('*.js')):
        src = path.read_text(encoding='utf-8')
        for line, args in _positional_swal_calls(src):
            if len(args) >= 2 and not _SWAL_LITERAL.match(args[1]):
                offenders.append(f"{path.name}:{line}: {args[1].strip()[:60]}")
    assert not offenders, (
        "Swal.fire(title, MESSAGE, icon) renders MESSAGE as HTML; use "
        "Swal.fire({ title, text: …, icon }) for dynamic text:\n" + "\n".join(offenders))


def test_swal_guard_catches_dynamic_message():
    src = "Swal.fire('Folder deleted', data.message, 'success');"
    (line, args), = list(_positional_swal_calls(src))
    assert not _SWAL_LITERAL.match(args[1])
    ok = "Swal.fire(t('a.b', 'Saved'), t('a.c', 'All good.'), 'success');"
    (line, args), = list(_positional_swal_calls(ok))
    assert _SWAL_LITERAL.match(args[1])


def test_folder_and_report_success_popups_use_text():
    nav = (JS / 'navigation.js').read_text(encoding='utf-8')
    rep = (JS / 'report.js').read_text(encoding='utf-8')
    for title in ("'Folder deleted'", "'Folder renamed'", "t('newfolder.created', 'Folder created')"):
        assert re.search(r"Swal\.fire\(\{ title: " + re.escape(title) + r", text: ", nav), title
    assert "Swal.fire({ title: 'Export Successful', text: result.message" in rep
