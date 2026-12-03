const _escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const _esc = s => _escHtml(String(s).replace(/\\/g, '\\\\')).replace(/"/g, '&quot;').replace(/'/g, "\\'");
// Escape a string for use inside a double-quoted HTML attribute value.
const _attr = s => _escHtml(String(s)).replace(/"/g, '&quot;');

// Folder name reserved by the data-archive feature (mirrors RESERVED_ARCHIVE_FOLDER
// in src/file_path.py). Loose files at the data root are stashed under
// data/<this>/ when the app is uninstalled/updated, so a user subfolder of this
// name would collide. Folder create/rename forbid it (case-insensitive).
const RESERVED_DATA_FOLDER = 'root';
function isReservedDataFolderName(name) {
    return (name || '').trim().toLowerCase() === RESERVED_DATA_FOLDER;
}

// ── File identity (Measurement / Unit / ConcenUnit) — badge + CSV↔JSON match ──
// A measurement CSV is paired with a calibration JSON to derive concentration. The
// pair must share the same Measurement, Unit and ConcenUnit. Identity is recorded
// per file (CSV metadata / JSON for_meas+meas_unit+concen_unit) and surfaced both as
// a badge in the tables and as a gate on the Select buttons. See Rule.md §2.10.
const DEFAULT_CONCEN_UNIT_JS = 'ng/µL';

// Normalize an identity value: blank or the "NONE" placeholder → null (a wildcard
// when matching); else the trimmed string. Mirrors _norm_identity_value in file.py.
function _normIdent(v) {
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    if (s === '' || s.toUpperCase() === 'NONE') return null;
    return s;
}

// Normalize the loaded CSV's metadata into an identity object. `axis`
// ('turn'/'time') is the loaded file's X axis (point mode); it gates pairing
// against a calibration curve of the same kind (Rule §2.27).
function csvIdentityFromMeta(meta) {
    if (!meta) return null;
    const calMode = (typeof AppState !== 'undefined') && AppState.currentMeasurementMode === 'calibrate';
    const unit = calMode ? meta['MeasUnit'] : (meta['Unit'] || meta['MeasUnit']);
    return {
        measurement: _normIdent(meta['Measurement']),
        unit: _normIdent(unit),
        concen_unit: (meta['ConcenUnit'] && String(meta['ConcenUnit']).trim()) || DEFAULT_CONCEN_UNIT_JS,
        axis: (typeof AppState !== 'undefined' && AppState.xAxis) ? AppState.xAxis : null,
    };
}

// Normalize a calibration JSON's content into an identity object. `axis`:
// 'turn' for a turn-based point curve (`x_axis:'turn'`), 'time' for a time-based
// point curve (`time`/`time-unit`), null for kinetics/legacy (a wildcard).
function jsonIdentityFromContent(json) {
    if (!json) return null;
    let axis = null;
    if (json['x_axis'] === 'turn') axis = 'turn';
    else if (json['time-unit'] !== undefined || json['time'] !== undefined) axis = 'time';
    return {
        measurement: _normIdent(json['for_meas']),
        unit: _normIdent(json['meas_unit']),
        concen_unit: (json['concen_unit'] && String(json['concen_unit']).trim()) || DEFAULT_CONCEN_UNIT_JS,
        axis: axis,
    };
}

// Compare a CSV identity with a JSON identity. Measurement/Unit/axis are wildcards
// when absent on either side (legacy JSONs); ConcenUnit is always enforced
// (absent → ng/µL). `axis` blocks pairing a Turn data file with a time-series
// calibration and vice versa (Rule §2.27).
// Returns {ok, reason} with reason ∈ 'meas' | 'unit' | 'concen' | 'axis' | null.
function identityMatch(csvId, jsonId) {
    if (!csvId || !jsonId) return { ok: true, reason: null };
    if (csvId.measurement && jsonId.measurement && csvId.measurement !== jsonId.measurement)
        return { ok: false, reason: 'meas' };
    if (csvId.unit && jsonId.unit && csvId.unit !== jsonId.unit)
        return { ok: false, reason: 'unit' };
    const cuA = csvId.concen_unit || DEFAULT_CONCEN_UNIT_JS;
    const cuB = jsonId.concen_unit || DEFAULT_CONCEN_UNIT_JS;
    if (cuA !== cuB) return { ok: false, reason: 'concen' };
    if (csvId.axis && jsonId.axis && csvId.axis !== jsonId.axis)
        return { ok: false, reason: 'axis' };
    return { ok: true, reason: null };
}

// Short human reason for a disabled Select button / mismatch error.
function identityMismatchLabel(reason) {
    return reason === 'meas' ? 'Measurement'
        : reason === 'unit' ? 'Unit'
        : reason === 'axis' ? 'Turn vs time-series'
        : 'Concentration unit';
}

// Human sentence describing the clash, naming both sides' values.
function identityClashText(csvId, jsonId, reason) {
    if (reason === 'axis') {
        // The one clash that isn't about a metadata value — it is about the kind
        // of measurement. Explain WHY the two cannot be paired (Rule §2.27).
        return (csvId.axis === 'turn')
            ? "This is a Turn data file — each reading is a discrete turn, with no time axis. "
              + "The chosen calibration curve was built for time-series data: it derives a concentration "
              + "from the signal at a fixed time point, which a Turn file simply does not have. "
              + "Pick a Turn-based calibration curve (one built from Turn standards) instead."
            : "This is a time-series data file recorded over time. The chosen calibration curve is "
              + "Turn-based — each standard is a single turn with no time reference — so it cannot read a "
              + "value at a time point from this file. Pick a time-based calibration curve instead.";
    }
    const field = reason === 'meas' ? 'measurement' : reason === 'unit' ? 'unit' : 'concentration unit';
    const a = reason === 'meas' ? csvId.measurement : reason === 'unit' ? csvId.unit : csvId.concen_unit;
    const b = reason === 'meas' ? jsonId.measurement : reason === 'unit' ? jsonId.unit : jsonId.concen_unit;
    return `The data file's ${field} (${a || '—'}) does not match the calibration curve's ${field} (${b || '—'}). Pick a matching file.`;
}

// Build the muted identity badge appended after a filename (escaped). Shows
// Measurement·Unit·ConcenUnit, using "—" for an unknown Measurement/Unit.
function _identityBadge(id) {
    if (!id) return '';
    const parts = [id.measurement || '—', id.unit || '—', id.concen_unit || DEFAULT_CONCEN_UNIT_JS];
    return ` <span class="file-identity">${_escHtml(parts.join('·'))}</span>`;
}

// When `counterpart` (the loaded CSV or JSON identity, tagged with __kind) is set,
// return the disabled Select-button attributes for a row whose identity does not
// match; else ''. `rowId` is the identity of the row's file.
function _selectDisableAttrs(rowId, counterpart) {
    const msg = _selectDisableReason(rowId, counterpart);
    return msg ? ` disabled title="${_attr(msg)}" data-hint="${_attr(msg)}"` : '';
}

// Why a row's Select is disabled (identity clash with the loaded counterpart),
// or '' when it is selectable.
function _selectDisableReason(rowId, counterpart) {
    if (!counterpart) return '';
    const m = (counterpart.__kind === 'csv')
        ? identityMatch(counterpart, rowId)   // file selected is CSV, row is a JSON
        : identityMatch(rowId, counterpart);  // file selected is JSON, row is a CSV
    if (m.ok) return '';
    return (m.reason === 'axis')
        ? "Turn and time-series don't mix: a time calibration derives concentration from the signal at a fixed time point, which a Turn file has no axis for; a Turn calibration expects discrete turns, not a time-series. Pair a Turn file with a Turn calibration, and a time-series file with a time calibration."
        : identityMismatchLabel(m.reason) + ' differs from the selected file — cannot pair';
}

// The identity of the loaded counterpart, only in kinetics/point mode (pairing is
// meaningless in calibrate/report). Returns {..., __kind} or null.
function _csvCounterpartForJsonTable() {
    if (typeof AppState === 'undefined') return null;
    if (!['kinetics', 'point'].includes(AppState.currentMeasurementMode)) return null;
    if (!AppState.currentFile || !AppState.metaData) return null;
    const id = csvIdentityFromMeta(AppState.metaData);
    if (id) id.__kind = 'csv';
    return id;
}

function _jsonCounterpartForFileTable() {
    if (typeof AppState === 'undefined') return null;
    if (!['kinetics', 'point'].includes(AppState.currentMeasurementMode)) return null;
    if (!AppState.currentJSON || !AppState.currentJSONcontent) return null;
    const id = jsonIdentityFromContent(AppState.currentJSONcontent);
    if (id) id.__kind = 'json';
    return id;
}

// ── Data-folder collapse toggle ──────────────────────────────────────────────

// `trigger` is the <button> inside the section heading (templates/index.html).
// It carries `aria-expanded`, which is the only thing that tells a screen
// reader whether the panel is open — the rotated chevron is decorative and is
// hidden from assistive technology (4.1.2). Callers that do not pass a trigger
// (toggleDeviceController, the settings panel) are found by aria-controls.
function toggleFolderList(collapseId, chevronId, trigger) {
    const collapse = document.getElementById(collapseId);
    const chevron = document.getElementById(chevronId);
    if (!collapse) return;
    const isNowCollapsed = collapse.classList.toggle('collapsed');
    if (chevron) chevron.classList.toggle('collapsed-chevron', isNowCollapsed);

    const btn = trigger || document.querySelector(
        '.folder-section-toggle[aria-controls="' + collapseId + '"]');
    if (btn) btn.setAttribute('aria-expanded', isNowCollapsed ? 'false' : 'true');
}

// ── Data-folder picker ──────────────────────────────────────────────────────

async function loadDataFolders() {
    try {
        const res = await fetch('/get_data_folders');
        const data = await res.json();
        const folders = data.folders || [];
        _renderFolderList('data-folder-list', folders);
        _renderFolderList('data-folder-list-top', folders);
        _populateFolderSelect('cdc-subfolder-select', folders, true);
        _populateFolderSelect('exp-subfolder-select', folders, false);
    } catch (e) {
        console.error('loadDataFolders error:', e);
    }
}

function _renderFolderList(containerId, folders) {
    const container = document.getElementById(containerId);
    if (!container) return;
    const currentDir = AppState.currentDirectory || '';
    if (folders.length === 0) {
        container.innerHTML = '<div style="color:#999; padding:6px;">No subfolders in data/ yet.</div>';
        return;
    }
    container.innerHTML = folders.map(f => {
        const isSelected = currentDir && (currentDir === f.path || currentDir.replace(/\\\\/g, '\\') === f.path);
        return `<div class="folder-item${isSelected ? ' selected' : ''}"
                     data-path="${_attr(f.path)}"
                     data-name="${_attr(f.name.toLowerCase())}"
                     data-folder="${_attr(f.name)}" data-folder-act="select"
                     data-hint="${_attr(f.path)}"><span class="folder-item-name">${_escHtml(f.name)}</span><button type="button" class="folder-item-rename" data-hint="Rename folder" data-folder-act="rename"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button><button type="button" class="folder-item-delete" data-hint="Delete folder" data-folder-act="delete"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button></div>`;
    }).join('');
}

// One delegated listener for every folder row: the name and path ride in
// data-folder / data-path, never in an inline handler (Rule.md §2.39).
function _folderItemClick(e) {
    const act = e.target.closest ? e.target.closest('[data-folder-act]') : null;
    if (!act) return;
    const item = act.closest('.folder-item[data-folder]');
    if (!item) return;
    const name = item.getAttribute('data-folder');
    const path = item.getAttribute('data-path');
    switch (act.getAttribute('data-folder-act')) {
        case 'select': return selectDataFolder(name, path);
        case 'rename': e.stopPropagation(); return renameDataFolder(name, path);
        case 'delete': e.stopPropagation(); return deleteDataFolder(name, path);
    }
}
if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', _folderItemClick);
}

// Create a new, empty data subfolder without running a reading. Prompts for a
// name (same rules as rename), calls /create_data_folder, then refreshes the
// folder lists so the new folder is immediately selectable.
async function createDataFolder() {
    const result = await Swal.fire({
        title: t('newfolder.title', 'New folder'),
        input: 'text',
        inputLabel: t('newfolder.label', 'Folder name'),
        inputPlaceholder: t('ph.new_subfolder', 'New subfolder name'),
        showCancelButton: true,
        confirmButtonText: t('common.create', 'Create'),
        cancelButtonText: t('common.cancel', 'Cancel'),
        inputValidator: (value) => {
            const v = (value || '').trim();
            if (!v) return 'Folder name is required';
            if (/[\\/]|\.\./.test(v)) return 'Name cannot contain slashes or "..".';
            if (v.startsWith('.') || v.startsWith('_')) return 'Name cannot start with "." or "_".';
            if (isReservedDataFolderName(v)) return `"${RESERVED_DATA_FOLDER}" is a reserved folder name.`;
            return null;
        }
    });
    if (!result.isConfirmed) return;
    const name = result.value.trim();

    try {
        if (typeof window.showSpinner === 'function') window.showSpinner();
        const response = await fetch('/create_data_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name })
        });
        const data = await response.json();
        if (data.status !== 'success') throw new Error(data.message || 'Create failed');

        await loadDataFolders();
        if (typeof logEvent === 'function') logEvent('file', 'create_folder', { name });
        if (!getBtnChecked("no-swal-checkbox")) {
            Swal.fire({ title: t('newfolder.created', 'Folder created'), text: data.message || `Created "${name}".`, icon: 'success' });
        }
    } catch (e) {
        Swal.fire({ title: t('common.error', 'Error'), text: e.message, icon: 'error' });
    } finally {
        if (typeof window.hideSpinner === 'function') window.hideSpinner();
    }
}

