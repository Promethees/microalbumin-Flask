"""Regression: Generate Final Report with the default "All in one plot" layout
threw `ReferenceError: numSources is not defined` (report.js finalizeReport).

`numSources` is a local of other functions only; finalizeReport must size the
source ramp from the item's own config. Source-level check: the whole report
pipeline needs Chart.js + a DOM, and the bug is a scoping one.
"""
import re
from pathlib import Path

JS = Path(__file__).resolve().parents[1] / 'static' / 'script' / 'report.js'


def _finalize_body():
    src = JS.read_text(encoding='utf-8')
    start = src.index('async function finalizeReport')
    nxt = re.search(r'\n(?:async )?function \w+', src[start + 10:])
    return src[start:start + 10 + nxt.start()] if nxt else src[start:]


def test_finalize_report_does_not_reference_undeclared_numSources():
    body = _finalize_body()
    declared = re.search(r'\b(?:const|let|var)\s+numSources\b', body)
    used = re.search(r'\bnumSources\b', body)
    assert not used or declared, 'finalizeReport uses numSources without declaring it'


def test_together_layout_ramp_sized_from_item_config():
    body = _finalize_body()
    assert 'sourceRamp(config.num_sources' in body
