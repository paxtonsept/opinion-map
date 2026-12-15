// Page furniture shared by the national page and the state pages: the question picker, the level
// buttons, the legend under the map, the address-bar state and the feedback link.

import { SITE, periodLabel } from './config.js';
import { ALL_QUESTIONS, DEFAULT_QUESTION, TOPICS, periodsOf, questionById, questionId } from './questions.js';
import { answerWords, buildLegend } from './scale.js';

const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
};

// ---- question picker ------------------------------------------------------------------------------

/**
 * The question text with its two answers coloured by side: the liberal answer in purple, the
 * conservative one in orange, matching the map.
 */
function questionLabel(question) {
    const words = answerWords(question);
    const label = document.createDocumentFragment();
    const at = question.text.indexOf(words.pair);
    if (at < 0) { label.append(question.text); return label; }
    const [first, second] = words.pair.split(' or ');
    const supportIsLiberal = question.support !== 'conservative';
    label.append(question.text.slice(0, at));
    label.append(el('span', supportIsLiberal ? 'tv-answer-liberal' : 'tv-answer-conservative', first));
    label.append(' or ');
    label.append(el('span', supportIsLiberal ? 'tv-answer-conservative' : 'tv-answer-liberal', second));
    label.append(question.text.slice(at + words.pair.length));
    return label;
}

/**
 * Build the accordion of topics and questions.
 * @param {HTMLElement} container
 * @param {{onChange: (code: string) => void, showPeriods?: boolean}} options
 */
export function buildQuestionPicker(container, { onChange, showPeriods = false }) {
    const accordion = el('div', 'accordion');
    accordion.id = 'questions-accordion';
    const radios = [];

    TOPICS.forEach((topic, index) => {
        const headerId = `questions-tab-${index}`;
        const sectionId = `questions-section-${index}`;
        const expanded = index === 0;
        const item = el('div', 'accordion-item');
        const header = el('h2', 'accordion-header');
        header.id = headerId;
        const button = el('button', `accordion-button${expanded ? '' : ' collapsed'}`, topic.title);
        button.type = 'button';
        button.dataset.bsToggle = 'collapse';
        button.dataset.bsTarget = `#${sectionId}`;
        button.setAttribute('aria-controls', sectionId);
        button.setAttribute('aria-expanded', String(expanded));
        header.append(button);

        const section = el('div', `accordion-collapse collapse${expanded ? ' show' : ''}`);
        section.id = sectionId;
        section.setAttribute('aria-labelledby', headerId);
        section.dataset.bsParent = '#questions-accordion';
        const body = el('div', 'accordion-body');
        const fieldset = el('fieldset');
        fieldset.append(el('legend', 'visually-hidden', `${topic.title} questions`));

        for (const question of topic.questions) {
            const entry = el('div', 'tv-question');
            const check = el('div', 'form-check');
            const input = el('input', 'form-check-input');
            input.type = 'radio';
            // one group per topic keeps arrow-key movement inside the open section; the handler
            // below makes the groups behave as a single choice
            input.name = `question-${index}`;
            input.id = `question-${questionId(question)}`;
            input.value = questionId(question);
            const label = el('label', 'form-check-label');
            label.htmlFor = input.id;
            label.append(questionLabel(question));
            check.append(input, label);
            entry.append(check, buildLegend(question, { compact: true }));
            if (question.note) entry.append(el('p', 'tv-question-note', question.note));
            if (showPeriods) {
                const periods = periodsOf(question);
                const line = el('p', 'tv-question-periods', periods.length ? 'Estimates for ' : 'No estimates yet');
                periods.forEach((year, i) => {
                    if (i) line.append(', ');
                    line.append(el('span', 'text-nowrap', periodLabel(year)));   // never split "2017–2020" across lines
                });
                entry.append(line);
            }
            fieldset.append(entry);
            radios.push(input);
            input.addEventListener('change', () => {
                if (!input.checked) return;
                radios.forEach((other) => { if (other !== input) other.checked = false; });
                onChange(input.value);
            });
        }
        body.append(fieldset);
        section.append(body);
        item.append(header, section);
        accordion.append(item);
    });
    container.replaceChildren(accordion);

    const picker = {
        get() {
            const checked = radios.find((radio) => radio.checked);
            return checked ? checked.value : DEFAULT_QUESTION;
        },
        /** Select a question and open its topic. Unknown ids fall back to the first question. */
        set(id, period) {
            const wanted = questionById(id, period);
            const target = (wanted && radios.find((radio) => radio.value === questionId(wanted))) || radios[0];
            radios.forEach((radio) => { radio.checked = radio === target; });
            const section = target.closest('.accordion-collapse');
            if (section && !section.classList.contains('show')) {
                accordion.querySelectorAll('.accordion-collapse.show').forEach((open) => {
                    open.classList.remove('show');
                    accordion.querySelector(`[data-bs-target="#${open.id}"]`)?.classList.add('collapsed');
                    accordion.querySelector(`[data-bs-target="#${open.id}"]`)?.setAttribute('aria-expanded', 'false');
                });
                section.classList.add('show');
                const button = accordion.querySelector(`[data-bs-target="#${section.id}"]`);
                button?.classList.remove('collapsed');
                button?.setAttribute('aria-expanded', 'true');
            }
            return target.value;
        },
        scrollToSelected() {
            const checked = radios.find((radio) => radio.checked);
            if (!checked) return;
            const entry = checked.closest('.tv-question');
            const top = entry.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
            container.scrollTop = Math.max(0, top - 60);
        },
    };
    picker.set(DEFAULT_QUESTION);
    return picker;
}