// Delete a data subfolder (and its contents) after confirmation. Refreshes the
// folder lists and, if the deleted folder was the active directory, falls back
// to the data root.
async function deleteDataFolder(name, path) {
    // Fetch the CSV files in the folder so the confirmation can list what will be removed.
    let files = [];
    try {
        const res = await fetch('/browse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: 'path=' + encodeURIComponent(path)
        });
        const d = await res.json();
        if (d.status === 'success') files = d.files || [];
    } catch (e) { /* fall back to a generic confirmation if listing fails */ }

    const fileListHtml = files.length
        ? `<p style="margin:8px 0 4px;">The following ${files.length} CSV file${files.length > 1 ? 's' : ''} will be permanently deleted:</p>
           <ul style="text-align:left; max-height:160px; overflow:auto; margin:0; padding:6px 6px 6px 22px; border:1px solid #e5e7eb; border-radius:6px; font-size:0.85em;">
               ${files.map(f => `<li>${_escHtml(f)}</li>`).join('')}
           </ul>`
        : `<p style="margin:8px 0;">This folder contains no CSV files.</p>`;

    const result = await Swal.fire({
        title: 'Delete folder?',
        html: `<div style="text-align:left;">Delete <b>"${_escHtml(name)}"</b>? This cannot be undone.${fileListHtml}</div>`,
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Delete',
        customClass: { confirmButton: 'swal-danger' },
    });
    if (!result.isConfirmed) return;

    try {
        if (typeof window.showSpinner === 'function') window.showSpinner();
        const response = await fetch('/delete_data_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path })
        });
        const data = await response.json();
        if (data.status !== 'success') throw new Error(data.message || 'Delete failed');

        const wasCurrent = AppState.currentDirectory &&
            (AppState.currentDirectory === path ||
             AppState.currentDirectory.replace(/\\\\/g, '\\') === path);
        await loadDataFolders();
        if (wasCurrent && typeof DATA_ROOT !== 'undefined') {
            await updateDirectory(DATA_ROOT, true);
        }

        if (!getBtnChecked("no-swal-checkbox")) {
            Swal.fire({ title: 'Folder deleted', text: data.message || `Deleted "${name}".`, icon: 'success' });
        }
    } catch (e) {
        Swal.fire({ title: 'Error', text: e.message, icon: 'error' });
    } finally {
        if (typeof window.hideSpinner === 'function') window.hideSpinner();
    }
}

