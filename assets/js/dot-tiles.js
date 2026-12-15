// Turns a polygon vector tile into a "dot tile": one point per sparsely populated area, placed at
// that area's representative point, carrying the same attributes as the polygon it stands for.
//
// Why this exists: the published tiles hold polygons only. A map layer cannot draw "one circle per
// polygon" from them, because a polygon that spans several tiles is cut into several pieces and
// would get several circles. So each area's point is fixed ahead of time (assets/data/points), and
// here a point is emitted only in the one tile that contains it. The attribute tables of the tile
// are copied byte-for-byte, so the dots can be coloured with exactly the same style expressions as
// the polygons, straight from the live data.
//
// The map appends the dot layer to the polygon tile it was made from (two vector tiles concatenated
// are one valid tile holding both layers), so the polygons and their dots always travel together.
//
// This file is plain JavaScript with no dependencies; it runs in the browser and in Node (tests).

// ---- protobuf reading -------------------------------------------------------------------------

class Reader {
    constructor(bytes, pos = 0, end = bytes.length) {
        this.bytes = bytes;
        this.pos = pos;
        this.end = end;
    }

    /** Unsigned varint. Values in these tiles (indexes, lengths, tags) fit in 32 bits; longer ones are skipped safely. */
    varint() {
        const bytes = this.bytes;
        let result = 0;
        let shift = 0;
        let byte;
        do {
            if (this.pos >= this.end) throw new Error('Truncated tile data');
            byte = bytes[this.pos++];
            if (shift < 32) result += (byte & 0x7f) * 2 ** shift;   // multiplication avoids 32-bit sign overflow
            shift += 7;
        } while (byte >= 0x80);
        return result;
    }

    skip(wireType) {
        if (wireType === 0) { while (this.bytes[this.pos++] >= 0x80); }
        else if (wireType === 1) this.pos += 8;
        else if (wireType === 2) { const length = this.varint(); this.pos += length; }
        else if (wireType === 5) this.pos += 4;
        else throw new Error(`Unsupported wire type ${wireType}`);
        if (this.pos > this.end) throw new Error('Truncated tile data');
    }
}

const utf8 = new TextDecoder('utf-8');

/** Decode one entry of a layer's value table (string / float / double / int / uint / sint / bool). */
function decodeValue(bytes, start, end) {
    const reader = new Reader(bytes, start, end);
    let value = null;
    while (reader.pos < end) {
        const key = reader.varint();
        const field = key >> 3;
        const wireType = key & 7;
        if (field === 1 && wireType === 2) {
            const length = reader.varint();
            value = utf8.decode(bytes.subarray(reader.pos, reader.pos + length));
            reader.pos += length;
        } else if (field === 2 && wireType === 5) {
            value = new DataView(bytes.buffer, bytes.byteOffset + reader.pos, 4).getFloat32(0, true);
            reader.pos += 4;
        } else if (field === 3 && wireType === 1) {
            value = new DataView(bytes.buffer, bytes.byteOffset + reader.pos, 8).getFloat64(0, true);
            reader.pos += 8;
        } else if ((field === 4 || field === 5) && wireType === 0) {
            value = reader.varint();
        } else if (field === 6 && wireType === 0) {
            const raw = reader.varint();
            value = raw % 2 === 1 ? -(raw + 1) / 2 : raw / 2;
        } else if (field === 7 && wireType === 0) {
            value = reader.varint() !== 0;
        } else {
            reader.skip(wireType);
        }
    }
    return value;
}

/**
 * The attributes of every feature in a vector tile, without geometry.
 * @returns {Array<Record<string, string|number|boolean>>}
 */
export function readTileProperties(tileBytes) {
    const rows = [];
    const tile = new Reader(tileBytes);
    while (tile.pos < tile.end) {
        const tag = tile.varint();
        if (tag >> 3 !== 3 || (tag & 7) !== 2) { tile.skip(tag & 7); continue; }
        const layerEnd = tile.varint() + tile.pos;
        const layer = new Reader(tileBytes, tile.pos, layerEnd);
        const keys = [];
        const values = [];
        const featureTags = [];
        while (layer.pos < layerEnd) {
            const key = layer.varint();
            const field = key >> 3;
            const wireType = key & 7;
            if (wireType !== 2) { layer.skip(wireType); continue; }
            const length = layer.varint();
            const start = layer.pos;
            layer.pos += length;
            if (field === 3) keys.push(utf8.decode(tileBytes.subarray(start, layer.pos)));
            else if (field === 4) values.push(decodeValue(tileBytes, start, layer.pos));
            else if (field === 2) {
                const feature = new Reader(tileBytes, start, layer.pos);
                while (feature.pos < feature.end) {
                    const fkey = feature.varint();
                    if (fkey >> 3 === 2 && (fkey & 7) === 2) {
                        const tagsLength = feature.varint();
                        featureTags.push([feature.pos, feature.pos + tagsLength]);
                        feature.pos += tagsLength;
                    } else feature.skip(fkey & 7);
                }
            }
        }
        for (const [start, end] of featureTags) {
            const props = {};
            const pairs = new Reader(tileBytes, start, end);
            while (pairs.pos < end) {
                const k = pairs.varint();
                const v = pairs.varint();
                props[keys[k]] = values[v];
            }
            rows.push(props);
        }
        tile.pos = layerEnd;
    }
    return rows;
}

