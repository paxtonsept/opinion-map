// State page: the map for one state with a choice of period, a sortable table of every area at the
// selected level, and a details view with each area's estimates over time for all questions.

/* global bootstrap */

import { DATA_FALLBACK_BASE, PERIODS, areaName, geotypeById, geotypesForState, periodLabel, stateByFips, tableUrl } from './config.js';
import { drawTrendChart } from './chart.js';
import { parseCsv } from './csv.js';
import { cdnRefusedRecently, rememberCdnRefusal } from './cdn.js';
import { createOpinionMap } from './map.js';
import { TOPICS, coversPeriod, periodsOf, questionById } from './questions.js';
import { answerWords, cellColors, describeClass, displayValue, formatEstimate } from './scale.js';
import { buildQuestionPicker, initLevelButtons, initSkipLink, readParams, renderMapLegend, updateFeedbackLink, viewFromParams, writeParams } from './ui.js';

const state = stateByFips(document.body.dataset.stateFips);
const levels = geotypesForState(state);
const params = readParams();
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// ---- controls -------------------------------------------------------------------------------------

const picker = buildQuestionPicker(document.getElementById('questions'), { onChange: onSelectionChange, showPeriods: true });
const levelButtons = initLevelButtons(document.getElementById('geotype'), { onChange: onSelectionChange });
const yearInput = document.getElementById('year');
const yearReadout = document.getElementById('year-readout');
const yearStops = [...document.querySelectorAll('.tv-period-stop')];
const filterToggle = document.getElementById('arealisting-filtertomap-toggle');

if (PERIODS.includes(Number(params.get('year')))) yearInput.value = params.get('year');
if (params.get('questioncode')) picker.set(params.get('questioncode'), yearInput.value);
if (params.get('geotype') && levels.some((level) => level.id === params.get('geotype'))) levelButtons.set(params.get('geotype'));
if (params.get('filtertomap') === 'true') filterToggle.checked = true;
let pendingDetailsFips = params.get('selected_fips');

const selection = () => ({
    question: questionById(picker.get()),
    level: geotypeById(levelButtons.get()),
    period: Number(yearInput.value),
});

yearInput.addEventListener('input', onSelectionChange);
yearStops.forEach((stop) => stop.addEventListener('click', () => { yearInput.value = stop.dataset.year; onSelectionChange(); }));
filterToggle.addEventListener('change', () => { renderTable(); saveState(); });

// ---- map --------------------------------------------------------------------------------------------

const opinionMap = createOpinionMap({
    container: 'map',
    levels,
    state,
    getSelection: selection,
    // tooltips quote the same margin of error as the table, once the table has arrived
    marginFor(fips, question, period) {
        const entry = tables.get(selection().level.id);
        const row = entry && entry.byFips ? entry.byFips.get(fips) : null;
        return row ? estimateOf(row, question, period)?.margin ?? null : null;
    },
});
const map = opinionMap.map;
const startView = viewFromParams(params);
if (startView) map.jumpTo(startView);
if (params.get('o')) opinionMap.setOpacity(params.get('o'));
if (params.get('dots') === '0') opinionMap.setDots(false);

opinionMap.onChange((what) => {
    if (what === 'dots' || what === 'ready') renderLegend();
    if (what === 'move' && filterToggle.checked) renderTable();
    saveState();   // also once the map is ready, so the address holds the full view from the start
});

function renderLegend() {
    const { question, level } = selection();
    renderMapLegend(document.getElementById('map-legend'), question, level, opinionMap, { periodText: periodLabel(selection().period) });
}

/**
 * The periods that have estimates for a question at the current level: read from the table itself
 * once it has arrived (so new data shows up without a rebuild), from the build-time manifest before.
 */
function periodsWithData(question, level) {
    const entry = tables.get(level.id);
    if (entry && entry.rows && entry.rows.length) return PERIODS.filter((year) => entry.rows.some((row) => estimateOf(row, question, year) !== null));
    return periodsOf(question);
}

