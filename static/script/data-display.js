window.ChartDataStore = window.ChartDataStore || {};

// Translated text goes into two hostile contexts in this file, so it has to be
// escaped for each. Both are safe for the English literals but not for the
// catalogs: French/Russian tooltips carry apostrophes, and `"` would close an
// attribute outright.

// For a plain double-quoted HTML attribute (e.g. data-hint="...").
function escapeAttrText(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;');
}

// For a single-quoted JS string literal nested inside a double-quoted HTML
// attribute — the inline onclick handler in createToggleButton(). The `'` must
// survive as a JS escape (\') while `"`/`<`/`&` go through as HTML entities,
// which the parser unescapes back before the JS is compiled.
function escapeInlineHandlerText(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;');
}

function updatePlot(data, XColumn = "Timestamp", YColumn = "Value") {
    // Save current scroll positions
    const chartContainer = document.getElementById('chart-container');
    const containerScrollPosition = chartContainer.scrollTop;
    const windowScrollPosition = window.scrollY;
    // Workbench (Rule.md §2.41): the stage pane scrolls, not the window.
    // A no-op in stacked, where #wb-stage is display: contents.
    const wbStage = document.getElementById('wb-stage');
    const stageScrollPosition = wbStage ? wbStage.scrollTop : 0;

    destroyCharts();
    while (chartContainer.firstChild) {
        chartContainer.removeChild(chartContainer.firstChild);
    }

    // Immediate partial restoration to minimize jump
    chartContainer.scrollTop = containerScrollPosition;
    window.scrollTo(0, windowScrollPosition);
    if (wbStage) wbStage.scrollTop = stageScrollPosition;

    // Clean and sort data
    const rawData = data;
    data = preprocessData(data, XColumn, YColumn);

    const isSplitMode = getBtnChecked("split-source");

    const allGroups = {
        allXColumn: extractColumnAndConvert(data, XColumn),
        allYColumn: Array.isArray(YColumn) ? YColumn.map(y => extractColumnAndNormalize(data, y)) : [extractColumnAndNormalize(data, YColumn)],
        allData: data
    };

    let Args = [
        allGroups,
        XColumn,
        YColumn
    ]
    // Use requestAnimationFrame to ensure DOM rendering is complete
    requestAnimationFrame(() => {
        chartContainer.scrollTop = containerScrollPosition;
        window.scrollTo(0, windowScrollPosition);
        if (wbStage) wbStage.scrollTop = stageScrollPosition;
    });

    if (AppState.currentMeasurementMode === "calibrate") {
        Args.push(rawData);
        return calibrateRoutine(...Args);
    } else {
        return isSplitMode ? splitMultiSourceRoutine(...Args) : groupMultiSourceRoutine(...Args);
    }
}

function formatAnalysisInfo(analysis, label) {
    if (!analysis) {
        return null;
    }
    const conversionFactor = getTimeUnitMultiplier('seconds') / getTimeUnitMultiplier(getTimeUnitValue());

    let chartScaleConstant = 1;
    let adjustedSlope = analysis.slope ? (parseFloat(analysis.slope) / conversionFactor).toFixed(5) : "--";
    let adjustedLinearStart = analysis.linearXMin ? (parseFloat(analysis.linearXMin) * conversionFactor).toFixed(2) : "--";
    let adjustedLinearEnd = analysis.linearXMax ? (parseFloat(analysis.linearXMax) * conversionFactor).toFixed(2) : "--";
    let adjustedMaxRate = parseFloat(analysis.maxRate) / conversionFactor;
    let adjustedMaxRateStart = analysis.startMaxRate ? (parseFloat(analysis.startMaxRate) * conversionFactor).toFixed(2) : "--";
    let adjustedMaxRateEnd = analysis.endMaxRate ? (parseFloat(analysis.endMaxRate) * conversionFactor).toFixed(2) : "--";
    let satUndetected = (analysis.saturationValue === "--" || analysis.saturationValue === null || analysis.saturationValue === undefined);
    let adjustedTimeToSaturationDisplay = !satUndetected ? (parseFloat(analysis.timeToSaturation) * conversionFactor).toFixed(2) : "--";
    let adjustedSaturationValue = !satUndetected ? parseFloat(analysis.saturationValue).toFixed(3) : "--";
    adjustedMaxRate = (3600 * adjustedMaxRate).toFixed(5) !== "0.00000" ? adjustedMaxRate.toFixed(5) : "--";

    return {
        slope: adjustedSlope,
        linearStart: adjustedLinearStart,
        linearEnd: adjustedLinearEnd,
        saturationValue: adjustedSaturationValue,
        timeToSaturation: adjustedTimeToSaturationDisplay,
        maxRate: adjustedMaxRate,
        maxRateStart: adjustedMaxRateStart,
        maxRateEnd: adjustedMaxRateEnd,
        MeasUnit: getMetaUnit(AppState.metaData),
        Meas: label
    };
}

function checkboxHtmlWithID(
    id,
    canvasId,
    allXColumn,
    allYColumnOrArray,
    labelOrLabels,
    unit,
    index
) {
    // Store data in case it's not already there (compatibility)
    if (!window.ChartDataStore[canvasId]) {
        window.ChartDataStore[canvasId] = { allXColumn, allYColumnOrArray, labelOrLabels, unit, index };
    }

    return AppState.quantity_input.quantities
        .filter(q => q !== "Time To Sat")
        .map(q => `
      <input type="checkbox" 
          class="quantity-checkbox" 
          value="${q}" 
          id="${q.toLowerCase().replace(/\s+/g, '_')}-${id}" 
          checked
          onchange="handleCkboxChange('${canvasId}')">
      <span>${q}</span>
    `)
        .join("");
}

function adjustInputWidth(el) {
    if (!el) return;
    const minWidth = 6; // em
    const val = el.value || "";
    // Approximate character width with a safety margin
    el.style.width = Math.max(minWidth, val.length + 5) + "ch";
}

function handleConValueReadChange(canvasId, index, unit) {
    const input = document.getElementById(`con-value-read-source-${index}`);
    const value = input ? input.value : '';
    // Save to localStorage for persistence
    if (value !== '') {
        localStorage.setItem(`con-value-read-source-${index}`, value);
    } else {
        localStorage.removeItem(`con-value-read-source-${index}`);
    }

    // Call the original handler with stored data
    handleCkboxChange(canvasId);
}

// Helper function to save value on blur (user leaves the field)
function saveConcentrationValue(index) {
    const input = document.getElementById(`con-value-read-source-${index}`);
    const value = input ? input.value : '';

    if (value !== '') {
        localStorage.setItem(`con-value-read-source-${index}`, value);
    } else {
        localStorage.removeItem(`con-value-read-source-${index}`);
    }
}