// ---- protobuf writing -------------------------------------------------------------------------

class Writer {
    constructor(capacity = 1024) {
        this.bytes = new Uint8Array(capacity);
        this.length = 0;
    }

    ensure(extra) {
        if (this.length + extra <= this.bytes.length) return;
        let capacity = this.bytes.length * 2;
        while (capacity < this.length + extra) capacity *= 2;
        const grown = new Uint8Array(capacity);
        grown.set(this.bytes.subarray(0, this.length));
        this.bytes = grown;
    }

    varint(value) {
        this.ensure(10);
        while (value > 0x7f) {
            this.bytes[this.length++] = (value % 128) | 0x80;
            value = Math.floor(value / 128);
        }
        this.bytes[this.length++] = value;
    }

    raw(source, start, end) {
        this.ensure(end - start);
        this.bytes.set(source.subarray(start, end), this.length);
        this.length += end - start;
    }

    finish() {
        return this.bytes.slice(0, this.length);
    }
}

const zigzag = (n) => (n < 0 ? -n * 2 - 1 : n * 2);
const varintSize = (value) => { let size = 1; while (value > 0x7f) { size++; value = Math.floor(value / 128); } return size; };

// ---- geometry helpers -------------------------------------------------------------------------

/** Longitude / latitude to Web-Mercator "world" coordinates in [0, 1). */
export function lonLatToWorld(lon, lat) {
    const clampedLat = Math.max(-85.051129, Math.min(85.051129, lat));
    const radians = (clampedLat * Math.PI) / 180;
    return [
        (lon + 180) / 360,
        (1 - Math.log(Math.tan(radians) + 1 / Math.cos(radians)) / Math.PI) / 2,
    ];
}

/**
 * Index of representative points for one geographic level.
 * @param {{fips: string[], lon: number[], lat: number[]}} table  contents of assets/data/points/<level>.json
 */
export function buildPointIndex(table) {
    const count = table.fips.length;
    const worldX = new Float64Array(count);
    const worldY = new Float64Array(count);
    const lookup = new Map();
    for (let i = 0; i < count; i++) {
        const [x, y] = lonLatToWorld(table.lon[i], table.lat[i]);
        worldX[i] = x;
        worldY[i] = y;
        lookup.set(table.fips[i], i);
    }
    return { count, worldX, worldY, lookup };
}

/**
 * A keepKey function (which attributes a dot carries) from a plain description that can also be
 * sent to a worker: { pattern: regular expression source, extra: [attribute names] }.
 */
export function keepKeyFrom(rule) {
    if (!rule) return () => true;
    const pattern = rule.pattern ? new RegExp(rule.pattern) : null;
    const extra = new Set(rule.extra || []);
    return (key) => extra.has(key) || (pattern !== null && pattern.test(key));
}

// ---- which areas become dots ---------------------------------------------------------------------

/**
 * The rule for drawing an area as a dot. The map's style expressions (map.js) apply the same test,
 * so a dotted area is never also filled, and a filled one never also dotted.
 *   - it has residents (an area without them has no estimate and is shown as "no data"),
 *   - its density is at or below `maxDensity` people per square km,
 *   - its land area (population / density) is at least `minArea` square km, so the dot is smaller.
 */
export function isSparse(population, density, maxDensity, minArea) {
    if (!(typeof population === 'number' && population > 0)) return false;
    const perKm2 = typeof density === 'number' ? density : 0;
    if (!(perKm2 <= maxDensity)) return false;
    return population / Math.max(perKm2, 1e-6) >= minArea;
}

// ---- the transform ----------------------------------------------------------------------------