function renderPeriod() {
    const { question, level, period } = selection();
    const available = periodsWithData(question, level);
    yearStops.forEach((stop) => {
        const year = Number(stop.dataset.year);
        stop.classList.toggle('is-selected', year === period);
        stop.classList.toggle('is-empty', !available.includes(year));
    });
    yearInput.setAttribute('aria-valuetext', periodLabel(period));
    yearReadout.replaceChildren();
    if (available.includes(period)) {
        yearReadout.append(`Showing public opinion data from ${periodLabel(period)}${level.districtVintage ? ` for ${level.districtVintage}` : ''}`);
    } else {
        const warning = document.createElement('span');
        warning.className = 'tv-period-warning';
        warning.textContent = `This question has no estimates for ${periodLabel(period)}. `;
        const asked = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' }).format(available.map(periodLabel));
        yearReadout.append(warning, available.length ? `It was asked in ${asked}.` : 'No estimates have been published for it yet.');
    }
}

// ---- data tables -------------------------------------------------------------------------------------

const tables = new Map();   // level id -> { rows } | { error } | { loading: Promise }
function loadTable(levelId) {
    const cached = tables.get(levelId);
    if (cached) return cached.loading || Promise.resolve(cached);
    const download = (base) => fetch(tableUrl(state.fips, levelId, base)).then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.text(); });
    const memory = `table:${state.fips}-${levelId}`;
    const loading = (cdnRefusedRecently(memory)
        ? download(DATA_FALLBACK_BASE).catch(() => download())
        : download().catch(() => { rememberCdnRefusal(memory); return download(DATA_FALLBACK_BASE); }))   // the CDN refused; read the same file from the storage bucket
        .then((text) => {
            const rows = parseCsv(text).filter((row) => row.fips);
            for (const row of rows) {
                row.label = areaName(levelId, row.name);
                const [west, east] = [Number(row.bbox_w), Number(row.bbox_e)];
                // A few Alaskan areas cross the 180th meridian; their box then spans the whole globe.
                // Use the state's own east-west extent for them instead.
                row.bbox = east - west > 180
                    ? [[state.bbox[0][0], Number(row.bbox_s)], [state.bbox[1][0], Number(row.bbox_n)]]
                    : [[west, Number(row.bbox_s)], [east, Number(row.bbox_n)]];
            }
            const entry = { rows, byFips: new Map(rows.map((row) => [row.fips, row])) };
            tables.set(levelId, entry);
            return entry;
        })
        .catch((error) => {
            const entry = { rows: [], error: error.message };
            tables.set(levelId, entry);
            return entry;
        });
    tables.set(levelId, { loading });
    return loading;
}

/** One area's estimate for a question and period, adjusted for display. */
function estimateOf(row, question, year) {
    if (!coversPeriod(question, year)) return null;   // this entry is limited to other periods
    const prefix = `${year}-${question.code}`;
    const value = displayValue(row[`${prefix}-estimate`], question);
    if (value === null) return null;
    const margin = row[`${prefix}-estimate_se`] === '' || row[`${prefix}-estimate_se`] === undefined ? null : Number(row[`${prefix}-estimate_se`]);
    let lower = displayValue(row[`${prefix}-estimate_lower`], question);
    let upper = displayValue(row[`${prefix}-estimate_upper`], question);
    if (lower !== null && upper !== null && lower > upper) [lower, upper] = [upper, lower];   // flipped questions swap ends
    // Use the published bounds only when they make sense. In the ZIP Code tables those two columns
    // do not hold bounds at all (they are small numbers unrelated to the estimate).
    const usable = lower !== null && upper !== null && lower <= value && value <= upper;
    if (!usable) { lower = margin === null ? value : Math.max(0, value - margin); upper = margin === null ? value : Math.min(100, value + margin); }
    return { value, margin, lower, upper };
}