function handleCkboxChange(canvasId, originalAllXColumn, allYColumnOrArray, labelOrLabels, unit, index) {
    // If called with only canvasId, fetch data from store
    if (arguments.length === 1 || originalAllXColumn === undefined) {
        const store = window.ChartDataStore[canvasId];
        if (!store) return;
        originalAllXColumn = store.allXColumn;
        allYColumnOrArray = store.allYColumnOrArray;
        labelOrLabels = store.labelOrLabels;
        unit = store.unit;
        index = store.index;
    }

    // Refresh labels from localStorage so custom titles and concentration edits are picked up
    if (index !== null) {
        labelOrLabels = getLabel(`Value:${index + 1}`, unit);
    } else {
        const yColumns = window.ChartDataStore[canvasId]?.yColumns;
        if (yColumns) labelOrLabels = yColumns.map(y => getLabel(y, unit));
    }

    // Normalize Y values if normalizeMode is checked. normalizeByMin excludes
    // NONE/non-numeric entries from the minimum so a single missing value can't
    // turn the whole trace into NaN and make it vanish from the chart.
    allYColumnOrArray = getBtnChecked("normalize-mode") ? (Array.isArray(allYColumnOrArray[0])
        ? allYColumnOrArray.map(yCol => normalizeByMin(yCol))
        : normalizeByMin(allYColumnOrArray))
        : allYColumnOrArray;

    const factor = getTimeUnitMultiplier('seconds') / getTimeUnitMultiplier(getTimeUnitValue());

    // Apply filtering only when fullDisplay checkbox is checked
    let filteredX = originalAllXColumn;
    let filteredY = allYColumnOrArray;
    if (!getCheckboxes(canvasId).fullDisplay || !getCheckboxes(canvasId).fullDisplay.checked) {
        const startThreshold = getValFloat("range-value-start") / factor;
        const endThreshold = getValFloat("range-value-end") / factor;
        ({ filteredX, filteredY } = filterXYPairs(originalAllXColumn, allYColumnOrArray, startThreshold, endThreshold));
    }

    const displayedAllXColumn = filteredX.map(x => x * factor);

    // Calculate kinetics quantities using filtered data
    const analysis = Array.isArray(filteredY[0]) ?
        calculateKineticsQuantitiesBatch(filteredX, filteredY, getValInt("window-size")) :
        calculateKineticsQuantities(filteredX, filteredY, getValInt("window-size"));

    // Generate the chart with filtered and converted data
    generateChart(
        canvasId,
        displayedAllXColumn,
        filteredY,
        labelOrLabels,
        unit,
        analysis,
        index
    );

    // Keep analysis table values in sync with the freshly computed analysis
    if (AppState.currentMeasurementMode !== "calibrate") {
        const unitDisp = getMetaUnit(AppState.metaData) !== "NONE" ? getMetaUnit(AppState.metaData) : '';
        const timeUnit = getTimeUnitValue().slice(0, -1);
        const analyses = Array.isArray(analysis) ? analysis : [analysis];
        const labels = Array.isArray(labelOrLabels) ? labelOrLabels : [labelOrLabels];
        analyses.forEach((a, i) => {
            const sourceIndex = index !== null ? index : i;
            const contentDiv = document.getElementById(`analysis-content-plot-analysis-source-${sourceIndex}`);
            if (contentDiv) {
                contentDiv.innerHTML = buildKineticsTableHtml(formatAnalysisInfo(a, labels[i] || labels[0]), unitDisp, timeUnit);
            }
        });
    }
}

function createChartSection({
    sectionId,
    analysisId,
    canvasId,
    quantityId,
    fullDisplayId,
    allXColumn,
    allYColumnOrArray,
    labelOrLabels,
    unit,
    index
}) {
    const previousValueKey = `con-value-read-source-${index}`;
    const previousValue = localStorage.getItem(previousValueKey) || '';
    // The file-level `# Concentration:` is propagated to every source's reader.
    const metaConcentration = getMetaConcentration(AppState.metaData);
    const concenUnit = getMetaConcenUnit(AppState.metaData);

    // Store parameters needed for dynamic label generation and handlers
    window.ChartDataStore[canvasId] = {
        allXColumn,
        allYColumnOrArray,
        labelOrLabels,
        unit,
        index
    };

    return AppState.currentMeasurementMode !== "calibrate" ?
        `
        <div id="${sectionId}">
            <label>
                <input type="checkbox" id="${fullDisplayId}"
                    onchange="handleFullDisplayChange('${fullDisplayId}', '${quantityId}', '${canvasId}')">
                ${t('display.full_display', 'Full display: See all data and special lines')}
            </label>
            <label id="quantity-checkboxes-${quantityId}" class="hidden">
                <h3>${t('display.quantities_on_graphic', 'Quantities to display on graphic')}</h3>
                ${checkboxHtmlWithID(quantityId, canvasId, allXColumn, allYColumnOrArray, labelOrLabels, unit, index)}
            </label>
            <div id="${analysisId}"></div>
            ${`
                ${AppState.xAxis === 'turn' ? '' : `
                <div id="concentration-reader-section-source-${index}">
                    ${t('display.concen_from_source', 'Concentration from source-{n} sample is').replace('{n}', index + 1)}
                    ${metaConcentration !== null
                        ? `<span class="der-con-value" id="con-value-read-display-source-${index}">${_escHtml(metaConcentration)}</span>
                           <input type="hidden" id="con-value-read-source-${index}" value="${_attr(metaConcentration)}">`
                        : `<input type="number" id="con-value-read-source-${index}"
                        value="${previousValue}"
                        data-con-read-canvas="${_attr(canvasId)}" data-con-read-index="${index}" data-con-read-unit="${_attr(unit)}"
                        oninput="adjustInputWidth(this)"
                        onblur="saveConcentrationValue(${index})"
                        min=0 style="width: ${Math.max(7, previousValue.length + 2)}ch;"> </input>`} ${_escHtml(concenUnit)}
                </div>`}
                <div id="derived-concentration-section-source-${index}" class="hidden">
                    ${t('display.concen_derived_from_source', 'Concentration derived from the source-{n} is').replace('{n}', index + 1)} <span id="der-con-value-source-${index}" class="der-con-value" tabindex="-1"></span> ${_escHtml(concenUnit)}
                </div>
                <div id="est-value-msg-source-${index}" class="est-value-msg"></div>
                `}
            <canvas id="${canvasId}"></canvas>
        </div>
    ` :
        `
        <div id="${sectionId}">
            <div id="${analysisId}"></div>
            <canvas id="${canvasId}"></canvas>
        </div>
    `;
}

function handleFullDisplayChange(fullDisplayId, quantityId, canvasId) {
    const fullDisplayCheckbox = document.getElementById(fullDisplayId);
    const quantityContainer = document.getElementById(`quantity-checkboxes-${quantityId}`);

    if (!fullDisplayCheckbox || !quantityContainer) return;

    // Toggle hidden class
    if (fullDisplayCheckbox.checked && AppState.currentMeasurementMode === "kinetics") {
        quantityContainer.classList.remove("hidden");
    } else {
        quantityContainer.classList.add("hidden");
    }

    // Call handleCkboxChange with stored data
    handleCkboxChange(canvasId);
}