// Rename a data subfolder via a prompt. Refreshes the folder lists and, if the
// renamed folder was the active directory, re-points it to the new path.
async function renameDataFolder(name, path) {
    const result = await Swal.fire({
        title: 'Rename folder',
        input: 'text',
        inputValue: name,
        inputLabel: 'New folder name',
        showCancelButton: true,
        confirmButtonText: 'Rename',
        inputValidator: (value) => {
            const v = (value || '').trim();
            if (!v) return 'Folder name is required';
            if (/[\\/]|\.\./.test(v)) return 'Name cannot contain slashes or "..".';
            if (v.startsWith('.') || v.startsWith('_')) return 'Name cannot start with "." or "_".';
            if (isReservedDataFolderName(v)) return `"${RESERVED_DATA_FOLDER}" is a reserved folder name.`;
            return null;
        }
    });
    if (!result.isConfirmed) return;
    const newName = result.value.trim();
    if (newName === name) return;

    try {
        if (typeof window.showSpinner === 'function') window.showSpinner();
        const response = await fetch('/rename_data_folder', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path, new_name: newName })
        });
        const data = await response.json();
        if (data.status !== 'success') throw new Error(data.message || 'Rename failed');

        const wasCurrent = AppState.currentDirectory &&
            (AppState.currentDirectory === path ||
             AppState.currentDirectory.replace(/\\\\/g, '\\') === path);
        await loadDataFolders();
        if (wasCurrent && data.path) {
            await updateDirectory(data.path, true);
            if (typeof saveUserSetting === 'function') saveUserSetting('default_subfolder', newName);
        }

        if (!getBtnChecked("no-swal-checkbox")) {
            Swal.fire({ title: 'Folder renamed', text: data.message || `Renamed "${name}" to "${newName}".`, icon: 'success' });
        }
    } catch (e) {
        Swal.fire({ title: 'Error', text: e.message, icon: 'error' });
    } finally {
        if (typeof window.hideSpinner === 'function') window.hideSpinner();
    }
}

function _populateFolderSelect(selectId, folders, includeRootOption) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const prev = sel.value;
    if (includeRootOption) {
        sel.innerHTML = '<option value="">— data root (no subfolder) —</option>';
    } else {
        sel.innerHTML = '<option value="" data-path="">— data root —</option>';
    }
    folders.forEach(f => {
        const opt = document.createElement('option');
        opt.value = f.name;
        opt.dataset.path = f.path;
        opt.textContent = f.name;
        sel.appendChild(opt);
    });
    if (prev) sel.value = prev;
}

async function selectDataFolder(name, path) {
    if (typeof window.showSpinner === 'function') window.showSpinner();
    // Re-derive the available source counts for the newly selected folder before
    // rendering, so #num-sources (and the file table) reflect the new data.
    if (typeof refreshNumSourcesOptions === 'function') {
        await refreshNumSourcesOptions(path);
    }
    await updateDirectory(path, true);
    if (typeof window.hideSpinner === 'function') window.hideSpinner();
    if (typeof saveUserSetting === 'function') saveUserSetting('default_subfolder', name);
    blinkingItem("file-selection", 5000);
    scrollWhenVisible('file-selection');
}

function updateFolderListSelection(path) {
    ['data-folder-list', 'data-folder-list-top'].forEach(id => {
        const container = document.getElementById(id);
        if (!container) return;
        container.querySelectorAll('div[data-path]').forEach(el => {
            const elPath = el.dataset.path.replace(/\\\\/g, '\\');
            el.classList.toggle('selected', elPath === path || el.dataset.path === path);
        });
    });
}

function filterDataFolderList(listId, query) {
    const container = document.getElementById(listId);
    if (!container) return;
    const lq = query.toLowerCase();
    container.querySelectorAll('div[data-name]').forEach(el => {
        el.style.display = el.dataset.name.includes(lq) ? '' : 'none';
    });
}

// Keep browseDirectory as an alias so any existing callers still work.
function browseDirectory(blinkItem = false) {
    loadDataFolders();
    if (blinkItem) blinkingItem("file-selection", 5000);
}

// Header rows by file path, valid while the file's mtime (from /browse
// files_meta) is unchanged. The 500 ms directory poll used to re-read the
// header of every CSV in the folder on every tick — a few hundred requests a
// cycle, idle or not. Only a file that has changed (the live file mid-run) is
// read again. Failed reads are never cached, so a transient error retries.
const _headerCache = new Map();

async function filterFiles(files) {
    const checks = await Promise.all(
        files.map(async (fileName) => {
            const filePath = AppState.currentDirectory + DELIMITER + fileName;
            const mtime = AppState.fileMeta && AppState.fileMeta[fileName] && AppState.fileMeta[fileName].mtime;
            const cached = _headerCache.get(filePath);

            let data;
            if (cached && typeof mtime === 'number' && cached.mtime === mtime) {
                data = cached.data;
            } else {
                let response;
                try {
                    response = await fetch('/get_headers?file=' + encodeURIComponent(filePath));
                } catch (networkErr) {
                    console.warn(`Network error for ${fileName}:`, networkErr);
                    return false;
                }

                try {
                    data = await response.json();
                } catch (jsonErr) {
                    console.warn(`Invalid JSON for ${fileName}:`, jsonErr);
                    return false;
                }

                if (!response.ok) {
                    const friendlyMsg = data.error ?? `Server error ${response.status}`;
                    console.info(`Header check failed (${response.status}) for ${fileName}: ${friendlyMsg}`);
                    return { error: friendlyMsg };
                }
                if (typeof mtime === 'number') _headerCache.set(filePath, { mtime, data });
            }

            const cal_headers_kinetics = ["Concentration", "maxRate", "Slope", "Sat", "Time To Sat"];
            const cal_headers_point = ["Concentration", "Value", "TimePoint"];
            // Turn-based point calibration: each Turn is a standard, no TimePoint
            // column (Rule §2.27).
            const cal_headers_point_turn = ["Concentration", "Value"];

            if (!data.headers) {
                return false;
            }

            const isMeasHeader = checkMeasHeader(data.headers);

            if (AppState.currentMeasurementMode === "kinetics" || AppState.currentMeasurementMode === "point") {
                return isMeasHeader;
            }

            if (AppState.currentMeasurementMode === "calibrate") {
                const cal_type = calDiv.getAttribute('data-value');
                if (cal_type === "kinetics") {
                    return arraysEqual(data.headers, cal_headers_kinetics);
                }
                // Point calibration accepts both the time-based (…,TimePoint) and
                // turn-based (Concentration,Value) tables.
                return arraysEqual(data.headers, cal_headers_point)
                    || arraysEqual(data.headers, cal_headers_point_turn);
            }

            if (AppState.currentMeasurementMode === "report") {
                return true;
            }

            return false;
        })
    );

    const filteredFiles = files.filter((_, idx) => {
        const result = checks[idx];
        return result === true;
    });

    return filteredFiles;
}

function checkMeasHeader(headers) {
    // The X column is Timestamp, or — point mode only — a Turn index (Rule §2.27).
    // Kinetics never reads Turn files, so they stay filtered out there.
    const allowTurn = AppState.currentMeasurementMode === 'point';
    const xOk = headers[0] === 'Timestamp' || (allowTurn && headers[0] === 'Turn');
    if (!xOk) return false;

    const valueHeaders = headers.slice(1);
    if (getBtnChecked("filter-source")) {
        const expectedValues = [];
        for (let i = 1; i <= AppState.numSources; i++) expectedValues.push(`Value:${i}`);
        return arraysEqual(valueHeaders, expectedValues);
    }
    // At least one Value:N column, nothing else.
    return valueHeaders.length > 0 && valueHeaders.every(h => /^\s*Value:\d+\s*$/.test(h));
}

