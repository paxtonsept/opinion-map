// The colour scale: a diverging scale centred on an even split.
//
//   purple  = the liberal answer is in the majority      (four steps, darker = larger majority)
//   gray    = closely divided (46-54%: less than five points from an even split)
//   orange  = the conservative answer is in the majority (four steps, darker = larger majority)
//
// The two arms are matched step for step in perceptual lightness, so neither side of an issue looks
// heavier than the other, and every pair of classes stays distinguishable under the common forms of
// colour-blindness (checked with a CVD simulation; worst pair ΔE 10.8 in OKLab×100).

export const NEUTRAL_COLOR = '#e3e3e3';
// index 0 = majority of 55-64%, 1 = 65-74%, 2 = 75-84%, 3 = 85% or more
export const LIBERAL_STEPS = ['#d1bffb', '#b18df7', '#8468b9', '#59467f'];
export const CONSERVATIVE_STEPS = ['#edc28d', '#e58d23', '#b16427', '#7b401f'];
export const MAJORITY_RANGES = ['55–64%', '65–74%', '75–84%', '85% or more'];
// Support shares at the edges between the nine classes, from the most-support end.
const EDGES_FROM_SUPPORT_END = [85, 75, 65, 55, 45, 35, 25, 15];

// Text colours for the two answers in the question list (dark enough to read on white).
export const LIBERAL_INK = '#59467f';
export const CONSERVATIVE_INK = '#8f4a17';

// "No data" is drawn as a gray hatch so it cannot be mistaken for the gray of an even split.
export const NODATA_LINE = '#9aa0a3';
export const NODATA_BACKGROUND = '#ffffff';

/**
 * Which class a support percentage falls in.
 * @returns {{side: 'support'|'oppose'|'split', step: number}} step 0-3 for the two sides, -1 for a split
 */
export function classify(support) {
    if (support >= 55) return { side: 'support', step: support >= 85 ? 3 : support >= 75 ? 2 : support >= 65 ? 1 : 0 };
    if (support <= 45) return { side: 'oppose', step: support <= 15 ? 3 : support <= 25 ? 2 : support <= 35 ? 1 : 0 };
    return { side: 'split', step: -1 };
}

/** The colours used when support is in the majority and when opposition is, for a question. */
export function armsFor(question) {
    return question.support === 'conservative'
        ? { support: CONSERVATIVE_STEPS, oppose: LIBERAL_STEPS }
        : { support: LIBERAL_STEPS, oppose: CONSERVATIVE_STEPS };
}

/** Colour for a support percentage (already adjusted for display), or null when there is no estimate. */
export function colorFor(support, question) {
    if (support === null || support === undefined || Number.isNaN(support)) return null;
    const { side, step } = classify(support);
    if (side === 'split') return NEUTRAL_COLOR;
    return armsFor(question)[side][step];
}

// ---- table cells ----------------------------------------------------------------------------------
// Table cells are filled with the class colour, as on the original site, so patterns down a column
// stand out. Their text is black or white, whichever reads better. Two steps ("75–84%" on either side)
// give only 4.45-4.50:1 with white text, so in tables they are drawn a few percent darker, enough for
// the 4.5:1 that body text needs and too little to see.

const channel = (value) => { const c = value / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16)));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrastRatio = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const darken = (hex, share) => `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, '0')).join('')}`;
const CELL_DARK_TEXT = '#111111';
const CELL_LIGHT_TEXT = '#ffffff';

const cellCache = new Map();
function cellFor(color) {
    if (contrastRatio(color, CELL_DARK_TEXT) >= 4.5 || contrastRatio(color, CELL_LIGHT_TEXT) >= 4.5) {
        const text = contrastRatio(color, CELL_DARK_TEXT) >= contrastRatio(color, CELL_LIGHT_TEXT) ? CELL_DARK_TEXT : CELL_LIGHT_TEXT;
        return { background: color, text };
    }
    let background = color;
    for (let step = 1; step <= 10 && contrastRatio(background, CELL_LIGHT_TEXT) < 4.5; step++) background = darken(color, 0.02 * step);
    return { background, text: CELL_LIGHT_TEXT };
}

/** Fill and text colour for a table cell holding this estimate; null when there is none. */
export function cellColors(support, question) {
    const color = colorFor(support, question);
    if (!color) return null;
    if (!cellCache.has(color)) cellCache.set(color, cellFor(color));
    return cellCache.get(color);
}

