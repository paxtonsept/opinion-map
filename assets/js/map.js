// The opinion map, shared by the national page and the state pages.
//
// Layer stack, bottom to top:
//   land (background) and water                         - quiet context, no roads
//   for the selected geographic level:
//     fill-<level>     areas coloured by the estimate (transparent where an area is drawn as a dot)
//     nodata-<level>   gray hatch where there is no estimate (always filled, never a dot)
//     outline-<level>  hairline area boundaries (fade in as you zoom)
//     hover-<level>    outline of the area being pointed at
//     dots-<level>     one dot per sparsely populated area (only while zoomed out)
//   state lines, then place names on top: the background map's city names while zoomed out, and from
//   zoom 8 the census places of the TrueViews data (assets/data/labels), with neighbourhoods from 11
//
// Which areas are dots is decided in two places that must agree exactly: dot-tiles.js (which areas
// get a dot) and the fill expression here (which areas are left unfilled). Both use isSparse() with
// the same thresholds, evaluated at the tile's zoom level. The dots are added to the polygon tile
// they come from, as a second layer, so the map always draws a tile's fills and dots together, also
// while tiles for a new zoom are still loading and the old ones stand in for them.
//
// Expects the global builds of maplibregl, pmtiles and MaplibreGeocoder to be loaded first.

/* global maplibregl, pmtiles, MaplibreGeocoder */

import { BASEMAP, DATA_FALLBACK_BASE, DOTS, GEOTYPES, MAP_MAX_ZOOM, MAP_MIN_ZOOM, USA_BOUNDS, archiveUrl, areaName, dotRadiusAt, geotypeById, minDottedAreaKm2, periodLabel, sparseRule, stateByFips } from './config.js';
import { cdnRefusedRecently, rememberCdnRefusal } from './cdn.js';
import { buildDotTile, buildPointIndex, isSparse, keepKeyFrom, readTileProperties } from './dot-tiles.js';
import { ALL_QUESTIONS, coversPeriod } from './questions.js';
import { answerWords, colorExpression, describeClass, displayValue, formatEstimate, hatchImage } from './scale.js';

const INK = '#2a353a';
const LAND = '#ffffff';
// Water is a slate gray-blue, darker than the light classes and the "closely divided" gray, so it
// cannot be read as data (at least 11.5 OKLab units from every class, also under colour-blindness).
const WATER = '#a6abb1';
const TRANSPARENT = 'rgba(0,0,0,0)';
const DOT_HIT_PADDING = 6;   // pixels around the pointer searched for a dot
const DOT_LAYER_SUFFIX = '_dots';
const PLACE_LABELS_FROM = 8;        // zoom from which census places are labelled instead of the background map's cities
const MAJOR_PLACE = 100000;         // residents; such places are labelled in bold
const NO_FEATURES = ['has', 'tv-no-such-attribute'];   // a filter that matches nothing (['==', 1, 0] reads as old filter syntax)   // tile layer "COUNTY" gets a companion "COUNTY_dots"

// ---- data plumbing: archives, representative points, dot tiles ---------------------------------

// Each level's archive, with a stand-in that reads the same file straight from the storage bucket.
// The stand-in is used from the first time the CDN refuses a request (it can hold copies cached for
// another site, which it keeps refusing), and the browser remembers that for a while (cdn.js).
const archives = new Map();
function archiveFor(geotypeId) {
    if (!archives.has(geotypeId)) {
        const useFallback = cdnRefusedRecently(`archive:${geotypeId}`);
        archives.set(geotypeId, { primary: new pmtiles.PMTiles(archiveUrl(geotypeId)), fallback: null, useFallback });
    }
    return archives.get(geotypeId);
}

/** Run a read against a level's archive, falling back to the storage bucket if the CDN fails. */
async function fromArchive(geotypeId, read) {
    const archive = archiveFor(geotypeId);
    if (!archive.useFallback) {
        try {
            return await read(archive.primary);
        } catch (error) {
            if (error && error.name === 'AbortError') throw error;
            if (!archive.useFallback) {
                archive.useFallback = true;
                rememberCdnRefusal(`archive:${geotypeId}`);
                console.warn(`The CDN is refusing requests for the "${geotypeId}" data; reading it from the storage bucket instead.`);
            }
        }
    }
    archive.fallback ??= new pmtiles.PMTiles(archiveUrl(geotypeId, DATA_FALLBACK_BASE));
    return read(archive.fallback);
}

const dotSettings = {
    assetBase: new URL('..', import.meta.url).href,   // the assets folder, wherever the site is hosted
    maxDensity: 0,                 // people per square km; set per page (see sparseRule in config.js)
    keep: null,                    // which attributes the dots carry, as { pattern, extra } (set per page)
    onPointsUnavailable: () => {},
    onUnplaced: () => {},
};

const pointsUrl = (geotypeId) => `${dotSettings.assetBase}data/points/${geotypeId}.json`;
const dotsReported = new Set();    // levels already switched to plain fills
/** Dots cannot be drawn for a level (no points, or its tiles could not be read): fill every area instead. */
function reportDotsUnavailable(geotypeId, reason) {
    if (dotsReported.has(geotypeId)) return;
    dotsReported.add(geotypeId);
    console.warn(`No dots for "${geotypeId}" (${reason}); its sparse areas will be filled instead of dotted.`);
    dotSettings.onPointsUnavailable(geotypeId);
}

