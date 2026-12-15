// A small trend chart: one area's estimate for one question across the time periods. Each estimate is
// drawn as a crossbar: a bar spanning the margin of error, shaded in the map colour, with the estimate
// marked across it. Plain SVG, no library.
//
// The chart is drawn at the container's own width, so one SVG unit is one CSS pixel and the text stays
// readable on a phone. It redraws when the container changes width (for instance when a dialog opens).

import { colorFor } from './scale.js';

const SVG = 'http://www.w3.org/2000/svg';
const node = (tag, attributes = {}, text) => {
    const element = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
    if (text !== undefined) element.textContent = text;
    return element;
};

const MIN_WIDTH = 240;
const HEIGHT = 198;
const MIN_BAR = 4;   // pixels: a bar for a tiny margin is still visible above and below the estimate mark

/**
 * @param {HTMLElement} container
 * @param {object} options
 * @param {{label: string, value: number|null, lower?: number|null, upper?: number|null, readout?: string}[]} options.points
 *        one entry per period, in order; value null = no estimate
 * @param {object} options.question   for the colours
 * @param {string} options.summary    accessible description of the whole chart (all its values)
 * @param {string} [options.axisTitle]  e.g. "% who support"
 */
export function drawTrendChart(container, options) {
    container.classList.add('tv-chart');
    let lastWidth = -1;
    const render = () => {
        const width = Math.max(MIN_WIDTH, Math.round(container.clientWidth || 0));
        if (width === lastWidth) return;
        lastWidth = width;
        renderAt(container, width, options);
    };
    if (container._tvChartObserver) container._tvChartObserver.disconnect();
    if (typeof ResizeObserver === 'function') {
        // draw on the next frame, not inside the callback (resizing there makes the browser report a loop)
        const observer = new ResizeObserver(() => requestAnimationFrame(() => { if (container.clientWidth > 0) render(); }));
        observer.observe(container);
        container._tvChartObserver = observer;
    }
    if (container.clientWidth > 0) render();
}

function renderAt(container, width, { points, question, summary, axisTitle = '' }) {
    const narrow = width < 420;
    const margin = { top: 34, right: 10, bottom: 30, left: 40 };   // top: the axis title gets its own line
    const plotWidth = width - margin.left - margin.right;
    const plotHeight = HEIGHT - margin.top - margin.bottom;
    const band = plotWidth / points.length;
    const xAt = (index) => margin.left + band * (index + 0.5);
    const yAt = (value) => margin.top + plotHeight * (1 - value / 100);
    const barWidth = Math.min(22, band * 0.35);

    const svg = node('svg', { viewBox: `0 0 ${width} ${HEIGHT}`, width, height: HEIGHT, role: 'img', 'aria-label': summary });

    if (axisTitle) svg.append(node('text', { class: 'tv-chart-axis-title', x: 0, y: 12 }, axisTitle));
    for (const tick of [0, 25, 50, 75, 100]) {
        svg.append(node('line', { class: tick === 0 ? 'tv-chart-axis' : tick === 50 ? 'tv-chart-half' : 'tv-chart-grid', x1: margin.left, x2: width - margin.right, y1: yAt(tick), y2: yAt(tick) }));
        svg.append(node('text', { class: 'tv-chart-tick', x: margin.left - 6, y: yAt(tick) + 4, 'text-anchor': 'end' }, `${tick}%`));
    }
    points.forEach((point, index) => {
        // on narrow screens "2013–2016" becomes "2013–16" so the four labels fit
        const label = narrow ? point.label.replace(/–(\d\d)(\d\d)$/, '–$2') : point.label;
        svg.append(node('text', { class: 'tv-chart-tick', x: xAt(index), y: HEIGHT - 10, 'text-anchor': 'middle' }, label));
    });

    // the trend line joins neighbouring periods only, so a gap in the data stays a gap
    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (a.value === null || b.value === null) continue;
        svg.append(node('line', { class: 'tv-chart-line', x1: xAt(i), y1: yAt(a.value), x2: xAt(i + 1), y2: yAt(b.value) }));
    }

    const tip = document.createElement('div');
    tip.className = 'tv-chart-tip';
    tip.hidden = true;
    tip.setAttribute('aria-hidden', 'true');   // the values are in the chart's label and printed on it

    points.forEach((point, index) => {
        if (point.value === null) return;
        const x = xAt(index);
        const lower = Math.max(0, point.lower ?? point.value);
        const upper = Math.min(100, point.upper ?? point.value);
        let top = yAt(upper);
        let bottom = yAt(lower);
        if (bottom - top < MIN_BAR) { const middle = yAt(point.value); top = middle - MIN_BAR / 2; bottom = middle + MIN_BAR / 2; }
        svg.append(node('rect', { class: 'tv-chart-bar', x: x - barWidth / 2, y: top, width: barWidth, height: bottom - top, fill: colorFor(point.value, question) }));
        svg.append(node('line', { class: 'tv-chart-estimate', x1: x - barWidth / 2 - 3, x2: x + barWidth / 2 + 3, y1: yAt(point.value), y2: yAt(point.value) }));
        // the value, with its margin of error printed beside it (readable without a mouse or on a touch screen)
        const valueLabel = node('text', { class: 'tv-chart-value', x, y: Math.max(margin.top - 4, top - 6), 'text-anchor': 'middle' }, `${Math.round(point.value * 10) / 10}%`);
        if (typeof point.margin === 'number') {
            const m = Math.round(point.margin * 10) / 10;
            valueLabel.append(node('tspan', { class: 'tv-chart-margin', dx: 3 }, `±${m === 0 ? '<1' : m}`));
        }
        svg.append(valueLabel);

        // pointer hover: the whole column of the period is the target
        const hit = node('rect', { class: 'tv-chart-hit', x: margin.left + band * index, y: margin.top - 10, width: band, height: plotHeight + 10 });
        hit.addEventListener('pointerenter', () => {
            tip.textContent = point.readout || `${point.label}: ${point.value}%`;
            tip.hidden = false;
            // place it over the column, kept inside the chart as actually drawn (it can be scaled down)
            const scale = svg.getBoundingClientRect().width / width || 1;
            const shown = width * scale;
            const tipWidth = tip.offsetWidth;
            const left = Math.min(Math.max(x * scale, tipWidth / 2 + 2), shown - tipWidth / 2 - 2);
            tip.style.left = `${left}px`;
            tip.style.top = `${Math.max(0, top * scale - 22)}px`;
        });
        hit.addEventListener('pointerleave', () => { tip.hidden = true; });
        svg.append(hit);
    });

    container.replaceChildren(svg, tip);
}