// ---- table ---------------------------------------------------------------------------------------------

const tableElement = document.getElementById('arealisting');
const tableBody = tableElement.querySelector('tbody');
const countElement = document.getElementById('arealisting-count');
const sort = { key: 'name', direction: 'ascending' };

const ICON_MAP = '<svg class="tv-icon" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 1a4.5 4.5 0 0 0-4.5 4.5C3.5 8.6 8 14 8 14s4.500-5.400 4.500-8.500A4.500 4.500 0 0 0 8 1Zm0 6.200a1.700 1.700 0 1 1 0-3.400 1.700 1.700 0 0 1 0 3.400ZM2 14h12v1.500H2z"/></svg>';
const ICON_CHART = '<svg class="tv-icon" viewBox="0 0 16 16" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M1.500 2v12.500H15M4 11l3-4 2.500 2L13.500 4"/></svg>';

tableElement.querySelectorAll('.tv-sort').forEach((button) => {
    button.addEventListener('click', () => {
        const key = button.dataset.sort;
        if (sort.key === key) sort.direction = sort.direction === 'ascending' ? 'descending' : 'ascending';
        else { sort.key = key; sort.direction = key === 'name' ? 'ascending' : 'descending'; }
        renderTable();
    });
});

tableBody.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const { level } = selection();
    const entry = tables.get(level.id);
    const row = entry && entry.rows && entry.rows.find((candidate) => candidate.fips === button.closest('tr').dataset.areaFips);
    if (!row) return;
    if (button.dataset.action === 'zoom') {
        document.getElementById('map').scrollIntoView({ block: 'start' });
        opinionMap.fitTo(row.bbox);
    } else {
        showDetails(row);
    }
});

function visibleRows(rows) {
    if (!filterToggle.checked) return rows;
    const bounds = map.getBounds();
    const [west, south, east, north] = [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()];
    return rows.filter((row) => !(row.bbox[1][0] < west || row.bbox[0][0] > east || row.bbox[1][1] < south || row.bbox[0][1] > north));
}