const pointTables = new Map();     // level -> Promise<point index | null>  (used when there is no worker)
function loadPoints(geotypeId) {
    if (!pointTables.has(geotypeId)) {
        const promise = fetch(pointsUrl(geotypeId))
            .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
            .then((table) => buildPointIndex(table))
            .catch((error) => {
                reportDotsUnavailable(geotypeId, `points file: ${error.message}`);
                return null;
            });
        pointTables.set(geotypeId, promise);
    }
    return pointTables.get(geotypeId);
}

// The dot layers are built in workers (dot-worker.js) where the browser allows it, so the page stays
// responsive while thousands of areas load; otherwise on this thread, with the same code.
const dotWorkers = [];
let dotWorkersFailed = typeof Worker !== 'function';
let nextWorker = 0;
let nextJob = 0;
const dotJobs = new Map();         // job id -> { resolve, reject }
function dotWorker() {
    if (dotWorkersFailed) return null;
    if (dotWorkers.length === 0) {
        const count = (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;
        try {
            for (let i = 0; i < count; i++) {
                const worker = new Worker(new URL('./dot-worker.js', import.meta.url), { type: 'module' });
                worker.onmessage = ({ data }) => {
                    const job = dotJobs.get(data.id);
                    if (!job) return;
                    dotJobs.delete(data.id);
                    job.resolve(data);
                };
                // a worker that cannot start or crashes: every job in flight is redone on this thread
                worker.onerror = (event) => {
                    event.preventDefault();
                    if (!dotWorkersFailed) console.warn('The dot worker could not run; building dots on the page instead.');
                    dotWorkersFailed = true;
                    dotWorkers.forEach((each) => each.terminate());
                    for (const job of dotJobs.values()) job.reject(new Error('dot worker failed'));
                    dotJobs.clear();
                };
                dotWorkers.push(worker);
            }
        } catch {
            dotWorkersFailed = true;
            return null;
        }
    }
    nextWorker = (nextWorker + 1) % dotWorkers.length;
    return dotWorkers[nextWorker];
}

/** Hand one polygon tile to a worker; resolves with the tile plus its dot layer. */
function buildInWorker(worker, geotypeId, z, x, y, polygons) {
    if (dotWorkersFailed) return Promise.reject(new Error('dot worker failed'));   // the bytes stay here
    const id = ++nextJob;
    return new Promise((resolve, reject) => {
        dotJobs.set(id, { resolve, reject });
        worker.postMessage({
            id, bytes: polygons, z, x, y,
            pointsUrl: pointsUrl(geotypeId),
            maxDensity: dotSettings.maxDensity,
            minArea: minDottedAreaKm2(geotypeById(geotypeId), z),
            keep: dotSettings.keep,
            layerSuffix: DOT_LAYER_SUFFIX,
        }, [polygons.buffer]);
    });
}

/**
 * One tile of a level: the published polygons, plus (while zoomed out) a second layer with one dot
 * per sparsely populated area whose representative point lies in this tile. The dots are always
 * included, whether or not the switch under the map shows them, so switching needs no new download.
 */
async function tileWithDots(geotypeId, z, x, y, signal) {
    const download = () => fromArchive(geotypeId, (archive) => archive.getZxy(z, x, y, signal))
        .then((tile) => (tile && tile.data && tile.data.byteLength ? new Uint8Array(tile.data) : new Uint8Array()));
    if (z >= DOTS.maxZoom) return download();
    const polygons = await download();
    if (polygons.length === 0) return polygons;
    const worker = dotWorker();
    if (worker) {
        try {
            const result = await buildInWorker(worker, geotypeId, z, x, y, polygons);
            if (result.pointsMissing) reportDotsUnavailable(geotypeId, 'the points file could not be read');
            else if (result.error) return withDotsHere(geotypeId, z, x, y, result.bytes);   // the worker sent the polygons back
            if (result.unplaced && result.unplaced.length) dotSettings.onUnplaced(geotypeId, result.unplaced);
            return result.bytes;
        } catch {
            // the worker failed. If it never received the bytes they are still here; if it did, they
            // went with it, so read the tile again.
            return withDotsHere(geotypeId, z, x, y, polygons.byteLength > 0 ? polygons : await download());
        }
    }
    return withDotsHere(geotypeId, z, x, y, polygons);
}

/** The same as the worker does, on this thread. */
async function withDotsHere(geotypeId, z, x, y, polygons) {
    const points = await loadPoints(geotypeId);
    if (!points || polygons.length === 0) return polygons;
    let built;
    try {
        built = buildDotTile(polygons, {
            z, x, y, points,
            maxDensity: dotSettings.maxDensity,
            minArea: minDottedAreaKm2(geotypeById(geotypeId), z),
            keepKey: keepKeyFrom(dotSettings.keep),
            layerSuffix: DOT_LAYER_SUFFIX,
        });
    } catch (error) {
        // a tile this code cannot read: fill the level's areas rather than leave sparse ones blank
        reportDotsUnavailable(geotypeId, error.message);
        return polygons;
    }
    if (built.unplaced.length) dotSettings.onUnplaced(geotypeId, built.unplaced);
    if (built.bytes.length === 0) return polygons;
    // two vector tiles laid end to end are one tile holding the layers of both
    const combined = new Uint8Array(polygons.length + built.bytes.length);
    combined.set(polygons, 0);
    combined.set(built.bytes, polygons.length);
    return combined;
}

const TILE_URL = /^pmtiles:\/\/(.+)\/(\d+)\/(\d+)\/(\d+)$/;
const levelOfArchive = (url) => /nationwide-([a-z]+)\.pmtiles/.exec(url)?.[1];

let protocolsRegistered = false;
function registerProtocols() {
    if (protocolsRegistered) return;
    protocolsRegistered = true;

    maplibregl.addProtocol('pmtiles', async (params, abortController) => {
        if (params.type === 'json') {
            // the source description: zoom range and extent, read from the archive's header
            const geotypeId = levelOfArchive(params.url);
            const header = await fromArchive(geotypeId, (archive) => archive.getHeader());
            return { data: { tiles: [`${params.url}/{z}/{x}/{y}`], minzoom: header.minZoom, maxzoom: header.maxZoom, bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat] } };
        }
        const match = TILE_URL.exec(params.url);
        const geotypeId = match && levelOfArchive(match[1]);
        if (!geotypeId) throw new Error(`Bad tile address: ${params.url}`);
        const [z, x, y] = [Number(match[2]), Number(match[3]), Number(match[4])];
        return { data: await tileWithDots(geotypeId, z, x, y, abortController.signal) };
    });
}

