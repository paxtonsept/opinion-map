// Adds the dot layer to polygon tiles away from the page's main thread, so that panning and hovering
// stay smooth while a view with thousands of ZIP Codes loads. map.js sends one tile per message and
// gets back the tile with its dot layer appended (see dot-tiles.js); if this worker cannot run, map.js
// does the same work itself.

import { buildDotTile, buildPointIndex, keepKeyFrom } from './dot-tiles.js';

const pointTables = new Map();   // points file address -> Promise<point index | null>
function loadPoints(url) {
    if (!pointTables.has(url)) {
        pointTables.set(url, fetch(url)
            .then((response) => { if (!response.ok) throw new Error(`HTTP ${response.status}`); return response.json(); })
            .then((table) => buildPointIndex(table))
            .catch(() => null));
    }
    return pointTables.get(url);
}

const keepers = new Map();       // attribute rule (as JSON) -> keepKey function

self.onmessage = async ({ data }) => {
    const { id, bytes, z, x, y, pointsUrl, maxDensity, minArea, keep, layerSuffix } = data;
    try {
        const points = await loadPoints(pointsUrl);
        if (!points) {
            self.postMessage({ id, bytes, pointsMissing: true }, [bytes.buffer]);
            return;
        }
        const rule = JSON.stringify(keep);
        if (!keepers.has(rule)) keepers.set(rule, keepKeyFrom(keep));
        const built = buildDotTile(bytes, { z, x, y, points, maxDensity, minArea, keepKey: keepers.get(rule), layerSuffix });
        let out = bytes;
        if (built.bytes.length) {
            // two vector tiles laid end to end are one tile holding the layers of both
            out = new Uint8Array(bytes.length + built.bytes.length);
            out.set(bytes, 0);
            out.set(built.bytes, bytes.length);
        }
        self.postMessage({ id, bytes: out, unplaced: built.unplaced }, [out.buffer]);
    } catch (error) {
        // send the polygons back untouched; the page then builds this tile itself (map.js withDotsHere)
        self.postMessage({ id, bytes, error: String((error && error.message) || error) }, [bytes.buffer]);
    }
};