function renderTable() {
    const { question, level } = selection();
    const entry = tables.get(level.id);
    // Redrawing replaces the rows; if a row button had focus, put it back on the same button.
    const focused = tableBody.contains(document.activeElement) ? document.activeElement.closest('button[data-action]') : null;
    const refocus = focused ? { fips: focused.closest('tr').dataset.areaFips, action: focused.dataset.action } : null;
    const words = answerWords(question);
    tableElement.querySelectorAll('.tv-sort-answer').forEach((span) => { span.textContent = words.support; });
    tableElement.querySelectorAll('thead th').forEach((th) => {
        const key = th.querySelector('.tv-sort').dataset.sort;
        th.setAttribute('aria-sort', key === sort.key ? sort.direction : 'none');
    });
    document.getElementById('arealisting-caption').textContent = `${words.support} for: ${question.text} By ${level.singular}, ${state.name}.`;

    if (!entry || entry.loading) {
        countElement.textContent = `Loading ${level.plural}…`;
        tableBody.replaceChildren();
        return;
    }
    if (entry.error) {
        countElement.textContent = `The table for ${level.plural} could not be loaded (${entry.error}).`;
        tableBody.replaceChildren();
        return;
    }

    const shown = visibleRows(entry.rows).slice();
    const flip = sort.direction === 'ascending' ? 1 : -1;
    if (sort.key === 'name') {
        shown.sort((a, b) => flip * collator.compare(a.label, b.label));
    } else {
        const valueOf = (row) => estimateOf(row, question, sort.key)?.value ?? null;
        shown.sort((a, b) => {
            const va = valueOf(a);
            const vb = valueOf(b);
            if (va === null && vb === null) return collator.compare(a.label, b.label);
            if (va === null) return 1;      // areas without an estimate always go last
            if (vb === null) return -1;
            return flip * (va - vb) || collator.compare(a.label, b.label);
        });
    }

    countElement.textContent = filterToggle.checked
        ? `Showing ${shown.length.toLocaleString()} of ${entry.rows.length.toLocaleString()} ${level.plural} (those in the map view)`
        : `Showing ${shown.length.toLocaleString()} ${shown.length === 1 ? level.singular : level.plural}`;

    const fragment = document.createDocumentFragment();
    for (const row of shown) {
        const tr = document.createElement('tr');
        tr.dataset.areaFips = row.fips;
        const th = document.createElement('th');
        th.scope = 'row';
        th.className = 'text-nowrap';
        th.append(row.label);
        for (const [action, icon, title] of [['zoom', ICON_MAP, 'Zoom the map to this area'], ['details', ICON_CHART, 'See this area over time, for every question']]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tv-row-button';
            button.dataset.action = action;
            button.title = title;
            button.setAttribute('aria-label', `${title}: ${row.label}`);
            button.innerHTML = icon;
            th.append(button);
        }
        tr.append(th);
        for (const year of PERIODS) {
            const td = document.createElement('td');
            td.className = 'text-end tv-value';
            const estimate = estimateOf(row, question, year);
            if (estimate) {
                const colors = cellColors(estimate.value, question);
                td.classList.add('tv-cell-filled');
                td.style.backgroundColor = colors.background;
                td.style.color = colors.text;
                td.title = describeClass(estimate.value, question);
                td.textContent = formatEstimate(estimate.value, estimate.margin);
            } else {
                td.textContent = '–';
            }
            tr.append(td);
        }
        fragment.append(tr);
    }
    tableBody.replaceChildren(fragment);
    if (refocus) {
        const again = tableBody.querySelector(`tr[data-area-fips="${CSS.escape(refocus.fips)}"] button[data-action="${refocus.action}"]`);
        if (again) again.focus({ preventScroll: true });
    }

    if (pendingDetailsFips) {
        const row = entry.rows.find((candidate) => candidate.fips === pendingDetailsFips);
        pendingDetailsFips = null;
        if (row) showDetails(row);
    }
}

// ---- details view ---------------------------------------------------------------------------------------

const detailsElement = document.getElementById('area-details-modal');
const detailsBody = document.getElementById('area-details-body');
let detailsFips = null;
let detailsOpener = null;   // { fips } of the row whose button opened the dialog, to return focus to
detailsElement.addEventListener('hidden.bs.modal', () => {
    const opener = detailsOpener;
    detailsFips = null;
    detailsOpener = null;
    detailsBody.querySelectorAll('.tv-chart').forEach((chart) => chart._tvChartObserver?.disconnect());
    detailsBody.replaceChildren();
    saveState();
    // Bootstrap returns focus only for dialogs opened by a data attribute; do it here.
    if (opener) {
        const button = tableBody.querySelector(`tr[data-area-fips="${CSS.escape(opener.fips)}"] button[data-action="details"]`);
        if (button) {
            button.focus();
        } else {
            // the row is gone (another level is shown now): put focus on the table rather than lose it
            tableElement.setAttribute('tabindex', '-1');
            tableElement.focus({ preventScroll: true });
        }
    }
});