// ---- level buttons --------------------------------------------------------------------------------

/**
 * Wire up the row of level buttons (radio inputs styled as buttons, already in the page).
 * @param {HTMLElement} fieldset
 * @param {{onChange: (id: string) => void}} options
 */
export function initLevelButtons(fieldset, { onChange }) {
    const inputs = [...fieldset.querySelectorAll('input[type="radio"][name="geotype"]')];
    const paint = () => inputs.forEach((input) => {
        const label = input.labels[0];
        label.classList.toggle('btn-primary', input.checked);
        label.classList.toggle('btn-secondary', !input.checked);
    });
    inputs.forEach((input) => input.addEventListener('change', () => { paint(); onChange(input.value); }));
    paint();
    return {
        get: () => (inputs.find((input) => input.checked) || inputs[0]).value,
        set(id) {
            const target = inputs.find((input) => input.value === id) || inputs.find((input) => input.checked) || inputs[0];
            inputs.forEach((input) => { input.checked = input === target; });
            paint();
            return target.value;
        },
    };
}

// ---- legend under the map -------------------------------------------------------------------------

/**
 * Draw what goes under the map: a line naming what is shown, the colour legend, how to read it, any
 * note on the question, and the "sparse areas as dots" switch. The switch is created once and then
 * only updated, so it keeps keyboard focus when it is used.
 * @param {HTMLElement} container
 * @param {object} question
 * @param {object} level
 * @param {object} mapController   the object returned by createOpinionMap
 * @param {{periodText?: string}} [options]
 */
export function renderMapLegend(container, question, level, mapController, { periodText = '' } = {}) {
    let parts = container._tvLegendParts;
    if (!parts) {
        parts = {
            caption: el('p', 'tv-map-caption'),
            legend: el('div', 'tv-legend-host'),
            reading: el('p', 'tv-legend-reading'),
            note: el('p', 'tv-legend-note'),
            dotsRow: el('div', 'tv-dots-row'),
        };
        const toggle = el('div', 'form-check form-switch');
        parts.input = el('input', 'form-check-input');
        parts.input.type = 'checkbox';
        parts.input.setAttribute('role', 'switch');
        parts.input.id = 'dots-toggle';
        parts.input.setAttribute('aria-describedby', 'dots-explain');
        parts.input.addEventListener('change', () => mapController.setDots(parts.input.checked));
        const label = el('label', 'form-check-label');
        label.htmlFor = parts.input.id;
        label.append(el('span', 'tv-dot-sample'), ' Show sparsely populated areas as dots');
        toggle.append(parts.input, label);
        parts.explain = el('p', 'tv-dots-explain');
        parts.explain.id = 'dots-explain';
        parts.dotsRow.append(toggle, parts.explain);
        container.replaceChildren(parts.caption, parts.legend, parts.reading, parts.note, parts.dotsRow);
        container._tvLegendParts = parts;
    }

    // what is on the map
    parts.caption.replaceChildren(el('strong', '', 'Showing: '), question.text, ` — ${level.plural}${periodText ? `, ${periodText}` : ''}`);

    parts.legend.replaceChildren(buildLegend(question));

    const words = answerWords(question);
    const liberalAnswer = question.support === 'conservative' ? words.opposeVerb : words.supportVerb;
    const conservativeAnswer = question.support === 'conservative' ? words.supportVerb : words.opposeVerb;
    parts.reading.replaceChildren(
        'Colour shows which answer most of those who answered gave, and by how much: ',
        el('span', 'tv-answer-liberal', 'purple'), ` where most ${liberalAnswer} (the liberal position on this question), `,
        el('span', 'tv-answer-conservative', 'orange'), ` where most ${conservativeAnswer} (the conservative position), and gray where neither answer has 55% or more. Darker means a larger majority. People who said they were not sure are left out.`,
    );

    parts.note.hidden = !question.note;
    parts.note.replaceChildren(...(question.note ? [el('strong', '', 'About this question: '), question.note] : []));

    const available = mapController.dotsAvailable(level);
    parts.input.checked = mapController.getDots() && available;
    parts.input.disabled = !available;
    const rule = mapController.dotRule();
    const density = rule.density.toLocaleString('en-US', { maximumSignificantDigits: 2 });
    parts.explain.textContent = available
        ? `On a map an area's size shows its land, not its people. With this on, while the map is zoomed out, ${level.plural} with ${density} or fewer people per square kilometre (a quarter of ${rule.basis}) are each drawn as one dot, in the same colours, instead of being filled in. Areas smaller than their dot, and every area once you zoom in, are filled in. Point at a dot to see its area outlined.`
        : `Dots are not available for ${level.plural} right now, so every area is filled in.`;
}

