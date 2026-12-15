// National page: one map of the most recent estimate for the chosen question and level, and a table
// of every state's estimate for the same question.

import { GEOTYPES, STATES, geotypeById, periodLabel } from './config.js';
import { createOpinionMap, loadStateRows } from './map.js';
import { latestPeriodOf, questionById } from './questions.js';
import { answerWords, cellColors, describeClass, displayValue, formatEstimate } from './scale.js';
import { buildQuestionPicker, initLevelButtons, initSkipLink, readParams, renderMapLegend, updateFeedbackLink, viewFromParams, writeParams } from './ui.js';

const params = readParams();

const picker = buildQuestionPicker(document.getElementById('questions'), { onChange: onSelectionChange });
const levelButtons = initLevelButtons(document.getElementById('geotype'), { onChange: onSelectionChange });
if (params.get('questioncode')) picker.set(params.get('questioncode'));
if (params.get('geotype')) levelButtons.set(params.get('geotype'));

// The national page always shows each question's most recent period. For ordinary questions that is
// whatever the live data marks as "latest"; an entry limited to certain periods names its own.
const selection = () => {
    const question = questionById(picker.get());
    const period = question.periods ? (latestPeriodOf(question) ?? Math.max(...question.periods)) : 'latest';
    return { question, level: geotypeById(levelButtons.get()), period };
};

const opinionMap = createOpinionMap({
    container: 'map',
    levels: GEOTYPES,
    state: null,
    getSelection: selection,
});
const map = opinionMap.map;

const startView = viewFromParams(params);
if (startView) map.jumpTo(startView);
if (params.get('o')) opinionMap.setOpacity(params.get('o'));
if (params.get('dots') === '0') opinionMap.setDots(false);

/**
 * The period the map shows, named by its last year. For "latest" that is read from the data itself
 * (the states' latest-…-year) once the state rows have loaded, and from the build-time manifest before.
 */
function shownYear() {
    const { question, period } = selection();
    if (period !== 'latest') return period;
    if (stateRows) {
        const counts = new Map();
        for (const row of stateRows.values()) {
            const year = Number(row[`latest-${question.code}-year`]);
            if (year) counts.set(year, (counts.get(year) || 0) + 1);
        }
        if (counts.size) return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    }
    return latestPeriodOf(question);
}

/** The period shown, as text ("2021–2024"), for the captions. */
function periodText() {
    const year = shownYear();
    return year ? periodLabel(year) : '';
}

function renderLegend() {
    const { question, level } = selection();
    renderMapLegend(document.getElementById('map-legend'), question, level, opinionMap, { periodText: periodText() });
}

// ---- table of state estimates ---------------------------------------------------------------------

let stateRows = null;
const stateTable = document.getElementById('state-table');
const stateTableBody = stateTable.querySelector('tbody');
const stateTableStatus = document.getElementById('state-table-status');

function renderStateTable() {
    const { question, period } = selection();
    const words = answerWords(question);
    stateTable.querySelector('.tv-sort-answer').textContent = words.support;
    document.getElementById('state-table-caption').textContent = `${words.support}: ${question.text} By state, ${periodText()}.`;
    if (!stateRows) return;
    const prefix = `${period}-${question.code}`;
    const year = shownYear();
    const linkHash = `#questioncode=${encodeURIComponent(question.id || question.code)}${year ? `&year=${year}` : ''}`;
    const fragment = document.createDocumentFragment();
    let shown = 0;
    for (const state of STATES) {
        const row = stateRows.get(state.fips);
        const value = row ? displayValue(row[`${prefix}-estimate`], question) : null;
        const standardError = row ? row[`${prefix}-estimate_se`] : null;
        const tr = document.createElement('tr');
        const th = document.createElement('th');
        th.scope = 'row';
        const link = document.createElement('a');
        link.href = `${state.slug}/${linkHash}`;
        link.textContent = state.name;
        th.append(link);
        const td = document.createElement('td');
        td.className = 'text-end tv-value';
        if (value !== null) {
            const colors = cellColors(value, question);
            td.classList.add('tv-cell-filled');
            td.style.backgroundColor = colors.background;
            td.style.color = colors.text;
            td.title = describeClass(value, question);
            const margin = typeof standardError === 'number' ? Math.max(1, Math.round(1.96 * standardError)) : null;
            td.textContent = formatEstimate(value, margin, { approximate: true });
            shown++;
        } else {
            td.textContent = '–';
        }
        tr.append(th, td);
        fragment.append(tr);
    }
    stateTableBody.replaceChildren(fragment);
    stateTableStatus.textContent = shown ? '' : 'No state estimates for this question.';
}

loadStateRows()
    .then((rows) => { stateRows = new Map(rows.map((row) => [row.fips, row])); renderStateTable(); renderLegend(); })
    .catch((error) => { stateTableStatus.textContent = `The state estimates could not be loaded (${error.message}).`; });

// ---- keeping everything in step ---------------------------------------------------------------------

function saveState() {
    const center = map.getCenter();
    writeParams({
        questioncode: picker.get(),
        geotype: levelButtons.get(),
        z: map.getZoom().toFixed(3),
        y: center.lat.toFixed(5),
        x: center.lng.toFixed(5),
        o: opinionMap.getOpacity(),
        dots: opinionMap.getDots() ? undefined : 0,
    });
}

function onSelectionChange() {
    opinionMap.refresh();
    renderLegend();
    renderStateTable();
    saveState();
}

opinionMap.onChange((what) => {
    if (what === 'dots' || what === 'ready') renderLegend();
    saveState();   // also once the map is ready, so the address holds the full view from the start
});

/** The address was edited (or Back/Forward moved between addresses): show what it now says. */
window.addEventListener('hashchange', () => {
    const next = readParams();
    if ([...next.keys()].length === 0) { saveState(); return; }   // a bare "#": keep the view, rewrite the address
    if (next.get('questioncode')) {
        const before = picker.get();
        picker.set(next.get('questioncode'));
        if (picker.get() !== before) picker.scrollToSelected();
    }
    if (next.get('geotype')) levelButtons.set(next.get('geotype'));
    const view = viewFromParams(next);
    if (view) map.jumpTo(view);
    if (next.get('o')) opinionMap.setOpacity(next.get('o'));
    const dots = next.get('dots') !== '0';
    if (dots !== opinionMap.getDots()) opinionMap.setDots(dots);
    onSelectionChange();
});

renderLegend();
renderStateTable();
updateFeedbackLink();
initSkipLink();
picker.scrollToSelected();

// handy when inspecting the page from the browser console
window.trueviews = { opinionMap, map, selection };