/** Plain-language reading of a class, e.g. "65–74% support" or "closely divided". */
export function describeClass(support, question) {
    const { side, step } = classify(support);
    if (side === 'split') return 'closely divided';
    const words = answerWords(question);
    return `${MAJORITY_RANGES[step]} ${side === 'support' ? words.supportVerb : words.opposeVerb}`;
}

/**
 * The words this question uses for its two answers.
 * Most items ask "support or oppose"; the Nationscape items ask "agree or disagree".
 */
export function answerWords(question) {
    const text = question.text.toLowerCase();
    if (text.includes('agree or disagree')) return { support: 'Agree', oppose: 'Disagree', supportVerb: 'agree', opposeVerb: 'disagree', pair: 'agree or disagree' };
    if (text.includes('favor or oppose')) return { support: 'Favor', oppose: 'Oppose', supportVerb: 'favor', opposeVerb: 'oppose', pair: 'favor or oppose' };
    return { support: 'Support', oppose: 'Oppose', supportVerb: 'support', opposeVerb: 'oppose', pair: 'support or oppose' };
}

/**
 * The value shown for a question. One item is published as the share giving the opposite answer
 * (see the question audit); for those the display value is 100 minus the published one.
 */
export function displayValue(raw, question) {
    if (raw === null || raw === undefined || raw === '' || Number.isNaN(Number(raw))) return null;
    return question.invert ? 100 - Number(raw) : Number(raw);
}

/**
 * "63% ± 3%", or "63% ± about 4%" when the margin is derived rather than published.
 * @param {{approximate?: boolean}} [options]
 */
export function formatEstimate(value, margin, { approximate = false } = {}) {
    if (value === null || value === undefined) return '–';
    const rounded = Math.round(value * 10) / 10;
    if (margin === null || margin === undefined || margin === '') return `${rounded}%`;
    const m = Math.round(Number(margin) * 10) / 10;
    // a published margin that rounds to 0 is under half a point, not none
    if (m === 0) return `${rounded}% ± under 1%`;
    return `${rounded}% ± ${approximate ? 'about ' : ''}${m}%`;
}

// ---- map style expressions ----------------------------------------------------------------------

/** Expression giving the display value of a tile attribute. */
export function valueExpression(attribute, question) {
    return question.invert ? ['-', 100, ['get', attribute]] : ['get', attribute];
}

/**
 * Fill / circle colour for a tile attribute holding a support percentage.
 * Areas without the attribute get `missingColor` (they are drawn by the hatch layer instead).
 */
export function colorExpression(attribute, question, missingColor = 'rgba(0,0,0,0)') {
    const value = valueExpression(attribute, question);
    const arms = armsFor(question);
    return [
        'case',
        ['!', ['has', attribute]], missingColor,
        ['>=', value, 85], arms.support[3],
        ['>=', value, 75], arms.support[2],
        ['>=', value, 65], arms.support[1],
        ['>=', value, 55], arms.support[0],
        ['>', value, 45], NEUTRAL_COLOR,
        ['>', value, 35], arms.oppose[0],
        ['>', value, 25], arms.oppose[1],
        ['>', value, 15], arms.oppose[2],
        arms.oppose[3],
    ];
}

// ---- legends --------------------------------------------------------------------------------------

/**
 * Swatches from the liberal end to the conservative end, as the map legend lays them out.
 * Each entry: { color, range, side } where side is 'liberal' | 'split' | 'conservative'.
 */
export function legendSwatches() {
    const liberal = LIBERAL_STEPS.map((color, i) => ({ color, range: MAJORITY_RANGES[i], side: 'liberal' })).reverse();
    const conservative = CONSERVATIVE_STEPS.map((color, i) => ({ color, range: MAJORITY_RANGES[i], side: 'conservative' }));
    return [...liberal, { color: NEUTRAL_COLOR, range: '46–54%', side: 'split' }, ...conservative];
}

/** Which answer sits at the left (liberal, purple) end and which at the right, for a question. */
export function legendEnds(question) {
    const words = answerWords(question);
    return question.support === 'conservative'
        ? { left: words.oppose, right: words.support }
        : { left: words.support, right: words.oppose };
}

/**
 * The support percentages at the eight edges between the nine swatches, left to right. These are
 * the same numbers the tooltips, table and charts print, so a value can be found on the legend.
 */
export function legendEdges(question) {
    return question.support === 'conservative' ? EDGES_FROM_SUPPORT_END.slice().reverse() : EDGES_FROM_SUPPORT_END.slice();
}

const HATCH_PITCH = 4.25;   // CSS pixels between hatch lines, on the map and in the legend
const CSS_HATCH = `repeating-linear-gradient(135deg, ${NODATA_LINE} 0 1px, ${NODATA_BACKGROUND} 1px ${HATCH_PITCH}px)`;