// ── Accessible table scaffolding ────────────────────────────────────────────
// The three renderers below replace a whole <table> with innerHTML, so anything
// the template shipped — caption, <thead>, `scope` — is gone the first time a
// fetch resolves and has to be rebuilt here (WCAG 1.3.1).
//
// A sortable column header is a control, not a caption: as a `<th onclick>` it
// could not be reached or operated from the keyboard (2.1.1) and the arrow
// glyph was the only indication of the sort (1.4.1). It is now a button inside
// the <th>, and the <th> carries `aria-sort` so the current order is reported
// rather than drawn.
function _ariaSort(key) {
    const order = AppState.fileSortOrder || 'date_desc';
    if (!order.startsWith(key)) return 'none';
    return order.endsWith('asc') ? 'ascending' : 'descending';
}

function _sortHeaderCell(key, label, hint, sortFn, id) {
    const idAttr = id ? ` id="${id}"` : '';
    return `<th scope="col"${idAttr} class="sortable-th" aria-sort="${_ariaSort(key)}">`
        + `<button type="button" class="sort-btn" onclick="${sortFn}('${key}')" `
        + `data-hint="${_attr(hint)}">${_escHtml(label)}`
        + `<span class="sort-arrow" aria-hidden="true">${_fileSortArrow(key)}</span>`
        + `</button></th>`;
}

// The table's own name, for a screen reader listing the page's tables.
function _tableCaption(text) {
    return `<caption class="sr-only">${_escHtml(text)}</caption>`;
}

// "Select"/"Delete"/"Edit" repeated down a column says nothing out of context,
// so each row button names the row it acts on (2.4.4).
function _rowBtnLabel(action, name) {
    return _attr(`${action} ${name}`);
}

// File-table rows carry their name in `data-file` and their buttons in
// `data-row-action`; one delegated listener (bindFileTableRows) dispatches to
// selectFile/deleteFile/editFile. Never interpolate a file name into an inline
// onclick: a name with a quote or `<` became script (Rule.md §2.39).
//
// A row button: the translated label is "<icon> <text>"; the two halves get
// their own spans so a narrow table can show the icon alone while the text
// stays the accessible name. One wrapper span keeps it a single flex item, so
// wide it renders exactly as the single string did.
function _rowActionBtn(action, label, plainLabel, name, extraAttrs) {
    const m = String(label).match(/^(\S+)\s+([\s\S]+)$/);
    const icon = m ? `<span class="row-btn-icon" aria-hidden="true">${_escHtml(m[1])}</span> ` : '';
    const text = m ? m[2] : label;
    return `<button type="button" data-row-action="${action}"${extraAttrs || ''} `
        + `aria-label="${_rowBtnLabel(plainLabel, name)}" data-row-hint="${_rowBtnLabel(plainLabel, name)}">`
        + `<span class="row-btn-label">${icon}<span class="row-btn-text">${_escHtml(text)}</span></span></button>`;
}

// The name cell: name, identity chip, and a second-line copy of the modified
// date that only the narrow (two-line) table shows. layoutFileTable() splits
// the name for the middle ellipsis and adds search highlights afterwards.
// `warn` (optional) is the narrow table's visible "cannot pair" marker.
function _fileNameCell(name, badge, display, warn) {
    return `<td class="file-name-cell"><span class="file-name">${_escHtml(name)}</span>${badge || ''}`
        + `${warn || ''}<span class="file-mtime-inline">${_escHtml(display || '')}</span></td>`;
}

// A row whose Select is disabled carries the reason where the narrow table can
// show it: a ⚠ marker (hover hint + accessible name) that the row and the
// hidden Select button reference via aria-describedby. The id is positional
// (table + row index) so an unchanged listing renders byte-identical markup
// and _setTableHtml() can still skip it. display:none in a wide table, where
// the visible disabled button already carries the hint.
function _pairWarnHtml(id, reason) {
    const label = `${t('files.cannot_pair', 'Cannot pair')}: ${reason}`;
    return `<span class="file-pair-warn" id="${_attr(id)}" role="img" aria-label="${_attr(label)}" `
        + `data-hint="${_attr(reason)}"><span aria-hidden="true">⚠</span></span>`;
}

function _fileRowHtml(name, opts) {
    const o = opts || {};
    const cls = o.selected ? ' class="selected"' : '';
    const warnId = o.disableReason && o.warnId ? o.warnId : '';
    const describedBy = warnId ? ` aria-describedby="${_attr(warnId)}"` : '';
    const sel = _rowActionBtn(o.selectAction || 'select', o.selectLabel, o.selectPlain, name,
        `${o.disableAttrs || ''}${describedBy} aria-pressed="${o.selected ? 'true' : 'false'}"`);
    const warn = warnId ? _pairWarnHtml(warnId, o.disableReason) : '';
    return `<tr${cls} data-file="${_attr(name)}"${describedBy}>${_fileNameCell(name, o.badge, o.display, warn)}`
        + `<td class="file-mtime">${_escHtml(o.display || '')}</td>`
        + `<td class="row-act row-act-select">${sel}</td>`
        + `<td class="row-act">${_rowActionBtn(o.deleteAction || 'delete', t('btn.delete', '❌ Delete'), t('btn.delete_plain', 'Delete'), name)}</td>`
        + `<td class="row-act">${_rowActionBtn(o.editAction || 'edit', t('btn.edit', '✏️ Edit'), t('btn.edit_plain', 'Edit'), name)}</td></tr>`;
}

// Header row for the calibration-JSON table (name + modified-date columns are
// click-to-sort). Matches the server-rendered markup in index.html.
function _jsonTableHeaderHtml() {
    return _tableCaption(t('a11y.caption_json_table',
        'Calibration coefficient files, with select, delete and edit actions on each row'))
        + `<thead><tr>`
        + _sortHeaderCell('name', t('table.calibrated_json', 'Calibrated JSON'),
            t('hint.sort_by_name', 'Click to sort by name'), 'sortJsonTable')
        + _sortHeaderCell('date', t('table.modified', 'Modified'),
            t('hint.sort_by_date', 'Click to sort by last modified date'), 'sortJsonTable')
        + `<th scope="col" colspan="3">${_escHtml(t('table.action', 'Action'))}</th>`
        + `</tr></thead>`;
}

// Render the calibration-JSON rows into #json-table, honouring the active sort
// order, the max-JSON-rows limit and the modified-date column (AppState.jsonMeta).
function renderJsonRows(files, force) {
    AppState.jsonNames = (files || []).slice();
    let html = _jsonTableHeaderHtml();
    if (files && files.length > 0) {
        const limit = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS.max_json_rows > 0) ? USER_SETTINGS.max_json_rows : Infinity;
        const sorted = _sortNamesByMeta(files, AppState.jsonMeta);
        const shown = sorted.slice(0, limit);
        const counterpart = _csvCounterpartForJsonTable();  // loaded CSV (kinetics/point)
        shown.forEach((file, rowIdx) => {
            // `selected` is the state; the row's `selected` class draws it. Both are needed: the colour is for sighted users, the
            // aria-pressed below is what a screen reader reads (1.4.1).
            const selected = file === AppState.currentJSON;
            const display = (AppState.jsonMeta[file] && AppState.jsonMeta[file].display) || '';
            const badge = _identityBadge(AppState.jsonIdentity && AppState.jsonIdentity[file]);
            const disableReason = _selectDisableReason(AppState.jsonIdentity && AppState.jsonIdentity[file], counterpart);
            const disableAttrs = _selectDisableAttrs(AppState.jsonIdentity && AppState.jsonIdentity[file], counterpart);
            html += _fileRowHtml(file, { selected, badge, display, disableAttrs, disableReason,
                warnId: `json-pairwarn-${rowIdx}`,
                selectLabel: t('btn.select', '✅ Select'), selectPlain: t('btn.select_plain', 'Select') });
        });
        if (sorted.length > shown.length) {
            html += `<tr><td colspan="5" style="text-align:center;color:#888;font-style:italic;padding:4px;">+${sorted.length - shown.length} ${_escHtml(t('table.more_adjust_limit','more — adjust limit in Settings ⚙️'))}</td></tr>`;
        }
    } else {
        html += `<tr><td colspan="5">${_escHtml(t('caljson.none_available','No Calibrated JSON is available.'))}</td></tr>`;
    }
    if (!_setTableHtml("json-table", html, force)) return;
    layoutFileTable('json-table');
    const searchInput = document.getElementById('json-search');
    if (searchInput && searchInput.value) {
        filterTable('json-table', searchInput.value);
    }
}