/**
 * The attributes of every state, read from the state archive's two lowest-zoom tiles (which hold all
 * 51), for the table under the national map.
 * @returns {Promise<Array<Record<string, any>>>}
 */
export async function loadStateRows() {
    const rows = new Map();
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const tile = await fromArchive('state', (archive) => archive.getZxy(1, x, y));
        if (!tile || !tile.data || tile.data.byteLength === 0) continue;
        for (const props of readTileProperties(new Uint8Array(tile.data))) {
            if (props.fips !== undefined && !rows.has(props.fips)) rows.set(props.fips, props);
        }
    }
    return [...rows.values()];
}

// ---- style ------------------------------------------------------------------------------------

const placeName = ['coalesce', ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']];
const labelPaint = (color) => ({ 'text-color': color, 'text-halo-color': 'rgba(255,255,255,0.9)', 'text-halo-width': 1.4, 'text-halo-blur': 0.4 });

function baseStyle(levels) {
    const sources = {
        basemap: { type: 'vector', url: BASEMAP.tilejson },
        // census places (cities, towns, villages, CDPs); loaded when first needed (see loadPlaceLabels)
        'place-labels': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    };
    for (const level of levels) {
        sources[`areas-${level.id}`] = {
            type: 'vector',
            url: `pmtiles://${archiveUrl(level.id)}`,
            promoteId: 'fips',     // for both tile layers: the polygons and their dots
            attribution: 'Opinion estimates: <a href="https://trueviews.org/" target="_blank" rel="noopener">TrueViews</a>',
        };
    }
    return {
        version: 8,
        name: 'Opinion Map',
        glyphs: BASEMAP.glyphs,
        sources,
        layers: [
            { id: 'land', type: 'background', paint: { 'background-color': LAND } },
            { id: 'water', type: 'fill', source: 'basemap', 'source-layer': 'water', paint: { 'fill-color': WATER, 'fill-antialias': true } },
            // (the data layers are inserted here, below "context-top", once the style has loaded)
            { id: 'context-top', type: 'background', paint: { 'background-color': TRANSPARENT } },
            {
                id: 'country-lines', type: 'line', source: 'basemap', 'source-layer': 'boundary',
                filter: ['all', ['==', ['get', 'admin_level'], 2], ['!=', ['get', 'maritime'], 1]],
                paint: { 'line-color': '#6f777b', 'line-width': 0.8 },
            },
            {
                id: 'label-country', type: 'symbol', source: 'basemap', 'source-layer': 'place', maxzoom: 5,
                filter: ['==', ['get', 'class'], 'country'],
                layout: { 'text-field': placeName, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-transform': 'uppercase', 'text-letter-spacing': 0.12, 'text-max-width': 7 },
                paint: labelPaint('#5b6569'),
            },
            {
                id: 'label-state', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 3, maxzoom: 7.5,
                filter: ['==', ['get', 'class'], 'state'],
                layout: { 'text-field': placeName, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 9, 7, 13], 'text-transform': 'uppercase', 'text-letter-spacing': 0.1, 'text-max-width': 6, 'symbol-sort-key': ['get', 'rank'] },
                paint: labelPaint('#4d575b'),
            },
            {
                // the background map's cities while zoomed out; from zoom 8 the census places take over
                id: 'label-city', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 3, maxzoom: PLACE_LABELS_FROM,
                filter: ['all', ['==', ['get', 'class'], 'city'], ['<=', ['coalesce', ['get', 'rank'], 20], ['step', ['zoom'], 2, 4, 3, 5, 5, 6, 7, 7, 10, 8, 99]]],
                layout: {
                    'text-field': placeName, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10, 8, 13, 12, 16],
                    'text-max-width': 7, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 20], 'text-padding': 6,
                },
                paint: labelPaint(INK),
            },
            {
                // neighbourhoods (Hollywood, Back Bay): named places that are not census places
                id: 'label-neighbourhood', type: 'symbol', source: 'basemap', 'source-layer': 'place', minzoom: 11,
                filter: ['in', ['get', 'class'], ['literal', ['suburb', 'quarter', 'neighbourhood']]],
                layout: { 'text-field': placeName, 'text-font': ['Noto Sans Regular'], 'text-size': 11, 'text-max-width': 7, 'symbol-sort-key': ['coalesce', ['get', 'rank'], 40], 'text-padding': 2 },
                paint: labelPaint('#4d575b'),
            },
            {
                // census places, largest first where names would collide
                id: 'label-place', type: 'symbol', source: 'place-labels', minzoom: PLACE_LABELS_FROM,
                filter: ['<', ['get', 'population'], MAJOR_PLACE],
                layout: {
                    'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'],
                    'text-size': ['interpolate', ['linear'], ['zoom'],
                        8, ['step', ['get', 'population'], 10.5, 10000, 11.5, 50000, 12.5],
                        12, ['step', ['get', 'population'], 12, 10000, 13, 50000, 14]],
                    'text-max-width': 7, 'text-padding': 2, 'symbol-sort-key': ['-', ['get', 'population']],
                },
                paint: labelPaint(INK),
            },
            {
                id: 'label-place-major', type: 'symbol', source: 'place-labels', minzoom: PLACE_LABELS_FROM,
                filter: ['>=', ['get', 'population'], MAJOR_PLACE],
                layout: {
                    'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'],
                    'text-size': ['interpolate', ['linear'], ['zoom'], 8, 13, 12, 16],
                    'text-max-width': 7, 'text-padding': 4, 'symbol-sort-key': ['-', ['get', 'population']],
                },
                paint: labelPaint(INK),
            },
        ],
    };
}