/**
 * Build a legend element.
 * @param {object} question
 * @param {{compact?: boolean}} options  compact = the small legend under each question (no numbers)
 */
export function buildLegend(question, { compact = false } = {}) {
    const ends = legendEnds(question);
    const words = answerWords(question);
    const root = document.createElement('div');
    root.className = compact ? 'tv-legend tv-legend-compact' : 'tv-legend';

    const scale = document.createElement('div');
    scale.className = 'tv-legend-scale';
    const swatchRow = document.createElement('div');
    swatchRow.className = 'tv-legend-swatches';
    for (const swatch of legendSwatches()) {
        const cell = document.createElement('span');
        cell.className = 'tv-legend-swatch';
        cell.style.backgroundColor = swatch.color;
        const answer = swatch.side === 'liberal' ? ends.left : swatch.side === 'conservative' ? ends.right : null;
        cell.title = answer ? `${swatch.range} ${answer.toLowerCase()}` : `Closely divided (${swatch.range} ${words.supportVerb})`;
        swatchRow.append(cell);
    }
    scale.append(swatchRow);

    if (!compact) {
        // edge values, each centred on the line between two swatches
        const edgeRow = document.createElement('div');
        edgeRow.className = 'tv-legend-edges';
        edgeRow.setAttribute('aria-hidden', 'true');
        legendEdges(question).forEach((value, i) => {
            const tick = document.createElement('span');
            tick.className = 'tv-legend-edge';
            tick.style.left = `${((i + 1) / 9) * 100}%`;
            tick.textContent = String(value);
            edgeRow.append(tick);
        });
        scale.append(edgeRow);
    }

    const endRow = document.createElement('div');
    endRow.className = 'tv-legend-ends';
    const left = document.createElement('span');
    left.className = 'tv-legend-end-left';
    left.textContent = ends.left;
    const right = document.createElement('span');
    right.className = 'tv-legend-end-right';
    right.textContent = ends.right;
    if (compact) {
        endRow.append(left, right);
    } else {
        const caption = document.createElement('span');
        caption.className = 'tv-legend-caption';
        caption.textContent = `% who ${words.supportVerb}, of those who answered`;
        endRow.append(left, caption, right);
    }
    scale.append(endRow);

    if (!compact) {
        // the same information for screen readers, as a list of classes
        const list = document.createElement('ul');
        list.className = 'visually-hidden';
        for (const swatch of legendSwatches()) {
            const item = document.createElement('li');
            const answer = swatch.side === 'liberal' ? ends.left : swatch.side === 'conservative' ? ends.right : null;
            item.textContent = answer ? `${swatch.side === 'liberal' ? 'Purple' : 'Orange'}: ${swatch.range} ${answer.toLowerCase()}` : `Gray: closely divided, ${swatch.range} ${words.supportVerb}`;
            list.append(item);
        }
        const nodataItem = document.createElement('li');
        nodataItem.textContent = 'Gray hatching: no data';
        list.append(nodataItem);
        scale.append(list);
    }

    const nodata = document.createElement('div');
    nodata.className = 'tv-legend-nodata';
    const nodataSwatch = document.createElement('span');
    nodataSwatch.className = 'tv-legend-swatch tv-legend-swatch-nodata';
    nodataSwatch.style.backgroundImage = CSS_HATCH;
    const nodataLabel = document.createElement('span');
    nodataLabel.className = 'tv-legend-nodata-label';
    nodataLabel.textContent = 'No data';
    nodata.append(nodataSwatch, nodataLabel);
    if (!compact) nodata.setAttribute('aria-hidden', 'true');

    root.append(scale, nodata);
    return root;
}

/**
 * Pixels (RGBA) of the "no data" hatch, for use as a map fill pattern at pixelRatio 2:
 * lines about 1 CSS pixel thick, HATCH_PITCH CSS pixels apart, at 45 degrees like the legend's.
 */
export function hatchImage() {
    const period = 12;               // image pixels along x + y; perpendicular spacing 12 / sqrt(2) / 2 = 4.24 CSS px
    const width = 3;                 // 3 / sqrt(2) / 2 = 1.06 CSS px
    const size = period * 2;
    const data = new Uint8ClampedArray(size * size * 4);
    const line = [0x9a, 0xa0, 0xa3, 255];
    const back = [255, 255, 255, 255];
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) data.set(((x + y) % period) < width ? line : back, (y * size + x) * 4);
    }
    return { width: size, height: size, data };
}