// ---- address-bar state ----------------------------------------------------------------------------

/** Parameters carried in the page address after "#", e.g. #questioncode=...&geotype=county */
export function readParams() {
    return new URLSearchParams(window.location.hash.replace(/^#/, ''));
}

// The address is rewritten at most every 300 ms: browsers limit how often a page may do it
// (Safari: 100 times in 30 seconds) and throw an error beyond that.
let pendingParams = null;
let writeTimer = null;
export function writeParams(values) {
    pendingParams = values;
    clearTimeout(writeTimer);
    writeTimer = setTimeout(flushParams, 300);
}

function flushParams() {
    clearTimeout(writeTimer);
    if (!pendingParams) return;
    const values = pendingParams;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
        if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
    }
    pendingParams = null;
    const hash = `#${params.toString()}`;
    if (hash !== window.location.hash) {
        try {
            history.replaceState(null, '', hash);
        } catch {
            // over the browser's limit: try again shortly, unless a newer view has been saved meanwhile
            pendingParams = values;
            writeTimer = setTimeout(flushParams, 3000);
            return;
        }
    }
    updateFeedbackLink();
}

// Write any view not yet in the address before the page is left or the feedback mail is opened.
window.addEventListener('pagehide', flushParams);
document.addEventListener('click', (event) => { if (event.target.closest?.('#feedback-link')) flushParams(); }, true);

/** "Skip to main content" moves focus without touching the address, which holds the view. */
export function initSkipLink() {
    const link = document.querySelector('a[href="#main"]');
    const main = document.getElementById('main');
    if (!link || !main) return;
    link.addEventListener('click', (event) => {
        event.preventDefault();
        main.setAttribute('tabindex', '-1');
        main.focus();
    });
}

/** Read the map position from the address, if it holds one. */
export function viewFromParams(params) {
    const x = parseFloat(params.get('x'));
    const y = parseFloat(params.get('y'));
    const z = parseFloat(params.get('z'));
    if ([x, y, z].some(Number.isNaN) || Math.abs(y) > 90 || Math.abs(x) > 180) return null;
    return { center: [x, y], zoom: z };
}

// ---- feedback link --------------------------------------------------------------------------------

export function updateFeedbackLink() {
    const link = document.getElementById('feedback-link');
    if (!link || !SITE.feedback) return;
    const { to, cc, bcc, subject } = SITE.feedback;
    const body = `Hello,\n\nI was browsing the ${SITE.name} site and wanted to pass along a comment.\n\n(Share your concern or idea)\n\nHere is the page I was looking at:\n${window.location.href}`;
    const extras = [cc && `cc=${encodeURIComponent(cc)}`, bcc && `bcc=${encodeURIComponent(bcc)}`, `subject=${encodeURIComponent(subject)}`, `body=${encodeURIComponent(body)}`].filter(Boolean);
    link.href = `mailto:${to}?${extras.join('&')}`;
}

export { ALL_QUESTIONS, questionById };