function renderCharts(allXColumn, allYColumnOrArray, labelOrLabels, unit, index = null) {
    const container = document.getElementById("chart-container");

    // Helper to append HTML or elements cleanly
    const canvasId = getBtnChecked("split-source") ? `source-${index}-canvas` : "plot-canvas";
    window.ChartDataStore[canvasId] = { allXColumn, allYColumnOrArray, labelOrLabels, unit, index };

    const appendHTML = (html) => {
        const tempDiv = document.createElement("div");
        tempDiv.innerHTML = html.trim();
        while (tempDiv.firstChild) {
            container.appendChild(tempDiv.firstChild);
        }
    };

    if (AppState.currentMeasurementMode === "calibrate") {
        // Calibration chart: show only the selected metric for kinetics;
        // point calibration already uses a single plot.
        const isKineticsCal = calDiv.getAttribute('data-value') === "kinetics";
        const selectedMetric = isKineticsCal
            ? (document.getElementById('regressed-quantity')?.selectedOptions?.[0]?.dataset?.original || 'Slope')
            : '';
        const html = `
            <div id="plot-chart-section" style="display: flex; flex-wrap: wrap; gap: 15px;">
                <div id="plot-analysis" style="width: 100%;"></div>
                <div class="cal-chart-container" style="flex: 1 1 100%; min-width: 300px; padding: 10px; border-radius: 8px;">
                    ${isKineticsCal ? `<div class="cal-metric-label">${t('display.selected_metric', 'Selected metric: {n}').replace('{n}', selectedMetric)}</div>` : ``}
                    <canvas id="plot-canvas"></canvas>
                </div>
            </div>
        `;
        appendHTML(html);
    } else {
        // Kinetics / point modes
        if (getBtnChecked("split-source")) {
            // One section per source
            const section = createChartSection({
                sectionId: `source-chart-${index}-section`,
                analysisId: `source-${index}-analysis`,
                canvasId: `source-${index}-canvas`,
                quantityId: `source-${index}`,
                fullDisplayId: `full-display-source-${index}`,
                allXColumn: allXColumn,
                allYColumnOrArray: allYColumnOrArray,
                labelOrLabels: labelOrLabels,
                unit: unit,
                index: index
            });
            appendHTML(section);
        } else {
            // Single mixed plot — show full-display checkbox when there is only one Value column
            const fullDisplayHtml = AppState.numSources === 1
                ? `<label>
                    <input type="checkbox" id="full-display-plot"
                        onchange="handleFullDisplayChange('full-display-plot', 'plot', 'plot-canvas')">
                    ${t('display.full_display', 'Full display: See all data and special lines')}
                   </label>`
                : '';
            const html = `
                ${fullDisplayHtml}
                <label id="quantity-checkboxes-plot" class="hidden">
                    <h3>${t('display.quantities_on_graphic', 'Quantities to display on graphic')}</h3>
                    ${checkboxHtmlWithID("plot", "plot-canvas", allXColumn, allYColumnOrArray, labelOrLabels, unit, index)}
                </label>
                <div id="plot-chart-section">
                    <div id="plot-analysis"></div>
                    <canvas id="plot-canvas"></canvas>
                </div>
            `;
            appendHTML(html);
        }
    }
}

function splitMultiSourceRoutine(allGroups, XColumn, YColumn) {
    const measUnit = getMetaUnit(AppState.metaData);

    const charts = [];
    const analyses = [];

    // One request for every source, not one per source.
    const batchAnalyses = calculateKineticsQuantitiesBatch(allGroups.allXColumn, allGroups.allYColumn, getValInt("window-size"));

    for (let i = 0; i < AppState.numSources; i++) {
        const yColumn = YColumn[i];
        const isFullDisplay = getBtnChecked(`full-display-source-${i}`);
        const filteredData = filteredByRangeValue(isFullDisplay, allGroups.allData, XColumn, yColumn);
        const XColumnVals = extractColumnAndConvert(filteredData, XColumn, true);
        const yValues = extractColumnAndNormalize(filteredData, yColumn);
        const label = getLabel(`Value:${i + 1}`, measUnit);
        let analysis = null;

        analysis = batchAnalyses[i];

        analyses.push(analysis);

        const canvasId = `source-${i}-canvas`;
        const analysisId = `source-${i}-analysis`;
        renderCharts(allGroups.allXColumn, allGroups.allYColumn[i], label, measUnit, i);
        const chart = generateChart(canvasId, XColumnVals, [yValues], [label], measUnit, [analysis], i);
        charts.push(chart);

        // Update analysis info display
        const analysisInfo = formatAnalysisInfo(analysis, label);
        const analysisEl = document.getElementById(analysisId);
        const sourceLabel = t('display.source_label', 'Source {n}').replace('{n}', i + 1);
        // Point mode has no kinetics analysis panel; still show the Source label
        // so the Normalize button (appended next) sits beside it.
        analysisEl.innerHTML = (AppState.currentMeasurementMode === 'point')
            ? `<span class="point-source-label" style="color: ${getSourceColor(i)}; font-weight: 600; margin-right: 8px;">${sourceLabel}:</span>`
            : formatAnalysisHtml(analysisInfo, getSourceColor(i), sourceLabel, `plot-analysis-source-${i}`);
        // Linearity range is a kinetics concept — not shown in point mode.
        if (AppState.currentMeasurementMode !== 'point' && analysis && analysis.linearXMin != null && analysis.linearXMax != null) {
            analysisEl.insertAdjacentHTML('beforeend',
                // .save-linearity-btn is the guide's target: a data-hint selector
                // matched the ENGLISH hint only, so the guide found nothing in
                // any other UI language (B7).
                `<button class="utility-btn save-linearity-btn" style="margin-top:4px;"
                    data-hint="${escapeAttrText(t('hint.save_linearity_range', 'Save the linearity range rows for this source to a new CSV file'))}"
                    onclick="saveLinearityRangeCsvForSource(${i}, ${analysis.linearXMin}, ${analysis.linearXMax})">${t('display.save_linearity_btn', '📐 Save Linearity Range')}</button>`
            );
        }
        analysisEl.insertAdjacentHTML('beforeend',
            `<button class="utility-btn" style="margin-top:4px;"
                data-hint="${escapeAttrText(t('hint.normalize_source', 'Save a blank-removed copy of this source (each column minus its own minimum) to a new CSV file'))}"
                onclick="saveNormalizedCsvForSource(${i})">${t('display.normalize_btn', '🧮 Normalize')}</button>`
        );
    }

    AppState.sourceCharts = charts;
    AppState.lastAnalyses = analyses;

    return extractMultiSourceResultSummary(AppState.metaData, analyses);

}