/** Dot radius by zoom, from the same stops that decide which areas are big enough to be dotted. */
function dotRadius(level) {
    return ['interpolate', ['linear'], ['zoom'], ...DOTS.radiusStops.flatMap(([zoom]) => [zoom, dotRadiusAt(level, zoom)])];
}

// ---- controls ---------------------------------------------------------------------------------

/** Slider for the opacity of the data overlay (0-100%). */
class OpacityControl {
    constructor(onChange) {
        this.onChange = onChange;
        this.value = 100;
    }

    onAdd() {
        const container = document.createElement('div');
        container.className = 'maplibregl-ctrl maplibregl-ctrl-group tv-opacity-control';
        const label = document.createElement('label');
        label.textContent = 'Opacity';
        label.htmlFor = 'tv-opacity-slider';
        const row = document.createElement('div');
        row.className = 'tv-opacity-row';
        const min = document.createElement('span');
        min.textContent = '0%';
        const max = document.createElement('span');
        max.textContent = '100%';
        this.slider = document.createElement('input');
        Object.assign(this.slider, { type: 'range', id: 'tv-opacity-slider', min: '0', max: '100', step: '1', value: String(this.value) });
        this.slider.setAttribute('aria-label', 'Opacity of the colours over the map');
        this.slider.title = 'Drag to adjust the opacity of the colours';
        this.slider.addEventListener('input', () => { this.value = Number(this.slider.value); this.onChange(this.value); });
        // tick marks every 10%, as on the original
        const ticks = document.createElement('datalist');
        ticks.id = 'tv-opacity-ticks';
        for (let value = 0; value <= 100; value += 10) ticks.append(new Option('', String(value)));
        this.slider.setAttribute('list', ticks.id);
        row.append(min, this.slider, max, ticks);
        container.append(label, row);
        this.container = container;
        return container;
    }

    onRemove() {
        this.container.remove();
    }

    set(value) {
        const clamped = Math.max(0, Math.min(100, Math.round(Number(value))));
        if (Number.isNaN(clamped)) return;
        this.value = clamped;
        if (this.slider) this.slider.value = String(clamped);
    }
}

/** Four buttons that move the map, for people who can click but not drag. */
class PanControl {
    onAdd(map) {
        const container = document.createElement('div');
        container.className = 'maplibregl-ctrl maplibregl-ctrl-group tv-pan-control';
        const step = 120;
        for (const [label, glyph, dx, dy] of [['Move map north', '↑', 0, -step], ['Move map south', '↓', 0, step], ['Move map west', '←', -step, 0], ['Move map east', '→', step, 0]]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tv-pan-button';
            button.title = label;
            button.setAttribute('aria-label', label);
            button.textContent = glyph;
            button.addEventListener('click', () => map.panBy([dx, dy], { duration: 200 }));
            container.append(button);
        }
        this.container = container;
        return container;
    }

    onRemove() {
        this.container.remove();
    }
}