// Render the calibration-JSON table. Called with the file list from /get_json_cal;
// when called with no argument (post-copy/edit refreshes) it re-fetches the current
// mode's list (and its date metadata) itself.
function updateJSONTable(files) {
    if (files === undefined) {
        const mode = AppState.currentMeasurementMode;
        return fetch(`/get_json_cal?mode=${encodeURIComponent(mode)}&numSources=${AppState.numSources}`)
            .then(r => r.json())
            .then(resp => {
                AppState.jsonMeta = resp.files_meta || {};
                AppState.jsonIdentity = resp.files_identity || {};
                renderJsonRows(resp.files || []);
            })
            .catch(() => { renderJsonRows([]); });
    }
    renderJsonRows(files);
    return Promise.resolve();
}

// Header row for the report-subject folder table (name + modified-date columns
// are click-to-sort).
function _reportTableHeaderHtml() {
    return _tableCaption(t('a11y.caption_report_table',
        'Report subject folders, with select, delete and edit actions on each row'))
        + `<thead><tr>`
        + _sortHeaderCell('name', t('table.folder_name', 'Folder Name'),
            t('hint.sort_by_folder', 'Click to sort by folder name'),
            'sortReportTable', 'file-table-header-name')
        + _sortHeaderCell('date', t('table.modified', 'Modified'),
            t('hint.sort_by_date', 'Click to sort by last modified date'), 'sortReportTable')
        + `<th scope="col" colspan="3">${_escHtml(t('table.action', 'Action'))}</th>`
        + `</tr></thead>`;
}

// Render the report-subject folder rows into #file-table, honouring the active
// sort order and the modified-date column (AppState.reportMeta).
function renderReportRows(subjects, force) {
    AppState.reportNames = (subjects || []).slice();
    let html = _reportTableHeaderHtml();
    if (subjects && subjects.length > 0) {
        const sorted = _sortNamesByMeta(subjects, AppState.reportMeta);
        sorted.forEach(subject => {
            const selected = subject === AppState.currentReportSubject;
            const display = (AppState.reportMeta[subject] && AppState.reportMeta[subject].display) || '';
            html += _fileRowHtml(subject, { selected, display,
                selectLabel: t('btn.select_subject', '📁 Select Subject'), selectPlain: t('btn.select_subject_plain', 'Select subject'),
                deleteAction: 'delete-subject', editAction: 'edit-subject' });
        });
    } else {
        html += `<tr><td colspan="5">${_escHtml(t('report.none_found','No report subjects found.'))}</td></tr>`;
    }
    if (!_setTableHtml("file-table", html, force)) return;
    layoutFileTable('file-table');
    const searchInput = document.getElementById('file-search');
    if (searchInput && searchInput.value) {
        filterTable('file-table', searchInput.value);
    }
}

function updateReportTable(subjects) {
    document.getElementById("file-search").placeholder = t('ph.search_subject_folders', "Search subject folders...");
    renderReportRows(subjects);
}

// Return the ▲/▼ indicator for a column header given the active sort order,
// or '' when the table is not currently sorted by that column.
function _fileSortArrow(key) {
    const order = AppState.fileSortOrder || 'date_desc';
    if (!order.startsWith(key)) return '';
    return order.endsWith('asc') ? ' ▲' : ' ▼';
}

// Header row for the CSV File Selection table (name + modified-date columns are
// click-to-sort). Kept here so JS re-renders match the server-rendered markup.
function _fileTableHeaderHtml() {
    return _tableCaption(t('a11y.caption_file_table',
        'Data files, with select, delete and edit actions on each row'))
        + `<thead><tr>`
        + _sortHeaderCell('name', t('table.file_name', 'File Name'),
            t('hint.sort_by_filename', 'Click to sort by file name'),
            'sortFileTable', 'file-table-header-name')
        + _sortHeaderCell('date', t('table.modified', 'Modified'),
            t('hint.sort_by_date', 'Click to sort by last modified date'),
            'sortFileTable', 'file-table-header-date')
        + `<th scope="col" colspan="3">${_escHtml(t('table.action', 'Action'))}</th>`
        + `</tr></thead>`;
}

// Order names by the active sort order (AppState.fileSortOrder, shared by all
// folder/file tables), using mtime from the given meta map for date sorting
// (missing entries sort as oldest) and a case-insensitive comparison for name
// sorting.
function _sortNamesByMeta(names, meta) {
    const order = AppState.fileSortOrder || 'date_desc';
    const dir = order.endsWith('asc') ? 1 : -1;
    const byDate = order.startsWith('date');
    const m = meta || {};
    return names.slice().sort((a, b) => {
        let cmp;
        if (byDate) {
            cmp = ((m[a] && m[a].mtime) || 0) - ((m[b] && m[b].mtime) || 0);
        } else {
            cmp = a.toLowerCase().localeCompare(b.toLowerCase());
        }
        return cmp * dir;
    });
}

function _sortFileNames(names) {
    return _sortNamesByMeta(names, AppState.fileMeta);
}

// Toggle the shared sort order for a clicked column header: clicking the active
// column flips direction; switching columns starts descending (newest / Z-A
// first). Persisted as the new default (best-effort). Returns the new order so
// callers can re-render their table.
function _applySortOrder(key) {
    const order = AppState.fileSortOrder || 'date_desc';
    let dir = 'desc';
    if (order.startsWith(key)) {
        dir = order.endsWith('asc') ? 'desc' : 'asc';
    }
    AppState.fileSortOrder = `${key}_${dir}`;
    if (typeof USER_SETTINGS !== 'undefined') USER_SETTINGS.file_sort_order = AppState.fileSortOrder;
    if (typeof saveUserSetting === 'function') saveUserSetting('file_sort_order', AppState.fileSortOrder);
    return AppState.fileSortOrder;
}

// Render the CSV file rows (already passed through filterFiles) into #file-table,
// honouring the active sort order and the max-CSV-rows limit. Stores the rendered
// (filtered) names on AppState so a sort click can re-render without re-fetching.
// Write a table's rows only when they differ from what is already there.
// Replacing identical markup every poll tick destroyed keyboard focus on the
// row buttons twice a second. Returns true when the table was rewritten.
function _setTableHtml(id, html, force) {
    const el = document.getElementById(id);
    if (!el) return false;
    if (!force && el._eokRenderedHtml === html) return false;
    el.innerHTML = html;
    el._eokRenderedHtml = html;
    return true;
}

// Forget what a table last rendered. Call after changing its rows directly
// (removing a row, moving the `selected` class): the next poll then rewrites
// it from state, as it always did before the skip existed.
function _invalidateTable(id) {
    const el = document.getElementById(id);
    if (el) delete el._eokRenderedHtml;
}