function groupMultiSourceRoutine(allGroups, XColumn, YColumn) {
    const measUnit = getMetaUnit(AppState.metaData);

    const filteredData = filteredByRangeValue(false, allGroups.allData, XColumn, YColumn[0]);
    const XColumnVals = extractColumnAndConvert(filteredData, XColumn, true);
    const YColumnVals = YColumn.map(yCol => extractColumnAndNormalize(filteredData, yCol));
    const analyses = calculateKineticsQuantitiesBatch(allGroups.allXColumn, allGroups.allYColumn, getValInt("window-size"));
    const labels = YColumn.map(y => getLabel(y, measUnit));

    // Format analysis info for all sources
    const analysisInfo = analyses.map((a, i) => formatAnalysisInfo(a, labels[i]));

    // Generate single chart with all Y-columns.
    // For single source: pass original (unfiltered, raw-seconds) data to renderCharts so
    // ChartDataStore holds unclipped values — enabling the full-display checkbox to work.
    const renderX = AppState.numSources === 1 ? allGroups.allXColumn : XColumnVals;
    const renderY = AppState.numSources === 1 ? [allGroups.allYColumn[0]] : YColumnVals;
    renderCharts(renderX, renderY, labels, measUnit);
    window.ChartDataStore['plot-canvas'].yColumns = YColumn;
    // Update analysis info display
    let html = '';
    analysisInfo.forEach((info, i) => {
        const sourceLabel = t('display.source_label', 'Source {n}').replace('{n}', i + 1);
        // Point mode has no kinetics analysis panel; still show the Source label
        // so the Normalize button (appended next) sits beside it.
        if (AppState.currentMeasurementMode === 'point') {
            html += `<span class="point-source-label" style="color: ${getSourceColor(i)}; font-weight: 600; margin-right: 8px;">${sourceLabel}:</span>`;
        } else {
            html += formatAnalysisHtml(info, getSourceColor(i), sourceLabel, `plot-analysis-source-${i}`);
        }
        const rawA = analyses[i];
        // Linearity range is a kinetics concept — not shown in point mode.
        if (AppState.currentMeasurementMode !== 'point' && rawA && rawA.linearXMin != null && rawA.linearXMax != null) {
            html += `<button class="utility-btn save-linearity-btn" style="margin-top:4px;"
                data-hint="${escapeAttrText(t('hint.save_linearity_range', 'Save the linearity range rows for this source to a new CSV file'))}"
                onclick="saveLinearityRangeCsvForSource(${i}, ${rawA.linearXMin}, ${rawA.linearXMax})">${t('display.save_linearity_btn', '📐 Save Linearity Range')}</button>`;
        }
        html += `<button class="utility-btn" style="margin-top:4px;"
            data-hint="${escapeAttrText(t('hint.normalize_source', 'Save a blank-removed copy of this source (each column minus its own minimum) to a new CSV file'))}"
            onclick="saveNormalizedCsvForSource(${i})">${t('display.normalize_btn', '🧮 Normalize')}</button>`;
        const metaConcentration = getMetaConcentration(AppState.metaData);
        const concenUnit = getMetaConcenUnit(AppState.metaData);
        // Turn files assign a concentration per Turn (the per-Turn calibration
        // table), so the per-source "Concentration from sample" reader is
        // redundant and omitted (Rule §2.27).
        html += `
            ${AppState.xAxis === 'turn' ? '' : `
            <div id="concentration-reader-section-source-${i}">
                ${t('display.concen_from_source', 'Concentration from source-{n} sample is').replace('{n}', i + 1)} ${metaConcentration !== null
                    ? `<span class="der-con-value" id="con-value-read-display-source-${i}">${_escHtml(metaConcentration)}</span>
                       <input type="hidden" id="con-value-read-source-${i}" value="${_attr(metaConcentration)}">`
                    : `<input type="number" id="con-value-read-source-${i}"
                    value="${localStorage.getItem(`con-value-read-source-${i}`) || ''}"
                    oninput="adjustInputWidth(this)"
                    min=0 style="width: ${Math.max(7, (localStorage.getItem(`con-value-read-source-${i}`) || '').length + 2)}ch;"> </input>`} ${_escHtml(concenUnit)}
            </div>`}
            <div id="derived-concentration-section-source-${i}" class="hidden">
                ${t('display.concen_derived_from_source', 'Concentration derived from the source-{n} is').replace('{n}', i + 1)} <span id="der-con-value-source-${i}" class="der-con-value" tabindex="-1"></span> ${_escHtml(concenUnit)}
            </div>
            <div id="est-value-msg-source-${i}" class="est-value-msg"></div>
        `
        if (i < analysisInfo.length - 1) html += '<br/>';
    });
    document.getElementById("plot-analysis").innerHTML = html;

    addConReadValueEventListener(XColumnVals, YColumnVals, YColumn, measUnit);

    AppState.myChart = generateChart('plot-canvas', XColumnVals, YColumnVals, labels, measUnit, analyses);
    AppState.lastAnalyses = analyses;

    if (AppState.currentMeasurementMode !== "calibrate") {
        return extractMultiSourceResultSummary(AppState.metaData, analyses);
    } else {
        return {
            analysis: analyses,
            meas: AppState.metaData["Measurement"]
        };
    }
}

function getLabel(yColumn, measUnit) {
    const match = yColumn.match(/Value:(\d+)/);
    if (!match) {
        throw new Error(`Invalid yColumn format: ${yColumn}. Expected format "Value:n"`);
    }
    const n = parseInt(match[1], 10);

    const customLabel = localStorage.getItem(`custom-line-label-source-${n - 1}`);
    if (customLabel) return customLabel;

    // Prefer a user-entered value; otherwise fall back to the concentration
    // recorded in the file's metadata (shown read-only in the reader).
    const conValueRead = localStorage.getItem(`con-value-read-source-${n - 1}`)
        || getMetaConcentration(AppState.metaData);
    return conValueRead
        ? `${AppState.metaData['Measurement']} at ${conValueRead} ${getMetaConcenUnit(AppState.metaData)} ${unitDisplay(measUnit)}`
        : `${AppState.metaData['Measurement']} ${yColumn} ${unitDisplay(measUnit)}`;
}

function addConReadValueEventListener(XColumnVals, YColumnVals, YColumn, measUnit) {
    for (let i = 0; i < AppState.numSources; i++) {
        // Capture YColumn as it is *now*
        const capturedY = [...YColumn];

        // Get the input element
        const inputElement = document.getElementById(`con-value-read-source-${i}`);
        if (!inputElement) continue;

        // Set initial value from localStorage if not already set
        const storageKey = `con-value-read-source-${i}`;
        const storedValue = localStorage.getItem(storageKey);
        if (storedValue !== null && inputElement.value === '') {
            inputElement.value = storedValue;
        }

        // Attach the change listener
        inputElement.addEventListener("change", function () {
            const value = this.value;
            const storageKey = `con-value-read-source-${i}`;

            // Save to localStorage
            if (value !== '') {
                localStorage.setItem(storageKey, value);
            } else {
                localStorage.removeItem(storageKey);
            }

            // Generate labels and handle change
            const yLabels = capturedY.map(y => getLabel(y, measUnit));
            handleCkboxChange(
                "plot-canvas",
                XColumnVals,
                YColumnVals,
                yLabels,
                measUnit,
                null
            );
        });

        // Also save on blur to catch manual edits that don't trigger change
        inputElement.addEventListener("blur", function () {
            const value = this.value;
            const storageKey = `con-value-read-source-${i}`;

            if (value !== '') {
                localStorage.setItem(storageKey, value);
            } else {
                localStorage.removeItem(storageKey);
            }
        });
    }
}