function showDetails(row) {
    detailsOpener = { fips: row.fips };
    document.getElementById('area-details-modal-title').textContent = `${row.label}, ${state.name}`;
    const fragment = document.createDocumentFragment();
    const intro = document.createElement('p');
    intro.textContent = 'Each chart shows the estimate for one question in every period in which it was asked. Each shaded bar spans the margin of error, with the estimate marked across it; the shading follows the map colours.';
    fragment.append(intro);
    for (const topic of TOPICS) {
        const section = document.createElement('section');
        section.className = 'tv-details-topic';
        const heading = document.createElement('h3');
        heading.textContent = topic.title;
        section.append(heading);
        for (const question of topic.questions) {
            const block = document.createElement('div');
            block.className = 'tv-details-question';
            const title = document.createElement('p');
            title.textContent = question.text;
            block.append(title);
            const words = answerWords(question);
            const points = PERIODS.map((year) => {
                const estimate = estimateOf(row, question, year);
                return estimate
                    ? { label: periodLabel(year), ...estimate, readout: `${words.support}, ${periodLabel(year)}: ${formatEstimate(estimate.value, estimate.margin)}` }
                    : { label: periodLabel(year), value: null };
            });
            const withData = points.filter((point) => point.value !== null);
            if (withData.length === 0) {
                const empty = document.createElement('p');
                empty.className = 'tv-details-empty';
                empty.textContent = 'No estimates for this area.';
                block.append(empty);
            } else {
                const chart = document.createElement('div');
                block.append(chart);
                drawTrendChart(chart, {
                    points,
                    question,
                    axisTitle: `% who ${words.supportVerb}`,
                    summary: `${words.support} in ${row.label}: ${withData.map((point) => `${point.label} ${formatEstimate(point.value, point.margin)}`).join('; ')}.`,
                });
            }
            section.append(block);
        }
        fragment.append(section);
    }
    detailsBody.replaceChildren(fragment);
    detailsFips = row.fips;
    bootstrap.Modal.getOrCreateInstance(detailsElement).show();
    saveState();
}

// ---- keeping everything in step ---------------------------------------------------------------------------

function saveState() {
    const center = map.getCenter();
    writeParams({
        questioncode: picker.get(),
        geotype: levelButtons.get(),
        year: yearInput.value,
        z: map.getZoom().toFixed(3),
        y: center.lat.toFixed(5),
        x: center.lng.toFixed(5),
        o: opinionMap.getOpacity(),
        dots: opinionMap.getDots() ? undefined : 0,
        selected_fips: detailsFips || pendingDetailsFips || undefined,   // pending: waits for its table
        filtertomap: filterToggle.checked ? 'true' : undefined,
    });
}

/** The address was edited (or Back/Forward moved between addresses): show what it now says. */
function applyAddress() {
    const next = readParams();
    if ([...next.keys()].length === 0) { saveState(); return; }   // a bare "#": keep the view, rewrite the address
    if (PERIODS.includes(Number(next.get('year')))) yearInput.value = next.get('year');
    if (next.get('questioncode')) {
        const before = picker.get();
        picker.set(next.get('questioncode'), yearInput.value);
        if (picker.get() !== before) picker.scrollToSelected();
    }
    if (next.get('geotype') && levels.some((level) => level.id === next.get('geotype'))) levelButtons.set(next.get('geotype'));
    filterToggle.checked = next.get('filtertomap') === 'true';
    const view = viewFromParams(next);
    if (view) map.jumpTo(view);
    if (next.get('o')) opinionMap.setOpacity(next.get('o'));
    const dots = next.get('dots') !== '0';
    if (dots !== opinionMap.getDots()) opinionMap.setDots(dots);
    const fips = next.get('selected_fips');
    if (fips && fips !== detailsFips) pendingDetailsFips = fips;   // opened as soon as its table is there
    onSelectionChange();
    // closed after the table is redrawn, so focus can return to the row's button in the new table
    if (!fips && detailsFips) bootstrap.Modal.getOrCreateInstance(detailsElement).hide();
}
window.addEventListener('hashchange', applyAddress);

function onSelectionChange() {
    const { level } = selection();
    opinionMap.refresh();
    renderLegend();
    renderPeriod();
    renderTable();
    loadTable(level.id).then(() => { if (selection().level.id === level.id) { renderPeriod(); renderTable(); } });
    saveState();
}

renderLegend();
renderPeriod();
renderTable();
loadTable(selection().level.id).then(() => { renderPeriod(); renderTable(); });
updateFeedbackLink();
initSkipLink();
picker.scrollToSelected();

// handy when inspecting the page from the browser console
window.trueviews = { opinionMap, map, selection, tables };