function renderFileRows(names, force) {
    AppState.fileNames = (names || []).slice();
    let html = _fileTableHeaderHtml();
    if (names && names.length > 0) {
        const limit = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS.max_csv_rows > 0) ? USER_SETTINGS.max_csv_rows : Infinity;
        const sorted = _sortFileNames(names);
        const shown = sorted.slice(0, limit);
        const counterpart = _jsonCounterpartForFileTable();  // loaded JSON (kinetics/point)
        shown.forEach((file, rowIdx) => {
            const selected = file === AppState.currentFile;
            const display = (AppState.fileMeta[file] && AppState.fileMeta[file].display) || '';
            const badge = _identityBadge(AppState.fileIdentity && AppState.fileIdentity[file]);
            const disableReason = _selectDisableReason(AppState.fileIdentity && AppState.fileIdentity[file], counterpart);
            const disableAttrs = _selectDisableAttrs(AppState.fileIdentity && AppState.fileIdentity[file], counterpart);
            html += _fileRowHtml(file, { selected, badge, display, disableAttrs, disableReason,
                warnId: `file-pairwarn-${rowIdx}`,
                selectLabel: t('btn.select', '✅ Select'), selectPlain: t('btn.select_plain', 'Select') });
        });
        if (sorted.length > shown.length) {
            html += `<tr><td colspan="5" style="text-align:center;color:#888;font-style:italic;padding:4px;">+${sorted.length - shown.length} ${_escHtml(t('table.more_adjust_limit','more — adjust limit in Settings ⚙️'))}</td></tr>`;
        }
    } else {
        html += `<tr><td colspan="5">${_escHtml(t('files.none_found','No CSV files found in the directory.'))}</td></tr>`;
    }
    if (!_setTableHtml("file-table", html, force)) return;
    layoutFileTable('file-table');
    const searchInput = document.getElementById('file-search');
    if (searchInput && searchInput.value) {
        filterTable('file-table', searchInput.value);
    }
}

// Re-sort the File Selection table when a column header is clicked.
function sortFileTable(key) {
    _applySortOrder(key);
    renderFileRows(AppState.fileNames);
}

// Re-sort the calibration-JSON table when a column header is clicked.
function sortJsonTable(key) {
    _applySortOrder(key);
    renderJsonRows(AppState.jsonNames);
}

// Re-sort the report-subject folder table when a column header is clicked.
function sortReportTable(key) {
    _applySortOrder(key);
    renderReportRows(AppState.reportNames);
}

function updateFileTable(files, deselect) {
    return filterFiles(files).then((filteredFiles) => {
        renderFileRows(filteredFiles || [], !!deselect);
        if (deselect) {
            AppState.currentFile = null;
            $toggleQueryClass("#file-table tr", "selected", false);
            updateFileDisplay(AppState.currentFile);
        }
    });
}

// Parse a file/JSON search query into positional, space-separated filters. The
// positions are, in order: name, measurement, unit, ConcenUnit — all AND-ed
// (set intersection) so each extra token narrows the result. A position is
// skipped (no filter) with a bare `-` or empty quotes `""`; values containing
// spaces must be quoted, e.g. `std "Total Protein" AU nM`. Extra tokens beyond
// the four positions are ignored. All matching is case-insensitive substring
// matching (see _identityFieldMatch / filterTable).
function parseSearchQuery(query) {
    const fields = { measurement: null, unit: null, concen_unit: null };
    let name = '';
    const ORDER = ['name', 'measurement', 'unit', 'concen_unit'];
    const tokens = (query || '').match(/"[^"]*"|\S+/g) || [];
    for (let i = 0; i < tokens.length && i < ORDER.length; i++) {
        const val = tokens[i].replace(/^"|"$/g, '').trim();
        if (val === '' || val === '-') continue;  // skipped position
        if (ORDER[i] === 'name') name = val.toLowerCase();
        else fields[ORDER[i]] = val.toLowerCase();
    }
    return { freeText: name, fields };
}

// True when a file's identity satisfies every active field filter (case-insensitive
// substring). An absent ConcenUnit defaults to ng/µL (the documented default);
// absent/wildcard Measurement·Unit (null) match only when no filter is set for them,
// so a `-meas X` filter hides files that don't declare that field.
function _identityFieldMatch(id, fields) {
    const ident = id || {};
    for (const key of ['measurement', 'unit', 'concen_unit']) {
        const q = fields[key];
        if (q === null) continue;
        let val = ident[key];
        if (key === 'concen_unit' && (val === undefined || val === null || val === '')) {
            val = 'ng/µL';
        }
        val = (val === undefined || val === null) ? '' : String(val);
        if (val.toLowerCase().indexOf(q) === -1) return false;
    }
    return true;
}

// Filter a file/JSON table's rows by the search box. Matches the file name and,
// for the identity-bearing CSV/JSON tables, the `-meas`/`-unit`/`-concen` field
// filters (see parseSearchQuery). The name cell also holds the identity badge, so
// the badge text is stripped before name matching, and identity is looked up from
// AppState rather than scraped from the DOM. Field filters do not apply to the
// report-subject folder listing (which reuses #file-table without identity).
function filterTable(tableId, query) {
    const table = document.getElementById(tableId);
    if (!table) return;
    const { freeText, fields } = parseSearchQuery(query);
    const hasFieldFilter = fields.measurement !== null || fields.unit !== null || fields.concen_unit !== null;
    const isReport = (typeof AppState !== 'undefined' && AppState.currentMeasurementMode === 'report');
    const identityMap = (tableId === 'file-table' && !isReport) ? (AppState.fileIdentity || {})
        : tableId === 'json-table' ? (AppState.jsonIdentity || {})
            : null;
    const trs = table.getElementsByTagName("tr");
    for (let i = 1; i < trs.length; i++) {
        const tds = trs[i].getElementsByTagName("td");
        if (tds.length === 0) continue;
        // The row's real name is its data-file attribute (the name cell also
        // holds the identity chip, the second-line date and any highlight).
        const name = _rowFileName(trs[i]);
        if (name === null) continue;

        let show = !freeText || name.toLowerCase().indexOf(freeText) > -1;
        // Field filters only make sense for the identity-bearing tables; for other
        // tables (e.g. folders) they are ignored rather than hiding everything.
        if (show && hasFieldFilter && identityMap) {
            show = _identityFieldMatch(identityMap[name], fields);
        }
        trs[i].style.display = show ? "" : "none";
    }
    layoutFileTable(tableId, freeText);
}

// The file name a table row stands for: its data-file attribute, or (for any
// legacy row without one) the name cell's text with the identity chip removed.
function _rowFileName(tr) {
    if (!tr) return null;
    if (tr.hasAttribute && tr.hasAttribute('data-file')) return tr.getAttribute('data-file');
    const td = tr.getElementsByTagName ? tr.getElementsByTagName('td')[0] : null;
    if (!td) return null;
    const badge = td.querySelector ? td.querySelector('.file-identity') : null;
    let name = td.textContent || '';
    if (badge) name = name.replace(badge.textContent || '', '');
    return name.trim();
}

// ---------------------------------------------------------------------------
// Long file names (Rule.md §2.41). The file/JSON tables are container-queried
// (`.file-table-container`, < 520 px = narrow): whole-row select, two-line
// rows, icon-only Delete/Edit, middle ellipsis that keeps the tail (so
// "…_rep3.csv" stays readable). Wide tables render exactly as before.
// ---------------------------------------------------------------------------
const FILE_TABLE_NARROW_PX = 520;
const FILE_NAME_TAIL_CHARS = 12;

function _isNarrowFileTable(table) {
    const box = table && table.closest ? table.closest('.file-table-container') : null;
    return !!box && box.clientWidth > 0 && box.clientWidth < FILE_TABLE_NARROW_PX;
}

// Split a name into [head, tail] by code point, the tail keeping the last
// FILE_NAME_TAIL_CHARS characters (at least the whole extension). A combining
// mark never starts the tail: macOS hands back NFD names ("Tho\u0302ng").
function _splitFileName(name) {
    const cps = Array.from(name);
    const dot = name.lastIndexOf('.');
    const extLen = dot > 0 ? Array.from(name.slice(dot)).length : 0;
    let k = Math.max(FILE_NAME_TAIL_CHARS, extLen);
    if (cps.length <= k) return ['', name];
    let cut = cps.length - k;
    while (cut > 0 && /\p{M}/u.test(cps[cut])) cut--;
    return [cps.slice(0, cut).join(''), cps.slice(cut).join('')];
}