function calibrateRoutine(allGroups, XColumn, YColumn, rawData) {
    let mixAnalysis = null;
    let XColumnVals, YColumnVals;
    const measUnit = getMetaUnit(AppState.metaData);


    XColumnVals = extractColumnAndConvert(allGroups.allData, XColumn);
    YColumnVals = Array.isArray(YColumn) ? YColumn.map(y => extractColumnAndNormalize(allGroups.allData, y)) : [extractColumnAndNormalize(allGroups.allData, YColumn)];
    if (calDiv.getAttribute('data-value') === "kinetics") {
        mixAnalysis = calibrateKineticsAnalysis(rawData, XColumn, YColumn, "MIXED");
    } else if (calDiv.getAttribute('data-value') === "point") {
        // Replicate standards at the same concentration (e.g. several Turns
        // recorded at one concentration) are averaged so each concentration is
        // weighted once when fitting the standard curve — matching the averaged
        // points + error bars the chart already shows (Rule §2.27).
        const valueRaw = extractColumnAndNormalize(allGroups.allData, YColumn);
        const concRaw = extractColumnAndConvert(allGroups.allData, XColumn);
        const { XColumn: concUniq, YColumn: valueAvg } = averageDuplicates(concRaw, valueRaw);
        const fitConc = [], fitValue = [];
        concUniq.forEach((c, i) => {
            const v = valueAvg[i];
            if (c !== null && !isNaN(c) && v !== null && !isNaN(v)) { fitConc.push(c); fitValue.push(v); }
        });
        mixAnalysis = calculateCoefAndRSquared(fitValue, fitConc, document.getElementById("exp-json-regress-algo").value);
    }

    // Generate chart
    const labels = getLabelsFromYColumn(YColumn, determineMeasurementLabel(AppState.metaData, XColumn, YColumn), measUnit);
    renderCharts(allGroups.allXColumn, allGroups.allYColumn, labels, measUnit);

    if (AppState.currentMeasurementMode === "calibrate" && calDiv.getAttribute('data-value') === "kinetics") {
        // Only show the currently selected metric
        const selectElement = document.getElementById('regressed-quantity');
        const selectedOriginal = selectElement?.selectedOptions?.[0]?.dataset?.original || null; // e.g. "Slope", "maxRate"
        const calParamsOriginal = selectElement
            ? Array.from(selectElement.options).map(option => option.dataset.original)
            : [];
        const selectedIdx = selectedOriginal ? calParamsOriginal.indexOf(selectedOriginal) : -1;

        const dp = selectedOriginal
            ? AppState.calibrationDataPoints?.find(d => d.metric === selectedOriginal)
            : null;
        const yVals = dp?.y || [];
        // Use the metric-matched X (filtered in lockstep with dp.y in
        // preprocessDataCalParams) so a NONE at some concentration drops that
        // row from BOTH axes. Falling back to the global XColumnVals (which is
        // never NONE-filtered) would leave X longer than Y, and Chart.js pairs
        // by index — shifting every point down one concentration.
        const xVals = dp?.x ? dp.x.map(Number) : XColumnVals;
        const analysisForSelected = (selectedIdx >= 0 && Array.isArray(mixAnalysis)) ? mixAnalysis[selectedIdx] : null;

        AppState.chartInstances = {}; // clear old instances
        AppState.myChart = generateChart(
            'plot-canvas',
            xVals,
            [yVals],
            [selectedOriginal || 'Selected Metric'],
            measUnit,
            mixAnalysis
        );
    } else {
        AppState.myChart = generateChart('plot-canvas', XColumnVals, YColumnVals, labels, measUnit, mixAnalysis);
    }
    AppState.lastAnalyses = Array.isArray(mixAnalysis) ? mixAnalysis : [mixAnalysis];

    // Update analysis info display
    const mode = calDiv.getAttribute('data-value');
    let htmlString = getCalibrationAnalysisString(mixAnalysis, document.getElementById("exp-json-regress-algo").value, mode);
    document.getElementById("plot-analysis").innerHTML = htmlString;

    return {
        analysis: mixAnalysis,
        meas: AppState.metaData["Measurement"]
    };
}

function filteredByRangeValue(isFullDisplay, data, XColumn, YColumn) {
    if (AppState.currentMeasurementMode === "calibrate") {
        return data.filter(row => row[XColumn] !== "NONE" && row[YColumn] !== "NONE");
    }
    // Point mode has no display-range control (hidden), so it never clips — the
    // whole series is shown (Turn index or full time-series).
    if (AppState.currentMeasurementMode === "point") {
        return data.filter(row => row[XColumn] !== "NONE" && row[XColumn] != null);
    }
    else {
        const range = getRangeStartEnd(isFullDisplay);
        const timeThresholdStart = range.start * getTimeUnitMultiplier(getTimeUnitValue());
        const timeThresholdEnd = range.end * getTimeUnitMultiplier(getTimeUnitValue());
        return data.filter(row => row[XColumn] >= timeThresholdStart && row[XColumn] <= timeThresholdEnd);
    }
}

function getRangeStartEnd(isFullDisplay) {
    if (isFullDisplay) {
        return { start: 0, end: Number.MAX_VALUE };
    } else {
        return {
            start: getValFloat("range-value-start"),
            end: getValFloat("range-value-end")
        };
    }
}

// New helper function for multiSource result summary
function extractMultiSourceResultSummary(metadata, analyses) {
    const summary = {
        split: true,
        sources: [],
        meas: metadata["Measurement"],
        meas_unit: metadata["Unit"]
    };

    analyses.forEach((analysis, i) => {
        summary.sources.push({
            source: `Value:${i + 1}`,
            maxrate: analysis.maxRate,
            slope: analysis.slope,
            sat: analysis.saturationValue,
            time_to_sat: analysis.timeToSaturation
        });
    });

    return summary;
}

// Modified destroyCharts to handle multiSource charts
function destroyCharts() {
    if (AppState.myChart) {
        AppState.myChart.destroy();
        AppState.myChart = null;
    }
    if (AppState.sourceCharts) {
        AppState.sourceCharts.forEach(chart => {
            if (chart) chart.destroy();
        });
        AppState.sourceCharts = [];
    }
    // Clear all chart instances
    Object.values(AppState.chartInstances).forEach(chart => {
        if (chart) chart.destroy();
    });
    AppState.chartInstances = {};
}

function formatCoefficient(value) {
    return value ? Number(value).toFixed(5) : "--";
}

function createTableRow(coef, rSquared, expectedLength) {
    // Pad coefficients to expected length with null if necessary
    const paddedCoef = coef && coef.length ? coef : Array(expectedLength).fill(null);
    const coefCells = paddedCoef.map(value => `
        <td class="analysis-cell">${formatCoefficient(value)}</td>
    `).join('');
    return `
        <tr>
            ${coefCells}
            <td class="analysis-cell">${formatCoefficient(rSquared)}</td>
        </tr>
    `;
}

function createTable(coef, rSquared, headers) {
    return `
        <table style="border-collapse: collapse;">
            <tr>
                ${headers.map(header => `
                    <td style="font-weight: bold;" class="analysis-cell">${header}</td>
                `).join('')}
                <td style="font-weight: bold;" class="analysis-cell">rSquared</td>
            </tr>
            ${createTableRow(coef, rSquared, headers.length)}
        </table>
    `;
}

function getCalibrationAnalysisString(analysis, fitType, mode) {
    if (!analysis) return '';
    // `mode` is a mode name (kinetics/point) and stays English (Rule §2.22).
    const showText = t('display.see_mode_analysis', 'See {n} analysis').replace('{n}', mode);
    const hideText = t('display.hide_mode_analysis', 'Hide {n} analysis').replace('{n}', mode);

    let headers;
    switch (fitType) {
        case "Michaelis-Menten":
            headers = ['V_max', 'Km'];
            break;
        case "linear":
            headers = ['a', 'b'];
            break;
        default:
            headers = ['a', 'b', 'c'];
            break;
    }

    // Each block needs its own analysisId so the content div id, toggle-button id
    // and localStorage key stay unique — toggleAllAnalyses() finds content divs
    // by the analysis-content- id prefix.
    const generateBlock = (coef, rSquared, analysisId, label = '') => {
        const initDisplay = getAnalysisOpenState(analysisId) ? "block" : "none";
        return `
        <span>
            ${label ? `${label}: ` : ''}
            ${createToggleButton(analysisId, showText, hideText)}
            <div id="analysis-content-${analysisId}" style="max-height: auto; display: ${initDisplay}; overflow: hidden; transition: max-height 0.3s ease; margin-top: 10px; overflow-x: auto;" class="scrollbar-style">
                ${createTable(coef, rSquared, headers)}
            </div>
        </span>
        <br/>
    `;
    };

    if (mode === "kinetics") {
        if (!AppState.quantity_input.quantities) return '';
        return AppState.quantity_input.quantities.map((label, i) => {
            const coef = analysis[i]?.coefficients || null;
            const rSquared = analysis[i]?.rSquared || null;
            return generateBlock(coef, rSquared, `cal-kinetics-analysis-${i}`, label);
        }).join('');
    } else {
        const coef = analysis.coefficients || null;
        const rSquared = analysis.rSquared || null;
        return generateBlock(coef, rSquared, "cal-point-analysis");
    }
}

