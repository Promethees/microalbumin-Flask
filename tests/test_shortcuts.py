"""Keyboard shortcuts (static/script/shortcuts.js, Rule.md "Keyboard Shortcuts").

shortcuts.js is shared verbatim with the other branch, so these checks are too:
they read the script as text and hold it to the rules its header states.
"""
import json
import os
import re

import pytest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SCRIPT = os.path.join(ROOT, 'static', 'script', 'shortcuts.js')
LANGS = ('en', 'vi', 'zh', 'fr', 'ja', 'ru', 'ko')

with open(SCRIPT, encoding='utf-8') as fh:
    SOURCE = fh.read()

CODES = re.findall(r"\bcode: '(\w+)'", SOURCE)
KEYS_USED = sorted(set(re.findall(r"\b(?:tr|key:)\s*\(?\s*'((?:shortcuts|common)\.[\w.]+)'", SOURCE)))

# Alt+D focuses the address bar everywhere; Alt+F / Alt+E open Chrome's menu;
# Firefox's menu bar takes F E V S B T H on Windows and Linux.
BROWSER_RESERVED = {'KeyD', 'KeyF', 'KeyE', 'KeyV', 'KeyS', 'KeyB', 'KeyT', 'KeyH'}


def _catalog(lang):
    with open(os.path.join(ROOT, 'ui_translations', lang + '.json'), encoding='utf-8') as fh:
        return json.load(fh)


def test_the_registry_was_parsed():
    assert len(CODES) >= 10
    assert len(KEYS_USED) >= 20


def test_every_shortcut_has_its_own_key():
    assert len(CODES) == len(set(CODES)), CODES


def test_no_shortcut_takes_a_key_the_browser_keeps():
    assert not (set(CODES) & BROWSER_RESERVED)


def test_matching_is_on_the_physical_key():
    # Option+R types "®" on a Mac; event.key would never be "r".
    assert 'e.code' in SOURCE
    assert not re.search(r"e\.key\s*===\s*'[a-z0-9]'", SOURCE)


def test_altgr_and_command_chords_are_left_alone():
    # AltGr arrives as Ctrl+Alt on Windows, and is how many layouts type @ or €.
    assert 'if (e.ctrlKey || e.metaKey) return null;' in SOURCE


def test_shortcuts_wait_while_typing_or_in_a_dialog():
    assert '_isTyping(e.target) || _dialogOpen()' in SOURCE
    assert 'e.isComposing' in SOURCE


def test_the_whole_set_can_be_switched_off():
    """WCAG 2.1.4: `?` is a single-character shortcut."""
    assert 'if (!isEnabled()) return;' in SOURCE
    assert "SETTING_KEY = 'keyboard_shortcuts_enabled'" in SOURCE


def test_the_booklet_is_built_without_string_markup():
    # Catalog strings carry apostrophes (fr/ru), Rule.md 2.22.
    assert 'innerHTML' not in SOURCE


@pytest.mark.parametrize('lang', LANGS)
def test_every_string_the_script_asks_for_is_in_the_catalog(lang):
    cat = _catalog(lang)
    missing = [k for k in KEYS_USED if k not in cat]
    assert not missing, missing


@pytest.mark.parametrize('lang', LANGS)
def test_the_unavailable_message_keeps_its_placeholder(lang):
    assert '{name}' in _catalog(lang)['shortcuts.unavailable']


def test_the_page_loads_the_script_and_has_the_button():
    with open(os.path.join(ROOT, 'templates', 'index.html'), encoding='utf-8') as fh:
        html = fh.read()
    assert "script/shortcuts.js" in html
    assert 'id="shortcuts-btn"' in html


def test_the_chat_has_a_shortcuts_command():
    with open(os.path.join(ROOT, 'static', 'script', 'ai-chat.js'), encoding='utf-8') as fh:
        chat = fh.read()
    assert "cmd: '/shortcuts'" in chat
    assert "OkapiShortcuts.open()" in chat
    for lang in LANGS:
        assert 'ai.cmd.shortcuts' in _catalog(lang)


def test_the_assistant_documents_the_shortcuts():
    with open(os.path.join(ROOT, 'src', 'ai_assistant.py'), encoding='utf-8') as fh:
        src = fh.read()
    assert '"keyboard_shortcuts": (' in src