// Append `text` to `parent` as text nodes, wrapping every case-insensitive
// occurrence range in [ranges] (absolute offsets, `offset` = where `text`
// starts in the full name) in <mark>. DOM nodes only, never innerHTML.
function _appendMarked(parent, text, offset, ranges) {
    let pos = 0;
    for (const [a, b] of ranges) {
        const s = Math.max(a - offset, pos), e = Math.min(b - offset, text.length);
        if (e <= s) continue;
        if (s > pos) parent.appendChild(document.createTextNode(text.slice(pos, s)));
        const mk = document.createElement('mark');
        mk.className = 'file-name-match';
        mk.textContent = text.slice(s, e);
        parent.appendChild(mk);
        pos = e;
    }
    if (pos < text.length) parent.appendChild(document.createTextNode(text.slice(pos)));
}

function _matchRanges(name, query) {
    const out = [];
    if (!query) return out;
    const hay = name.toLowerCase(), q = query.toLowerCase();
    // toLowerCase can change length for a few scripts; skip highlighting then
    // rather than mark the wrong characters.
    if (hay.length !== name.length) return out;
    let i = hay.indexOf(q);
    while (i > -1 && q) { out.push([i, i + q.length]); i = hay.indexOf(q, i + q.length); }
    return out;
}

// Rebuild one name span (+ marks). Narrow: head + tail spans for the middle
// ellipsis. Wide with no search: one plain text node, exactly the old markup.
// Idempotent per (name, query, split).
function _fillFileName(span, name, query, split) {
    const key = (split ? 's' : 'w') + (query || '') + '\u0000' + name;
    if (span._eokFileNameKey === key) return;
    span._eokFileNameKey = key;
    const ranges = _matchRanges(name, query);
    span.textContent = '';
    if (!split) {
        _appendMarked(span, name, 0, ranges);
        return;
    }
    const [head, tail] = _splitFileName(name);
    const h = document.createElement('span');
    h.className = 'fn-head';
    _appendMarked(h, head, 0, ranges);
    const tl = document.createElement('span');
    tl.className = 'fn-tail';
    _appendMarked(tl, tail, head.length, ranges);
    span.appendChild(h);
    span.appendChild(tl);
}

function _fileSearchQuery(tableId) {
    const input = document.getElementById(tableId === 'json-table' ? 'json-search' : 'file-search');
    return input && input.value ? parseSearchQuery(input.value).freeText : '';
}

// Lay out a file/JSON table: split + highlight every name, and — only while
// the table is narrow — give a clipped name its full text as a hover hint and
// the icon-only buttons theirs. Wide tables get no new hints.
function layoutFileTable(tableId, query) {
    const table = typeof tableId === 'string' ? document.getElementById(tableId) : tableId;
    if (!table || !table.querySelectorAll) return;
    const q = query !== undefined ? query : _fileSearchQuery(table.id);
    const narrow = _isNarrowFileTable(table);
    table.classList.toggle('file-table-narrow', narrow);
    _ensureNarrowDateSort(table);
    table.querySelectorAll('tr[data-file]').forEach(tr => {
        const name = tr.getAttribute('data-file');
        const span = tr.querySelector('.file-name');
        if (span) {
            _fillFileName(span, name, q, narrow);
            const head = span.querySelector('.fn-head');
            const clipped = narrow && head && head.scrollWidth > head.clientWidth + 1;
            if (clipped) span.setAttribute('data-hint', name);
            else span.removeAttribute('data-hint');
        }
        tr.querySelectorAll('button[data-row-hint]').forEach(b => {
            if (b.getAttribute('data-row-action').indexOf('select') === 0) return;
            if (narrow) { if (!b.hasAttribute('data-hint')) b.setAttribute('data-hint', b.getAttribute('data-row-hint')); }
            else if (b.getAttribute('data-hint') === b.getAttribute('data-row-hint')) b.removeAttribute('data-hint');
        });
    });
}

// The narrow table hides the Modified column, so its name header gets a small
// date-sort button (shown only by the narrow container query). Added with DOM
// calls as a sibling of the header's own sort button — never nested in it —
// and re-added after each header rewrite.
function _ensureNarrowDateSort(table) {
    const th = table.querySelector('thead th');
    if (!th || !th.classList.contains('sortable-th')) return;
    let btn = th.querySelector('.sort-date-narrow');
    if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sort-btn sort-date-narrow';
        const icon = document.createElement('span');
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = '🕒';
        const arrow = document.createElement('span');
        arrow.className = 'sort-arrow';
        arrow.setAttribute('aria-hidden', 'true');
        btn.appendChild(icon);
        btn.appendChild(arrow);
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isReport = typeof AppState !== 'undefined' && AppState.currentMeasurementMode === 'report';
            const fn = table.id === 'json-table' ? sortJsonTable : (isReport ? sortReportTable : sortFileTable);
            fn('date');
        });
        th.appendChild(btn);
    }
    btn.setAttribute('aria-label', t('hint.sort_by_date', 'Click to sort by last modified date'));
    btn.setAttribute('data-hint', t('hint.sort_by_date', 'Click to sort by last modified date'));
    const arrow = btn.querySelector('.sort-arrow');
    if (arrow) arrow.textContent = _fileSortArrow('date');
}

// One delegated listener for every file/JSON/report row (survives the
// innerHTML rewrites). A row button runs its action; a click elsewhere on a
// narrow row selects it (the Select button is visually hidden there). The
// handlers keep their old names and signatures.
function _fileRowClick(e) {
    const table = e.target.closest ? e.target.closest('#file-table, #json-table') : null;
    if (!table) return;
    const tr = e.target.closest('tr[data-file]');
    if (!tr || !table.contains(tr)) return;
    const name = tr.getAttribute('data-file');
    const sel = table.id === 'json-table' ? '#json-table' : '#file-table';
    const btn = e.target.closest('button[data-row-action]');
    if (btn && tr.contains(btn)) {
        e.stopPropagation();
        if (btn.disabled) return;
        switch (btn.getAttribute('data-row-action')) {
            case 'select': return sel === '#json-table' ? selectFile(name, btn, sel) : selectFile(name, btn);
            case 'delete': return sel === '#json-table' ? deleteFile(name, btn, sel) : deleteFile(name, btn);
            case 'edit': return sel === '#json-table' ? editFile(name, btn, sel) : editFile(name, btn);
            case 'delete-subject': return deleteReportSubject(name, btn);
            case 'edit-subject': return editReportSubject(name, btn);
        }
        return;
    }
    if (!_isNarrowFileTable(table)) return;           // wide: row clicks do nothing, as before
    if (e.target.closest('a, input, select, textarea, button')) return;
    const selBtn = tr.querySelector('button[data-row-action="select"]');
    if (selBtn && !selBtn.disabled) selBtn.click();
}

let _fileTableObserver = null;
function bindFileTableRows() {
    if (bindFileTableRows._bound) return;
    bindFileTableRows._bound = true;
    document.addEventListener('click', _fileRowClick);
    if (typeof ResizeObserver === 'undefined') return;
    let raf = 0;
    _fileTableObserver = new ResizeObserver(() => {
        if (raf) return;
        raf = requestAnimationFrame(() => {
            raf = 0;
            layoutFileTable('file-table');
            layoutFileTable('json-table');
        });
    });
    document.querySelectorAll('.file-table-container').forEach(c => _fileTableObserver.observe(c));
    layoutFileTable('file-table');
    layoutFileTable('json-table');
}
if (typeof document !== 'undefined' && document.addEventListener) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindFileTableRows);
    else bindFileTableRows();
}

function updateFileDisplay(curFile) {
    const displayElement = document.getElementById('selected-file-display');
    if (curFile) {
        displayElement.textContent = `Selected File: ${curFile}`;
        if (AppState.currentMeasurementMode === 'report') {
            onReportFolderSelected(curFile);
        }
    } else {
        displayElement.textContent = `No file selected`;
    }
}