function preprocessData(data, XColumn) {
    return data
        .filter(row =>
            row[XColumn] !== "NONE" && row[XColumn] !== null
        )
        .sort((a, b) => a[XColumn] - b[XColumn]);
}

function preprocessDataCalParams(data, XColumn, YColumn) {
    if (AppState.quantity_input.quantities && Array.isArray(AppState.quantity_input.quantities) && AppState.quantity_input.quantities.includes(YColumn)) {
        const results = AppState.quantity_input.quantities.map(param => {
            const filteredData = data
                .filter(row => row[XColumn] !== "NONE" && row[param] !== "NONE")
                .sort((a, b) => a[XColumn] - b[XColumn]);
            return { param, data: filteredData };
        });
        return results;
    }
}

// Subtract a column's own minimum from every value (blank removal). Non-numeric
// entries (null, undefined, the "NONE" placeholder, or anything that is not a
// finite number) are excluded from the minimum and emitted as null. This stops a
// single missing/NONE value from poisoning Math.min into NaN — which previously
// turned every value in the column into NaN and made the whole trace disappear.
function normalizeByMin(columnData) {
    const numeric = columnData
        .map(v => (v === null || v === undefined || v === "NONE") ? NaN : Number(v))
        .filter(v => !Number.isNaN(v));
    if (numeric.length === 0) return columnData.map(() => null);
    const min = arrayMin(numeric);
    return columnData.map(value => {
        if (value === null || value === undefined || value === "NONE") return null;
        const n = Number(value);
        return Number.isNaN(n) ? null : n - min;
    });
}

function extractColumnAndNormalize(data, colName) {
    const columnData = data.map(row => row[colName]);
    const normalizeMode = document.getElementById('normalize-mode');
    const shouldNormalize = normalizeMode.style.display !== 'none' && normalizeMode.checked;
    if (!shouldNormalize) return columnData;
    return normalizeByMin(columnData);
}

function extractColumnAndConvert(data, colName, convert = false) {
    const factor = getTimeUnitMultiplier('seconds') / getTimeUnitMultiplier(getTimeUnitValue());
    return data.map(row => {
        return convert ? Number((row[colName] * factor)) : Number(row[colName]);
    });
}

function determineMeasurementLabel(metadata, XColumn, YColumn) {
    if (AppState.currentMeasurementMode === "calibrate") {
        return 'MeasMode' in metadata ? `${YColumn} against ${XColumn}` : 'Correlation';
    } else {
        return 'Measurement' in metadata ? metadata['Measurement'] : 'Measurement';
    }
}

function unitDisplay(unit) {
    return unit !== "NONE" ? `(${unit})` : "";
}

function getAnalysisOpenState(analysisId) {
    const saved = localStorage.getItem(`analysis-open-${analysisId}`);
    if (saved !== null) return saved === 'true';
    return getBtnChecked("open-all-analysis");
}

function toggleAllAnalyses() {
    const isOpen = getBtnChecked("open-all-analysis");

    // Clear all per-analysis localStorage overrides so the global state takes effect
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('analysis-open-')) keysToRemove.push(key);
    }
    keysToRemove.forEach(k => localStorage.removeItem(k));

    // Directly update all analysis content divs and their toggle buttons
    document.querySelectorAll('[id^="analysis-content-"]').forEach(contentDiv => {
        contentDiv.style.display = isOpen ? 'block' : 'none';
        const analysisId = contentDiv.id.slice('analysis-content-'.length);
        const buttonId = analysisId.replace('analysis', 'button');
        const btn = document.getElementById(buttonId);
        if (btn) {
            btn.innerHTML = isOpen ? '-' : '+';
            btn.setAttribute('data-hint', isOpen
                ? t('display.hide_analysis', 'Hide the analysis')
                : t('display.see_analysis', 'See the analysis'));
        }
    });
}

function createToggleButton(analysisId = "plot-analysis", showText = null, hideText = null) {
    showText = showText != null ? showText : t('display.see_analysis', 'See the analysis');
    hideText = hideText != null ? hideText : t('display.hide_analysis', 'Hide the analysis');
    const buttonId = analysisId.replace("analysis", "button");
    const isOpen = getAnalysisOpenState(analysisId);
    const initialSymbol = isOpen ? '-' : '+';
    const initialTooltipText = isOpen ? hideText : showText;
    const jsShowText = escapeInlineHandlerText(showText);
    const jsHideText = escapeInlineHandlerText(hideText);
    return `
    <div style="position: relative; display: inline-block;">
        <button
            id="${buttonId}"
            data-hint="${escapeAttrText(initialTooltipText)}"
            onclick="
            let contentDiv = this.parentElement.nextElementSibling;
            this.innerHTML = this.innerHTML === '+' ? '-' : '+';
            this.setAttribute('data-hint', this.innerHTML === '-' ? '${jsHideText}' : '${jsShowText}');
            localStorage.setItem('analysis-open-${analysisId}', this.innerHTML === '-' ? 'true' : 'false');
            if (this.innerHTML === '-') {
                contentDiv.style.display = 'block';
            } else {
                contentDiv.style.display = 'none';
            }
        " style="cursor: pointer; background: #ccc; color: #000; border: none; font-weight: bold; padding: 0; margin: 0; width: 20px; height: 20px; border-radius: 50%; text-align: center; line-height: 20px; font-size: 16px;">${initialSymbol}</button>
    </div>
    `;
}

function buildKineticsTableHtml(analysisInfo, unitDisp, timeUnit) {
    if (!analysisInfo) return '';
    unitDisp = _escHtml(unitDisp);  // the file's Unit metadata — untrusted (Rule §2.39)
    const displaySat = (!isNaN(analysisInfo.saturationValue)) ? analysisInfo.saturationValue : "--";
    const displayTimeSat = (!isNaN(analysisInfo.timeToSaturation)) ? analysisInfo.timeToSaturation : "--";
    return `
        <table style="border-collapse: collapse;">
            <tr>
                <td style="font-weight: bold;" class="analysis-cell">Slope</td>
                <td style="font-weight: bold;" class="analysis-cell">${t('display.th.linear_start', 'Linear start')}</td>
                <td style="font-weight: bold;" class="analysis-cell">${t('display.th.linear_end', 'Linear end')}</td>
                <td style="font-weight: bold;" class="analysis-cell">maxRate</td>
                <td style="font-weight: bold;" class="analysis-cell">maxRateStart</td>
                <td style="font-weight: bold;" class="analysis-cell">maxRateEnd</td>
                <td style="font-weight: bold;" class="analysis-cell">${t('display.th.saturation', 'Saturation')}</td>
                <td style="font-weight: bold;" class="analysis-cell">${t('display.th.time_to_saturation', 'Reacting Time taken to Saturation')}</td>
            </tr>
            <tr>
                <td class="analysis-cell">${analysisInfo.slope}${unitDisp}/${timeUnit}</td>
                <td class="analysis-cell">${analysisInfo.linearStart} ${timeUnit}</td>
                <td class="analysis-cell">${analysisInfo.linearEnd} ${timeUnit}</td>
                <td class="analysis-cell">${analysisInfo.maxRate}${unitDisp}/${timeUnit}</td>
                <td class="analysis-cell">${analysisInfo.maxRateStart} ${timeUnit}</td>
                <td class="analysis-cell">${analysisInfo.maxRateEnd} ${timeUnit}</td>
                <td class="analysis-cell">${displaySat}${unitDisp}</td>
                <td class="analysis-cell">${displayTimeSat} ${timeUnit}</td>
            </tr>
        </table>`;
}