/**
 * @param {Uint8Array} tileBytes   an uncompressed Mapbox Vector Tile holding polygons
 * @param {object} options
 * @param {number} options.z @param {number} options.x @param {number} options.y  tile address
 * @param {ReturnType<typeof buildPointIndex>} options.points  representative points for this level
 * @param {number} options.maxDensity   areas with popdens <= this become dots ...
 * @param {number} [options.minArea]    ... if their land area is at least this many square km (default 0)
 * @param {(key: string) => boolean} [options.keepKey]  which attributes to carry over (default: all)
 * @param {string} [options.idKey]  attribute holding the area id (default "fips")
 * @param {string} [options.densityKey]  attribute holding people per square km (default "popdens")
 * @param {string} [options.populationKey]  attribute holding the number of residents (default "population")
 * @param {string} [options.layerSuffix]  appended to the layer's name (default: none, same name). With a
 *   suffix the result can be appended to the polygon tile to make one tile with both layers.
 * @returns {{bytes: Uint8Array, dots: number, sparse: number, unplaced: string[]}}
 *   bytes: the dot tile; dots: points written; sparse: sparse areas seen in this tile;
 *   unplaced: ids of sparse areas that have no representative point on file (should be empty).
 */
export function buildDotTile(tileBytes, options) {
    const { z, x, y, points, maxDensity } = options;
    const keepKey = options.keepKey || (() => true);
    const idKey = options.idKey || 'fips';
    const densityKey = options.densityKey || 'popdens';
    const populationKey = options.populationKey || 'population';
    const minArea = options.minArea || 0;
    const suffix = options.layerSuffix ? new TextEncoder().encode(options.layerSuffix) : null;
    const out = new Writer(Math.max(1024, tileBytes.length >> 2));
    const result = { bytes: null, dots: 0, sparse: 0, unplaced: [] };
    const scale = 2 ** z;

    const tile = new Reader(tileBytes);
    while (tile.pos < tile.end) {
        const tag = tile.varint();
        if (tag >> 3 !== 3 || (tag & 7) !== 2) { tile.skip(tag & 7); continue; }
        const layerLength = tile.varint();
        const layerEnd = tile.pos + layerLength;

        // Pass 1: find where everything in the layer is. Features come before the key and value
        // tables in tiles written by tippecanoe, so nothing can be interpreted until this is done.
        const layer = new Reader(tileBytes, tile.pos, layerEnd);
        const featureRanges = [];
        const keys = [];
        const keyRanges = [];      // byte ranges of the complete "keys" fields (tag + length + payload)
        const valueStarts = [];
        const valueEnds = [];
        const valueFieldRanges = [];
        let extent = 4096;
        let nameRange = null;
        let versionRange = null;
        let extentRange = null;
        while (layer.pos < layerEnd) {
            const fieldStart = layer.pos;
            const key = layer.varint();
            const field = key >> 3;
            const wireType = key & 7;
            if (wireType === 2) {
                const length = layer.varint();
                const payloadStart = layer.pos;
                layer.pos += length;
                if (field === 2) featureRanges.push(payloadStart, layer.pos);
                else if (field === 3) { keys.push(utf8.decode(tileBytes.subarray(payloadStart, layer.pos))); keyRanges.push(fieldStart, layer.pos); }
                else if (field === 4) { valueStarts.push(payloadStart); valueEnds.push(layer.pos); valueFieldRanges.push(fieldStart, layer.pos); }
                else if (field === 1) nameRange = [fieldStart, layer.pos];
            } else if (wireType === 0) {
                const value = layer.varint();
                if (field === 5) { extent = value; extentRange = [fieldStart, layer.pos]; }
                else if (field === 15) versionRange = [fieldStart, layer.pos];
            } else {
                layer.skip(wireType);
            }
        }
        tile.pos = layerEnd;

        const idKeyIndex = keys.indexOf(idKey);
        const densityKeyIndex = keys.indexOf(densityKey);
        const populationKeyIndex = keys.indexOf(populationKey);
        if (idKeyIndex < 0) continue;   // not one of our layers
        const keep = keys.map((key) => key === idKey || key === densityKey || key === populationKey || keepKey(key));
        const decoded = new Map();
        const valueAt = (index) => {
            let value = decoded.get(index);
            if (value === undefined) {
                value = decodeValue(tileBytes, valueStarts[index], valueEnds[index]);
                decoded.set(index, value);
            }
            return value;
        };

        // Pass 2: write one point feature per sparse area whose representative point is in this tile.
        const features = new Writer(4096);
        const tags = new Writer(2048);
        for (let f = 0; f < featureRanges.length; f += 2) {
            const feature = new Reader(tileBytes, featureRanges[f], featureRanges[f + 1]);
            let tagsStart = -1;
            let tagsEnd = -1;
            while (feature.pos < feature.end) {
                const key = feature.varint();
                const field = key >> 3;
                const wireType = key & 7;
                if (field === 2 && wireType === 2) {
                    const length = feature.varint();
                    tagsStart = feature.pos;
                    tagsEnd = feature.pos + length;
                    feature.pos = tagsEnd;
                } else {
                    feature.skip(wireType);
                }
            }
            if (tagsStart < 0) continue;

            // find this feature's id, density and population (they come first, so stop early)
            const scan = new Reader(tileBytes, tagsStart, tagsEnd);
            let idValueIndex = -1;
            let densityValueIndex = -1;
            let populationValueIndex = -1;
            while (scan.pos < tagsEnd && (idValueIndex < 0 || densityValueIndex < 0 || populationValueIndex < 0)) {
                const keyIndex = scan.varint();
                const valueIndex = scan.varint();
                if (keyIndex === idKeyIndex) idValueIndex = valueIndex;
                else if (keyIndex === densityKeyIndex) densityValueIndex = valueIndex;
                else if (keyIndex === populationKeyIndex) populationValueIndex = valueIndex;
            }
            if (idValueIndex < 0) continue;
            const population = populationValueIndex < 0 ? null : valueAt(populationValueIndex);
            const density = densityValueIndex < 0 ? null : valueAt(densityValueIndex);
            if (!isSparse(population, density, maxDensity, minArea)) continue;
            result.sparse++;

            const id = String(valueAt(idValueIndex));
            const pointIndex = points.lookup.get(id);
            if (pointIndex === undefined) { result.unplaced.push(id); continue; }
            const px = Math.floor((points.worldX[pointIndex] * scale - x) * extent);
            const py = Math.floor((points.worldY[pointIndex] * scale - y) * extent);
            if (px < 0 || px >= extent || py < 0 || py >= extent) continue;   // the point lives in another tile

            // copy the attribute pairs we keep
            tags.length = 0;
            const copy = new Reader(tileBytes, tagsStart, tagsEnd);
            while (copy.pos < tagsEnd) {
                const pairStart = copy.pos;
                const keyIndex = copy.varint();
                copy.varint();
                if (keep[keyIndex]) tags.raw(tileBytes, pairStart, copy.pos);
            }

            const geometryX = zigzag(px);
            const geometryY = zigzag(py);
            const geometryLength = 1 + varintSize(geometryX) + varintSize(geometryY);
            const featureLength = 1 + varintSize(tags.length) + tags.length   // tags (field 2)
                + 2                                                           // type = POINT (field 3)
                + 1 + 1 + geometryLength;                                     // geometry (field 4)
            features.varint((2 << 3) | 2);       // layer field 2: feature
            features.varint(featureLength);
            features.varint((2 << 3) | 2);       // feature field 2: tags, packed
            features.varint(tags.length);
            features.raw(tags.bytes, 0, tags.length);
            features.varint((3 << 3) | 0);       // feature field 3: geometry type
            features.varint(1);                  // POINT
            features.varint((4 << 3) | 2);       // feature field 4: geometry, packed
            features.varint(geometryLength);
            features.varint(9);                  // MoveTo, count 1
            features.varint(geometryX);
            features.varint(geometryY);
            result.dots++;
        }
        if (features.length === 0) continue;   // no dots from this layer

        // the layer's name, with the suffix if one was asked for
        let nameField = null;
        if (nameRange) {
            const name = new Reader(tileBytes, nameRange[0], nameRange[1]);
            name.varint();
            const length = name.varint();
            const nameBytes = tileBytes.subarray(name.pos, name.pos + length);
            if (suffix) {
                const field = new Writer(16 + length + suffix.length);
                field.varint((1 << 3) | 2);
                field.varint(length + suffix.length);
                field.raw(nameBytes, 0, nameBytes.length);
                field.raw(suffix, 0, suffix.length);
                nameField = field.finish();
            } else {
                nameField = tileBytes.subarray(nameRange[0], nameRange[1]);
            }
        }

        // assemble the output layer: same name (plus suffix), version, extent, key table and value table
        let layerSize = features.length;
        if (nameField) layerSize += nameField.length;
        if (versionRange) layerSize += versionRange[1] - versionRange[0];
        if (extentRange) layerSize += extentRange[1] - extentRange[0];
        for (let i = 0; i < keyRanges.length; i += 2) layerSize += keyRanges[i + 1] - keyRanges[i];
        for (let i = 0; i < valueFieldRanges.length; i += 2) layerSize += valueFieldRanges[i + 1] - valueFieldRanges[i];
        out.varint((3 << 3) | 2);
        out.varint(layerSize);
        if (versionRange) out.raw(tileBytes, versionRange[0], versionRange[1]);
        if (nameField) out.raw(nameField, 0, nameField.length);
        out.raw(features.bytes, 0, features.length);
        for (let i = 0; i < keyRanges.length; i += 2) out.raw(tileBytes, keyRanges[i], keyRanges[i + 1]);
        for (let i = 0; i < valueFieldRanges.length; i += 2) out.raw(tileBytes, valueFieldRanges[i], valueFieldRanges[i + 1]);
        if (extentRange) out.raw(tileBytes, extentRange[0], extentRange[1]);
    }

    result.bytes = out.finish();
    return result;
}