/** Place search using OpenStreetMap's Nominatim, limited to the United States. */
function geocoderControl() {
    const api = {
        forwardGeocode: async (config) => {
            const features = [];
            try {
                const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(config.query)}&format=geojson&addressdetails=1&countrycodes=us&limit=5`;
                const response = await fetch(url, { headers: { Accept: 'application/json' } });
                const geojson = await response.json();
                for (const feature of geojson.features || []) {
                    if (!feature.bbox) continue;
                    const center = [(feature.bbox[0] + feature.bbox[2]) / 2, (feature.bbox[1] + feature.bbox[3]) / 2];
                    features.push({
                        type: 'Feature',
                        geometry: { type: 'Point', coordinates: center },
                        place_name: feature.properties.display_name,
                        properties: feature.properties,
                        text: feature.properties.display_name,
                        place_type: ['place'],
                        bbox: feature.bbox,
                        center,
                    });
                }
            } catch (error) {
                console.error(`Place search failed: ${error}`);
            }
            return { features };
        },
    };
    return new MaplibreGeocoder(api, {
        maplibregl,
        countries: 'us',
        flyTo: { animate: false, maxZoom: 12 },   // a street address has a tiny bounding box; do not zoom past 12
        zoom: 12,
        marker: false,
        showResultMarkers: false,
        clearAndBlurOnEsc: true,
        minLength: 5,
        enableEventLogging: false,
        placeholder: 'Search',
    });
}

// ---- the map ------------------------------------------------------------------------------------

/**
 * @param {object} options
 * @param {string} options.container       id of the map element
 * @param {object[]} options.levels        geographic levels offered on this page (entries of GEOTYPES)
 * @param {object|null} options.state      the state, on a state page; null on the national page
 * @param {() => {question: object, level: object, period: string|number}} options.getSelection
 * @param {string} [options.assetBase]     URL prefix of the assets folder
 * @param {(fips: string, question: object, period: number) => number|null} [options.marginFor]
 *        published margin of error for an area from the page's own table, when it has one loaded
 */
export function createOpinionMap(options) {
    const { container, levels, state = null, getSelection } = options;
    const national = !state;
    registerProtocols();
    // By default the library decodes all tiles on a single background thread, so one very large
    // data tile holds up the background map and the place names. Use a few threads instead.
    if (typeof maplibregl.setWorkerCount === 'function') {
        maplibregl.setWorkerCount(Math.max(2, Math.min(4, (navigator.hardwareConcurrency || 4) - 1)));
    }
    if (options.assetBase) dotSettings.assetBase = options.assetBase;
    const rule = sparseRule(state);
    dotSettings.maxDensity = rule.density;
    // The dots carry what the page needs to colour them and describe them: the estimates it can
    // show with their errors, the area's name, size and state. The national map reads the "latest"
    // estimates, plus the named-period columns of the few entries limited to certain periods.
    const limitedColumns = new Set(ALL_QUESTIONS.filter((question) => question.periods)
        .flatMap((question) => question.periods.flatMap((year) => [`${year}-${question.code}-estimate`, `${year}-${question.code}-estimate_se`])));
    const basicKeys = new Set(['statefips', 'name', 'population']);
    dotSettings.keep = national
        ? { pattern: '^latest-.+-(estimate|estimate_se|year)$', extra: [...basicKeys, ...limitedColumns] }
        : { pattern: '^\\d{4}-.+-(estimate|estimate_se)$', extra: [...basicKeys] };

    const styleLevels = levels.some((level) => level.id === 'state') ? levels : [...levels, geotypeById('state')];
    const map = new maplibregl.Map({
        container,
        style: baseStyle(styleLevels),
        minZoom: MAP_MIN_ZOOM,
        maxZoom: MAP_MAX_ZOOM,
        bounds: state ? state.bbox : USA_BOUNDS,
        fitBoundsOptions: { padding: state ? 20 : 0 },
        dragRotate: false,
        pitchWithRotate: false,
        attributionControl: { compact: true, customAttribution: '<a href="https://maplibre.org/" target="_blank" rel="noopener">MapLibre</a>' },
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();

    const ui = {
        opacity: 100,
        dots: true,
        dotsUnavailable: new Set(),      // levels whose representative points failed to load
        unplaced: new Map(),             // level -> Set of area ids that have no representative point
        hovered: null,
        tooltip: null,
        popup: null,
        ready: false,
    };
    const stateFilter = state ? ['==', ['get', 'statefips'], state.fips] : null;
    const withState = (...conditions) => {
        const all = [stateFilter, ...conditions].filter(Boolean);
        return all.length === 0 ? null : all.length === 1 ? all[0] : ['all', ...all];
    };

    const listeners = [];
    const notify = (what) => listeners.forEach((listener) => listener(what));

    dotSettings.onPointsUnavailable = (geotypeId) => {
        ui.dotsUnavailable.add(geotypeId);
        if (ui.ready) { refresh(); notify('dots'); }
    };
    let unplacedTimer = null;
    dotSettings.onUnplaced = (geotypeId, ids) => {
        const known = ui.unplaced.get(geotypeId) || new Set();
        const before = known.size;
        ids.forEach((id) => known.add(id));
        ui.unplaced.set(geotypeId, known);
        if (known.size !== before && ui.ready) { clearTimeout(unplacedTimer); unplacedTimer = setTimeout(refresh, 250); }
    };

    map.addControl(new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }), 'top-right');
    map.addControl(new PanControl(), 'top-right');
    map.addControl(geocoderControl(), 'top-left');
    const opacityControl = new OpacityControl((value) => { ui.opacity = value; applyOpacity(); notify('opacity'); });
    map.addControl(opacityControl, 'bottom-left');

    const dotsActive = (level) => ui.dots && !ui.dotsUnavailable.has(level.id);

    /** Style condition, evaluated at the tile's zoom `z`: this area is drawn as a dot, not filled. */
    function sparseCondition(level, z) {
        const population = ['coalesce', ['get', 'population'], 0];
        const density = ['coalesce', ['get', 'popdens'], 0];
        const conditions = [
            ['>', population, 0],
            ['<=', density, rule.density],
            ['>=', ['/', population, ['max', density, 1e-6]], minDottedAreaKm2(level, z)],
        ];
        const unplaced = ui.unplaced.get(level.id);
        if (unplaced && unplaced.size) conditions.push(['!', ['in', ['get', 'fips'], ['literal', [...unplaced]]]]);
        return ['all', ...conditions];
    }

    /** Fill colour: the class colour, or transparent where the area is a dot at that zoom. */
    function fillColor(level, colors) {
        const steps = [];
        for (let z = 2; z < DOTS.maxZoom; z++) steps.push(z, ['case', sparseCondition(level, z), TRANSPARENT, colors]);
        return ['step', ['zoom'], ['case', sparseCondition(level, 1), TRANSPARENT, colors], ...steps, DOTS.maxZoom, colors];
    }

    /** Is this area drawn as a dot at the current zoom? (Same rule as the style and dot-tiles.js.) */
    function isDotted(properties, level) {
        const zoom = Math.floor(map.getZoom());
        if (!dotsActive(level) || zoom >= DOTS.maxZoom) return false;
        if (ui.unplaced.get(level.id)?.has(properties.fips)) return false;
        return isSparse(properties.population, properties.popdens, rule.density, minDottedAreaKm2(level, Math.max(1, zoom)));
    }

    function addDataLayers() {
        map.addImage('tv-nodata', hatchImage(), { pixelRatio: 2 });
        for (const level of levels) {
            const areas = { source: `areas-${level.id}`, 'source-layer': level.layer };
            const hidden = { visibility: 'none' };
            map.addLayer({ id: `fill-${level.id}`, type: 'fill', ...areas, layout: { ...hidden }, paint: { 'fill-color': TRANSPARENT, 'fill-antialias': false } }, 'context-top');
            map.addLayer({ id: `nodata-${level.id}`, type: 'fill', ...areas, layout: { ...hidden }, paint: { 'fill-pattern': 'tv-nodata' } }, 'context-top');
            map.addLayer({
                id: `outline-${level.id}`, type: 'line', ...areas, layout: { ...hidden },
                paint: {
                    'line-color': INK,
                    'line-width': 0.5,
                    'line-opacity': national
                        ? ['interpolate', ['linear'], ['zoom'], level.outlineFromZoom, 0, level.outlineFromZoom + 1.5, 0.3]
                        : ['interpolate', ['linear'], ['zoom'], Math.max(0, level.outlineFromZoom - 3), 0.12, level.outlineFromZoom, 0.35],
                },
            }, 'context-top');
            map.addLayer({
                id: `hover-${level.id}`, type: 'line', ...areas, layout: { ...hidden },
                paint: { 'line-color': '#111111', 'line-width': 2, 'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0] },
            }, 'context-top');
            // No maxzoom: tiles from zoom 8 on carry no dots, and a zoom-7 tile that still stands in
            // for a zoom-8 tile being loaded keeps showing its dots along with its fills.
            map.addLayer({
                id: `dots-${level.id}`, type: 'circle', ...areas, 'source-layer': `${level.layer}${DOT_LAYER_SUFFIX}`, layout: { ...hidden },
                paint: { 'circle-color': '#ffffff', 'circle-radius': dotRadius(level), 'circle-stroke-color': INK, 'circle-stroke-width': DOTS.strokeWidth },
                // State dots sit at state centres, exactly where the state names are drawn, so they go
                // above the names; at every other level the names stay on top.
            }, level.id === 'state' ? undefined : 'context-top');
        }

        // State lines: thin on the national map; on a state page the state itself gets a heavier outline.
        const states = { source: 'areas-state', 'source-layer': 'STATE' };
        map.addLayer({ id: 'state-lines', type: 'line', ...states, paint: { 'line-color': INK, 'line-opacity': national ? 0.75 : 0.35, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.4, 5, 0.8, 9, 1.4] } }, 'context-top');
        if (state) {
            map.addLayer({ id: 'state-outline', type: 'line', ...states, filter: ['==', ['get', 'fips'], state.fips], paint: { 'line-color': INK, 'line-width': 2.5 } }, 'context-top');
        }
    }

    /** The area under the pointer: a dot near it wins over the polygon beneath. */
    function areaAt(point) {
        const { level } = getSelection();
        if (!ui.ready || !level) return null;
        const dotsLayer = `dots-${level.id}`;
        if (dotsActive(level)) {
            const box = [[point.x - DOT_HIT_PADDING, point.y - DOT_HIT_PADDING], [point.x + DOT_HIT_PADDING, point.y + DOT_HIT_PADDING]];
            const dots = map.queryRenderedFeatures(box, { layers: [dotsLayer] });
            if (dots.length) {
                let best = null;
                let bestDistance = Infinity;
                for (const dot of dots) {
                    const at = map.project(dot.geometry.coordinates);
                    const distance = (at.x - point.x) ** 2 + (at.y - point.y) ** 2;
                    if (distance < bestDistance) { best = dot; bestDistance = distance; }
                }
                return { level, feature: best };
            }
        }
        const areas = map.queryRenderedFeatures(point, { layers: [`fill-${level.id}`] });
        return areas.length ? { level, feature: areas[0] } : null;
    }

    function setHover(level, feature) {
        const id = feature ? feature.id ?? feature.properties?.fips : undefined;
        const next = level && id !== undefined ? { source: `areas-${level.id}`, sourceLayer: level.layer, id } : null;
        if (ui.hovered && (!next || next.id !== ui.hovered.id || next.source !== ui.hovered.source)) {
            map.setFeatureState(ui.hovered, { hover: false });
            ui.hovered = null;
        }
        if (next && !ui.hovered) {
            map.setFeatureState(next, { hover: true });
            ui.hovered = next;
        }
    }

    function closeTooltip() {
        if (ui.tooltip) { ui.tooltip.remove(); ui.tooltip = null; }
    }

    /** What the tooltip, the popup and screen readers say about one area. */
    function describeArea(properties, level) {
        const { question, period } = getSelection();
        const shown = period === 'latest' || coversPeriod(question, period);
        const prefix = `${period}-${question.code}`;
        const value = shown ? displayValue(properties[`${prefix}-estimate`], question) : null;
        // "latest" is whichever period the data says is the most recent for this question
        const endYear = period === 'latest' ? properties[`${prefix}-year`] : period;
        // The published margin of error (a 95% range) is in the tables. The tiles carry only the
        // standard error, rounded to a whole point, so without a table the margin is approximate.
        const tableMargin = options.marginFor ? options.marginFor(properties.fips, question, period) : null;
        const standardError = properties[`${prefix}-estimate_se`];
        const approximate = tableMargin === null || tableMargin === undefined;
        // a standard error rounded to 0 means a margin under 1 point; say "about 1" rather than 0
        const margin = approximate ? (typeof standardError === 'number' ? Math.max(1, Math.round(1.96 * standardError)) : null) : tableMargin;
        const words = answerWords(question);
        let name = areaName(level.id, properties.name);
        if (national && level.id !== 'state') {
            const home = stateByFips(properties.statefips);
            if (home) name = `${name}, ${home.name}`;
        }
        return {
            name,
            question: question.text,
            result: value === null ? 'No data, or little or no population' : `${words.support}, ${periodLabel(endYear)}: ${formatEstimate(value, margin, { approximate })}`,
            reading: value === null ? '' : describeClass(value, question),
            note: question.note || '',
            dotted: value !== null && isDotted(properties, level),
        };
    }

    function showInfo(feature, lngLat, level, mode) {
        const info = describeArea(feature.properties, level);
        const node = document.createElement('div');
        node.className = 'tv-popup';
        const name = document.createElement('p');
        name.className = 'tv-popup-name';
        name.textContent = info.name;
        const question = document.createElement('p');
        question.className = 'tv-popup-question';
        question.textContent = `Question: ${info.question}`;
        const result = document.createElement('p');
        result.className = 'tv-popup-result';
        result.textContent = info.result;
        node.append(name, question, result);
        if (info.reading) {
            const reading = document.createElement('p');
            reading.className = 'tv-popup-reading';
            reading.textContent = `Of those who answered: ${info.reading}.`;
            node.append(reading);
        }
        if (mode === 'popup' && info.note) {
            const caveat = document.createElement('p');
            caveat.className = 'tv-popup-note';
            caveat.textContent = info.note;
            node.append(caveat);
        }
        if (info.dotted) {
            const note = document.createElement('p');
            note.className = 'tv-popup-note';
            note.textContent = 'Sparsely populated: shown as a dot in the outlined area.';
            node.append(note);
        }
        const maxWidth = window.innerWidth >= 600 ? '400px' : '70%';
        closeTooltip();
        if (mode === 'tooltip') {
            ui.tooltip = new maplibregl.Popup({ maxWidth, closeButton: false, closeOnClick: false, className: 'tv-tooltip', offset: 12 })
                .setLngLat(lngLat).setDOMContent(node).addTo(map);
        } else {
            if (ui.popup) ui.popup.remove();
            ui.popup = new maplibregl.Popup({ maxWidth, className: 'tv-clicked' }).setLngLat(lngLat).setDOMContent(node).addTo(map);
        }
    }

    map.on('mousemove', (event) => {
        const hit = areaAt(event.point);
        setHover(hit && hit.level, hit && hit.feature);
        if (!hit) { closeTooltip(); return; }
        if (!(ui.popup && ui.popup.isOpen())) showInfo(hit.feature, event.lngLat, hit.level, 'tooltip');
    });
    map.on('mouseout', () => { closeTooltip(); setHover(null, null); });
    map.on('click', (event) => {
        const hit = areaAt(event.point);
        if (hit) showInfo(hit.feature, event.lngLat, hit.level, 'popup');
    });

    function applyOpacity() {
        if (!ui.ready) return;
        const opacity = ui.opacity / 100;
        for (const level of levels) {
            map.setPaintProperty(`fill-${level.id}`, 'fill-opacity', opacity);
            map.setPaintProperty(`nodata-${level.id}`, 'fill-opacity', opacity);
            map.setPaintProperty(`dots-${level.id}`, 'circle-opacity', opacity);
            map.setPaintProperty(`dots-${level.id}`, 'circle-stroke-opacity', opacity * 0.8);
        }
    }

    /** Bring the layers in line with the current question, level, period and settings. */
    function refresh() {
        if (!ui.ready) return;
        const { question, level, period } = getSelection();
        // A period this entry is limited away from is drawn as "no data" (the attribute name matches
        // nothing). Otherwise the data decides: an area without the attribute is hatched.
        const attribute = period === 'latest' || coversPeriod(question, period) ? `${period}-${question.code}-estimate` : 'not-available';
        for (const other of levels) {
            const selected = other.id === level.id;
            const visibility = selected ? 'visible' : 'none';
            for (const prefix of ['fill', 'nodata', 'outline', 'hover', 'dots']) map.setLayoutProperty(`${prefix}-${other.id}`, 'visibility', visibility);
        }
        const dots = dotsActive(level);
        const colors = colorExpression(attribute, question);
        map.setFilter(`fill-${level.id}`, withState());
        map.setFilter(`outline-${level.id}`, withState());
        map.setFilter(`hover-${level.id}`, withState());
        map.setPaintProperty(`fill-${level.id}`, 'fill-color', dots ? fillColor(level, colors) : colors);
        // No data is always shown the same way: hatched, never as a dot.
        map.setFilter(`nodata-${level.id}`, withState(['!', ['has', attribute]]));
        // Dots switched off are filtered out rather than hidden: a filter, like the fill colours, takes
        // effect when each tile is next laid out, so the dots and the fills change in the same frame and
        // a sparse area is never left with neither.
        map.setFilter(`dots-${level.id}`, dots ? withState(['has', attribute]) : NO_FEATURES);
        map.setPaintProperty(`dots-${level.id}`, 'circle-color', colorExpression(attribute, question));
        closeTooltip();
        if (ui.popup) { ui.popup.remove(); ui.popup = null; }
        if (ui.hovered) { map.setFeatureState(ui.hovered, { hover: false }); ui.hovered = null; }
        applyOpacity();
    }

    // Place names from zoom 8: fetched the first time the map gets close to that zoom, once the style
    // (with the source they go into) exists.
    let placeLabels = null;
    function loadPlaceLabels() {
        if (placeLabels || !ui.ready || map.getZoom() < PLACE_LABELS_FROM - 0.5) return;
        placeLabels = fetch(`${dotSettings.assetBase}data/labels/places.json`)
            .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
            .then((table) => {
                const features = table.name.map((name, i) => ({
                    type: 'Feature',
                    geometry: { type: 'Point', coordinates: [table.lon[i], table.lat[i]] },
                    properties: { name, population: table.population[i] },
                }));
                map.getSource('place-labels').setData({ type: 'FeatureCollection', features });
            })
            .catch((error) => {
                // without the file, keep the background map's city names at every zoom
                console.warn(`Place names could not be loaded (${error.message}); using the background map's.`);
                map.setLayerZoomRange('label-city', 3, 24);
            });
    }
    map.on('zoomend', loadPlaceLabels);

    // The map credit starts open, as MapLibre shows it, and folds to its (i) button at the first move
    // of the map or after a few seconds. While open it is kept clear of the opacity control (site.css).
    map.once('load', () => {
        const credit = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
        const fold = () => credit?.classList.remove('maplibregl-compact-show');
        map.once('movestart', fold);
        setTimeout(fold, 6000);
    });

    // "Loading" chip: the national views pull tens of megabytes of tiles, so say that work is under way.
    const loadingChip = document.createElement('div');
    loadingChip.className = 'tv-map-loading';
    loadingChip.setAttribute('role', 'status');
    loadingChip.textContent = 'Loading map data…';
    loadingChip.hidden = true;
    map.getContainer().append(loadingChip);
    let loadingTimer = null;
    const setLoading = (busy) => {
        clearTimeout(loadingTimer);
        if (busy) loadingTimer = setTimeout(() => { loadingChip.hidden = false; }, 400);   // skip the flash on quick loads
        else loadingChip.hidden = true;
    };
    map.on('dataloading', () => setLoading(true));
    map.on('idle', () => setLoading(false));

    // Add the data layers as soon as the style is in place, not on "load": that event waits for
    // every tile of the background map, and the opinion data should not depend on that provider.
    map.once('style.load', () => {
        addDataLayers();
        ui.ready = true;
        refresh();
        loadPlaceLabels();
        notify('ready');
    });
    map.on('moveend', () => notify('move'));
    map.on('error', (event) => {
        // A failed background-map request must not take the data layers down with it.
        if (event && event.error) console.warn('Map:', event.error.message || event.error);
    });

    return {
        map,
        refresh,
        /** @param {(what: 'ready'|'move'|'opacity'|'dots') => void} listener */
        onChange(listener) { listeners.push(listener); },
        whenReady(callback) { if (ui.ready) callback(); else listeners.push((what) => { if (what === 'ready') callback(); }); },
        getOpacity: () => ui.opacity,
        setOpacity(value) { opacityControl.set(value); ui.opacity = opacityControl.value; applyOpacity(); },
        getDots: () => ui.dots,
        dotsAvailable: (level) => !ui.dotsUnavailable.has(level.id),
        /** The dot rule on this page, for the explanation under the map. */
        dotRule: () => ({ ...rule }),
        setDots(enabled) {
            ui.dots = Boolean(enabled);
            refresh();
            notify('dots');
        },
        fitTo(bbox, padding = 30) { map.fitBounds(bbox, { linear: true, animate: false, padding }); },
        describeArea,
    };
}

export { GEOTYPES, MAP_MAX_ZOOM };