function formatAnalysisHtml(analysisInfo, color = null, label = '', analysisId = "plot-analysis") {
    if (!analysisInfo) return '';
    // Point mode reads a single value at a point — the kinetics slope / maxRate /
    // saturation analysis does not apply, so no analysis table is shown.
    if (AppState.currentMeasurementMode === 'point') return '';
    const unitDisp = getMetaUnit(AppState.metaData) !== "NONE" ? getMetaUnit(AppState.metaData) : '';
    const timeUnit = getTimeUnitValue().slice(0, -1);
    const initDisplay = getAnalysisOpenState(analysisId) ? "block" : "none";
    const html = `<span ${color ? `style="color: ${color};"` : ''}>
        ${label ? `${label}: ` : ''}
        ${createToggleButton(analysisId = analysisId)}
        <div id="analysis-content-${analysisId}" style="display: ${initDisplay}; overflow: hidden; transition: max-height 0.3s ease; margin-top: 10px; overflow-x: auto; scrollbar-width:thin;" class="scrollbar-style">
            ${buildKineticsTableHtml(analysisInfo, unitDisp, timeUnit)}
        </div>
    </span>`;
    return html;
}

function calibrateKineticsAnalysis(data, XColumn, YColumn) {
    const dataMap = preprocessDataCalParams(data, XColumn, YColumn);
    const regressAlgo = document.getElementById("exp-json-regress-algo").value;
    if (dataMap) {
        AppState.calibrationDataPoints = [];
        const results = dataMap.map(({ param, data }) => {
            const xValues = data.map(row => row[XColumn]);
            const yValues = data.map(row => row[param]);

            // Store for report generation
            AppState.calibrationDataPoints.push({
                metric: param,
                x: xValues,
                y: yValues
            });

            const result = calculateCoefAndRSquared(yValues, xValues, regressAlgo);
            return result;
        });
        return results;
    }
    const filteredData = data
        .filter(row => row[XColumn] !== "NONE" && row[YColumn] !== "NONE")
        .sort((a, b) => a[XColumn] - b[XColumn]);
    const xValues = filteredData.map(row => row[XColumn]);
    const yValues = filteredData.map(row => row[YColumn]);
    const result = calculateCoefAndRSquared(yValues, xValues, regressAlgo);
    return result;
}

function getRegressionData(xMax, xMin, analysisArray, numDiv = 100) {
    let regressionData = [];
    let analysis = null;
    if (calDiv.getAttribute('data-value') === "kinetics") {
        const selectElement = document.getElementById('regressed-quantity');
        const calParams = Array.from(selectElement.options).map(option => option.value);
        const currQuantity = selectElement.value;
        analysis = analysisArray[calParams.indexOf(currQuantity)];
    } else
        analysis = analysisArray;

    if (AppState.currentMeasurementMode === "calibrate" && analysis && analysis.coefficients && numDiv > 0) {
        const step = (xMax - xMin) / (numDiv - 1);
        const regressAlgo = document.getElementById("exp-json-regress-algo").value;

        for (let i = 0; i < numDiv; i++) {
            const x = xMin + i * step;
            let y = 0;

            switch (regressAlgo) {
                case "linear": {
                    const [a, b] = analysis.coefficients;
                    y = a !== 0 ? (x - b) / a : 0;
                    break;
                }
                case "polynomial": {
                    const [c_2, c_1, c_0] = analysis.coefficients;
                    if (c_2 === 0) {
                        y = c_1 !== 0 ? (x - c_0) / c_1 : 0;
                    } else {
                        const discriminant = c_1 * c_1 - 4 * c_2 * (c_0 - x);
                        if (discriminant >= 0) {
                            y = (-c_1 + Math.sqrt(discriminant)) / (2 * c_2);
                        } else {
                            y = 0;
                        }
                    }
                    break;
                }
                case "logarithmic": {
                    const [a, b, c] = analysis.coefficients;
                    y = a !== 0 ? Math.exp((x - c) / a) - b : 0;
                    break;
                }
                case "exponential": {
                    const [a, b, c] = analysis.coefficients;
                    y = (a !== 0 && x > c && b !== 0) ? Math.log((x - c) / a) / b : 0;
                    break;
                }
                case "Michaelis-Menten": {
                    const [Vmax, Km] = analysis.coefficients;
                    y = (Vmax * x) / (Km + x);
                    break;
                }
                default:
                    y = 0;
            }
            regressionData.push({ x, y });
        }
    }
    return regressionData;
}

function findYDimension(allYValues, labels) {
    // Custom vertical-axis scale (App Settings → Data Display). When the user
    // pins the axis to a fixed [min, max] range, honour it verbatim regardless
    // of the data — overriding all auto-fit logic below. Guarded so a bad/legacy
    // config (missing numbers, min ≥ max) silently falls back to Auto.
    const settings = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS) ? USER_SETTINGS : {};
    if (settings.y_axis_scale_mode === 'custom') {
        const cMin = Number(settings.y_axis_custom_min);
        const cMax = Number(settings.y_axis_custom_max);
        if (isFinite(cMin) && isFinite(cMax) && cMax > cMin) {
            return {
                yMin: cMin,
                yMax: cMax,
                yStepSize: Number((cMax - cMin) / 10).toFixed(3) || 0.1
            };
        }
    }

    const validYValues = allYValues.filter(y => y !== null && y !== "NONE" && !isNaN(y));
    const isSinglePoint = validYValues.length === 1;
    // Check if all Y values across all datasets are equal
    const allYEqual = validYValues.length > 0 && validYValues.every(y => y === validYValues[0]);
    let yMin, yMax, yStepSize;

    if (allYEqual) {
        // Case: All Y values are equal
        const yValue = validYValues[0];
        if (yValue === 0) {
            // If Y value is 0, set a small range around 0
            yMin = -0.1;
            yMax = 0.1;
            yStepSize = 0.02; // Small step size for zero case
        } else {
            // For non-zero equal Y values, set range ±10% of the value
            yMin = yValue * 0.9;
            yMax = yValue * 1.1;
            yStepSize = Number((yMax - yMin) / 10).toFixed(3) || 0.01;
        }
    } else {
        // Original logic for non-equal Y values
        if (labels.toLowerCase().includes("absorbance") && getBtnChecked("split-source")) {
            yMin = Math.min(arrayMin(validYValues), 0);
            // Keep 0.6 as a uniform baseline ceiling across split-source charts,
            // but grow it when a source exceeds 0.6 so no points are clipped.
            const dataMax = validYValues.length > 0 ? arrayMax(validYValues) : 0.6;
            yMax = Math.max(0.6, dataMax * 1.05);
        } else {
            yMin = Math.min(arrayMin(validYValues), 0);
            yMax = validYValues.length > 0 ? arrayMax(validYValues) * 1.1 : 1;
        }
        yStepSize = Number((yMax - yMin) / 10).toFixed(3) || 0.1;
    }
    return {
        yMin: yMin,
        yMax: yMax,
        yStepSize: yStepSize
    }
}