function fetchJSON(jsonFile, callback) {
    $.get('/get_json_content', {
        json_name: jsonFile,
        mode: AppState.currentMeasurementMode,
        numSources: AppState.numSources
    }, function (response) {
        callback(response.json);
    }).fail(function (xhr, status, error) {
        console.error("fetchJSON failed:", error);
        callback(null);
    });
}

// Poll /api/current_output until the backend has finished writing the marker.
// While a reading session is starting, current_output.txt may not exist yet
// (HTTP 404) or may be present but empty (HTTP 204) — both mean "still writing".
// Only a 200 with exists:true and a filename counts as ready. Returns the parsed
// payload once ready, or null after `retries` attempts (~retries * intervalMs ms).
async function fetchCurrentOutputUntilReady({ retries = 20, intervalMs = 250 } = {}) {
    for (let attempt = 0; attempt < retries; attempt++) {
        try {
            const response = await fetch('/api/current_output');
            if (response.status === 200) {
                const data = await response.json();
                if (data && data.exists && data.filename) return data;
            }
            // 204 (empty marker) / 404 (not created yet) / other -> backend not done; retry
        } catch (_) {
            // transient network/server hiccup -> retry
        }
        await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
    return null; // gave up: marker never became ready
}

async function browseSavingLocation(changeToCalibrate = false, button = null, path = "") {
    // Temporarily disable the button to prevent multiple clicks
    $(button).prop("disabled", true);
    setTimeout(() => {
        $(button).prop("disabled", false);
    }, 1000); // Re-enable the button after 1 second
    if (button.id === "go-to-exp-btn") {
        blinkingItem("cal-mode-select", 5000);
        blinkingItem("measurement-mode", 5000);
        blinkingItem("file-selection", 5000);
        const dirPath = AppState.exportPath;
        await updateDirectory(dirPath, true, changeToCalibrate);
    } else {
        // Keep the loading circle up for the whole "View live data" attempt: the
        // marker fetch may need to be retried while the backend is still writing
        // current_output.txt, and the target CSV may take a moment to appear in
        // the refreshed table. selectFile() manages the spinner for its own render.
        if (typeof window.showSpinner === 'function') window.showSpinner();
        try {
            // Wait until the backend has finished writing the marker file.
            const data = await fetchCurrentOutputUntilReady();

            if (data) {
                // Use server-provided directory (with trailing separator if needed)
                const dirPath = data.dir || data.dir_with_sep;
                const fileName = data.filename;

                await updateDirectory(dirPath, true, changeToCalibrate);

                // The table is repopulated asynchronously and, while reading, the
                // target CSV may not be listed on the first refresh. Retry locating
                // the row for a short window so the spinner stays up until the file
                // is actually selectable.
                //
                // Match on the row's data-file, never the name cell's text: that
                // cell also holds the identity chip (.file-identity), the narrow
                // table's second-line date and any search highlight, so an
                // exact-text match would always miss a live CSV.
                let cell = null;
                for (let attempt = 0; attempt < 10 && !cell; attempt++) {
                    await new Promise(resolve => setTimeout(resolve, 100));
                    const rows = document.querySelectorAll("#file-table tr");
                    const tr = Array.from(rows).find(r => _rowFileName(r) === fileName);
                    cell = tr ? tr.querySelector('td') : null;
                }

                if (cell) {
                    const row = cell.closest("tr");
                    const btn = row.querySelector('button[data-row-action="select"]') || row.querySelector("button");
                    // Pass the button if present, otherwise the cell, so selectFile
                    // can still find the row to highlight.
                    await selectFile(fileName, btn || cell, "#file-table");
                    // The live file is now the selected one, so paint the rows the
                    // session stream has already delivered instead of waiting for
                    // the next measurement to trigger a render.
                    if (typeof refreshLiveSelection === 'function') refreshLiveSelection();
                } else {
                    console.warn(`File "${fileName}" not found in #file-table.`);
                    blinkingItem("file-selection", 5000);
                }
            } else {
                // Marker never became ready (e.g. backend still initialising the
                // CSV, or no reading session) -> fall back to original behavior.
                console.warn("current_output marker not ready; falling back.");
                await updateDirectory(path, true, changeToCalibrate);
                blinkingItem("file-selection", 5000);
            }
        } catch (err) {
            console.error("Error fetching current_output:", err);
            await updateDirectory(path, true, changeToCalibrate);
        } finally {
            if (typeof window.hideSpinner === 'function') window.hideSpinner();
        }
    }
}

function blinkingItem(id, timeOut = 5000) {
    const element = document.getElementById(id);
    if (!element) return;

    element.focus();
    element.classList.add('blinking');

    if (timeOut) {
        setTimeout(() => {
            element.classList.remove('blinking');
        }, timeOut);
    }
}

function scrollWhenVisible(elementId, duration = 500) {
    const target = document.getElementById(elementId);
    if (!target) return;

    // Workbench (Rule.md §2.41): the page does not scroll, each pane does.
    // Reveal the target inside its own pane and skip the centre-and-reassert
    // loop below, which would fight the sticky chart.
    if (typeof isWorkbenchLayout === 'function' && isWorkbenchLayout()) {
        const reveal = () => requestAnimationFrame(() => revealInPane(target));
        if (target.offsetParent !== null) { reveal(); return; }
        const iv = setInterval(() => {
            if (target.offsetParent !== null) { clearInterval(iv); reveal(); }
        }, 100);
        setTimeout(() => clearInterval(iv), duration);
        return;
    }

    // Helper to check if element is visible
    const isVisible = el =>
        el.offsetParent !== null && window.getComputedStyle(el).display !== "none";

    // Scroll so the element's centre aligns with the viewport's centre, then keep
    // re-asserting that alignment for a short window. This defeats the race where a
    // one-shot smooth scroll is invalidated mid-flight by concurrent reflows — the
    // 500ms live-update loop (updateDirectory + drawMeasurementChart) and async
    // Chart.js canvas resizes shift content above the target after the scroll's
    // destination offset was computed, leaving the section off-screen.
    //
    // The first assertion is smooth for feel; follow-up corrections are instant and
    // only fire when the element has actually drifted past `tolerance`, so a settled
    // page produces no jitter.
    const TOLERANCE_PX = 24;        // distance from viewport centre treated as "centred"
    const CORRECT_EVERY_MS = 150;   // how often to re-check during the guard window
    const SMOOTH_SETTLE_MS = 450;   // let the smooth animation finish before correcting
    const GUARD_FOR_MS = 1400;      // span ~2-3 live-update ticks plus the chart draw

    const isCentred = () => {
        const rect = target.getBoundingClientRect();
        const targetCentre = rect.top + rect.height / 2;
        return Math.abs(targetCentre - window.innerHeight / 2) <= TOLERANCE_PX;
    };

    const scrollToElement = () => {
        // Double rAF ensures Chart.js (and any other rAF-deferred renderers) have
        // committed their layout before scrollIntoView reads element positions.
        requestAnimationFrame(() => requestAnimationFrame(() => {
            target.scrollIntoView({ behavior: "smooth", block: "center" });

            const deadline = performance.now() + GUARD_FOR_MS;
            const reassert = () => {
                if (!isVisible(target)) return;     // navigated away / re-hidden
                if (!isCentred()) {
                    // Reflow pushed it away — snap back instantly (no animation to
                    // restart, so it can't be invalidated the same way).
                    target.scrollIntoView({ behavior: "auto", block: "center" });
                }
                if (performance.now() < deadline) {
                    setTimeout(reassert, CORRECT_EVERY_MS);
                }
            };
            setTimeout(reassert, SMOOTH_SETTLE_MS);
        }));
    };

    // If already visible, scroll now; pending layout work is handled by the
    // deferred measurement and the re-assert guard above.
    if (isVisible(target)) {
        scrollToElement();
        return;
    }

    // Poll every 100ms until element becomes visible, but cancel after `duration` ms
    // to prevent stale intervals from firing in a later session or context.
    const interval = setInterval(() => {
        if (isVisible(target)) {
            scrollToElement();
            clearInterval(interval);
        }
    }, 100);
    setTimeout(() => clearInterval(interval), duration);
}