function getLabelsFromYColumn(YColumn, measurementLabel, unit) {
    const labels = Array.isArray(YColumn)
        ? YColumn.map(y => `${measurementLabel} ${y} ${unitDisplay(unit)}`)
        : [`${measurementLabel} ${unitDisplay(unit)}`];
    return labels;
}

function getMetaUnit(metadata) {
    return (AppState.currentMeasurementMode === "calibrate") ? metadata['MeasUnit'] : metadata['Unit'];
}

// Resolve the concentration unit to display. Prefers the unit recorded in the
// file metadata (`# ConcenUnit`); falls back to the documented default (ng/µL)
// for legacy files that predate the metadata line. Label only — never converts
// the numbers.
function getMetaConcenUnit(metadata) {
    const fromMeta = metadata && metadata['ConcenUnit'];
    if (fromMeta && String(fromMeta).trim() !== '') return String(fromMeta).trim();
    return 'ng/µL';
}

// Return the file-level Concentration recorded in the CSV metadata
// (the `# Concentration:` line) when it is a real value, otherwise null.
// When present, the concentration is known from the file itself, so the
// reader shows it as static text instead of an editable input box.
function getMetaConcentration(metadata) {
    const raw = metadata && metadata['Concentration'];
    if (raw === undefined || raw === null) return null;
    const v = String(raw).trim();
    if (v === '' || v.toUpperCase() === 'NONE') return null;
    return v;
}

// Clear all concentration values for this session
// Remove every per-source key with this prefix, whatever the source count.
// These run when a new file is selected, while AppState.numSources still holds
// the previous (often reset-to-1) count — looping to it left sources 2..N of
// the next file pre-filled with the last file's concentrations, labels and
// colours, and Export wrote those concentrations.
function _clearLocalByPrefix(prefix) {
    try {
        const doomed = [];
        for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && k.startsWith(prefix)) doomed.push(k);
        }
        doomed.forEach(k => localStorage.removeItem(k));
    } catch (e) { /* storage blocked: nothing to clear */ }
}

function clearConcentrationValues() {
    _clearLocalByPrefix('con-value-read-source-');
}

function clearCustomLabels() {
    _clearLocalByPrefix('custom-line-label-source-');
}

function clearCustomColors() {
    _clearLocalByPrefix('custom-source-color-');
}

// Reset every control inside #data-display-section back to its default value.
// Called whenever a new measurement file is selected so the analysis panel
// starts fresh (checkboxes, dropdowns, number/text inputs, radios) instead of
// carrying over the previous file's choices. Each element is guarded so a
// missing/renamed node never throws mid-selection.
function resetDataDisplayDefaults() {
    const setVal = (id, val) => { const el = $id(id); if (el) el.value = val; };
    const setChecked = (id, state) => { const el = $id(id); if (el) el.checked = state; };
    const selectFirst = (id) => { const el = $id(id); if (el) el.selectedIndex = 0; };
    // Restore a collapsible section + its chevron to a default open/closed state.
    const setCollapsed = (collapseId, chevronId, collapsed) => {
        const c = $id(collapseId); if (c) c.classList.toggle('collapsed', collapsed);
        const v = $id(chevronId); if (v) v.classList.toggle('collapsed-chevron', collapsed);
    };
    // User-configurable defaults (settings modal). Fall back to built-ins when
    // USER_SETTINGS is unavailable.
    const settings = (typeof USER_SETTINGS !== 'undefined' && USER_SETTINGS) ? USER_SETTINGS : {};

    // --- Time range ---
    setVal("range-value-start", 0);
    setVal("range-value-end", 1000);
    const rs = $id("range-value-start"); if (rs) rs.disabled = false;
    const re = $id("range-value-end"); if (re) re.disabled = false;
    selectFirst("time-unit");
    $text("range-value-error", "");

    // --- Quantity / regression selection ---
    document.querySelectorAll(".quantity-checkbox").forEach(cb => cb.checked = true);
    setVal("window-size", settings.default_window_size || 4);
    $text("wd-size-error", "");
    selectFirst("regressed-quantity");
    setVal("regressed-time-point", "");      // "ALL"
    setVal("exp-json-regress-algo", "polynomial");

    // --- Mode toggles (honour the user's configured defaults) ---
    setChecked("split-source", !!settings.default_split_sources);
    setChecked("normalize-mode", !!settings.default_normalize);
    setChecked("open-all-analysis", false);

    // --- Export analysis for calibration ---
    // Re-tick every export-source checkbox (default = all sources, like old "ALL").
    document.querySelectorAll('#exp-source-checkboxes input[type="checkbox"]')
        .forEach(cb => { cb.checked = true; });
    if (typeof updateExpSourceSummary === 'function') updateExpSourceSummary();
    setVal("exp-json-time-value", "");
    // The reference-point unit follows #time-unit (reset to its first option
    // above); keep its label and the tracked unit in sync.
    if (typeof prevExpTimeUnit !== 'undefined') prevExpTimeUnit = getExpTimeUnit();
    if (typeof refreshExpTimeUnitLabel === 'function') refreshExpTimeUnitLabel();
    $text("est-val-error", "");
    $text("est-val-exp", "");
    setChecked("same-dir-as-data", true);
    const subfolderRow = $id("exp-subfolder-row");
    if (subfolderRow) subfolderRow.style.display = "none";
    selectFirst("exp-subfolder-select");
    AppState.exportPath = AppState.currentDirectory || DATA_ROOT;
    setVal("save-file", "");
    $text("save-file-error", "");

    // --- Export coefficients for standard curve ---
    setChecked("json-mode-new", true);
    setChecked("json-mode-overwrite", false);
    const jsonNewRow = $id("json-new-row");
    if (jsonNewRow) jsonNewRow.style.display = "block";
    const jsonOverwriteRow = $id("json-overwrite-row");
    if (jsonOverwriteRow) jsonOverwriteRow.style.display = "none";
    setVal("save-json-file", "");
    $text("save-json-file-error", "");
    setVal("json-overwrite-select", "");
    setVal("threshold-value", 0);

    // --- Report ---
    setChecked("report-mode-existing", true);
    setChecked("report-mode-new", false);
    const reportExistingRow = $id("report-existing-row");
    if (reportExistingRow) reportExistingRow.style.display = "flex";
    const reportNewRow = $id("report-new-row");
    if (reportNewRow) reportNewRow.style.display = "none";
    setVal("report-subject-select", "");
    setVal("report-subject-name", "");

    // --- Collapsible sub-sections back to their default open/closed state ---
    // Range & "Export analysis" default to collapsed unless the user opted to
    // have them expanded (settings modal). "Export coefficients" is always
    // collapsed; "Report" is always expanded.
    setCollapsed("range-collapse", "range-chevron", !settings.range_expanded_default);
    setCollapsed("export-analysis-collapse", "export-analysis-chevron", !settings.export_expanded_default);
    setCollapsed("export-coef-collapse", "export-coef-chevron", true);
    setCollapsed("report-collapse", "report-chevron", false);
}

// The concentration-read inputs carry their canvas / source / unit in data
// attributes (the unit comes from the CSV), read by one delegated listener —
// never interpolated into an inline handler (Rule.md §2.39).
document.addEventListener('change', (e) => {
    const inp = e.target.closest ? e.target.closest('input[data-con-read-canvas]') : null;
    if (!inp) return;
    handleConValueReadChange(inp.getAttribute('data-con-read-canvas'),
        Number(inp.getAttribute('data-con-read-index')), inp.getAttribute('data-con-read-unit'));
});
