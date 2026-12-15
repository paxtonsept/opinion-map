// Site-wide configuration: where the data lives, the geographic levels, the time periods and the states.
// Everything here is plain data so the build scripts (Node) and the pages (browser) can share it.

export const SITE = {
    // An independent site: its own name, with the source of the estimates named beside it on every
    // page, so nobody takes it for the TrueViews team's own site.
    name: 'Opinion Map',
    edition: 'Unofficial redesign',
    editionSource: 'TrueViews data',   // shown after the edition where there is room
    originalUrl: 'https://trueviews.org/',
    // No feedback address. The TrueViews team does not run this site, so visitors' messages must not
    // go to them; to make the "Send Feedback" mail link work, give { to, cc, bcc, subject } here.
    feedback: null,
};

// The published estimates: nine vector-tile archives (PMTiles) plus one CSV table per state and level.
export const DATA_BASE = 'https://dngd4vlxpflqq.cloudfront.net';
// The storage bucket behind that CDN address (the original site's code names it as its alternative).
// Used only when a request to the CDN fails: the CDN can hold a cached copy of a file that browsers
// are refused (one saved from a request that was not made by a browser), and the bucket never does.
export const DATA_FALLBACK_BASE = 'https://true-views.s3.us-west-1.amazonaws.com';
export const archiveUrl = (geotype, base = DATA_BASE) => `${base}/nationwide-${geotype}.pmtiles`;
export const tableUrl = (stateFips, geotype, base = DATA_BASE) => `${base}/${stateFips}-${geotype.toUpperCase()}.csv`;

// Background map: OpenFreeMap vector tiles (OpenMapTiles schema, no API key). Only water, the national
// border and place names are drawn from it - no roads.
export const BASEMAP = {
    tilejson: 'https://tiles.openfreemap.org/planet',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
};

// Geographic levels, in the order of the button bar.
//   dotScale: how much larger than the base size a dot is drawn at this level (fewer, larger areas get larger dots)
//   outlineFromZoom: the zoom at which hairline area boundaries fade in on the national map
export const GEOTYPES = [
    { id: 'zcta', layer: 'ZCTA', button: 'ZIP Code', singular: 'ZIP Code', plural: 'ZIP Codes', dotScale: 1.0, outlineFromZoom: 9 },
    { id: 'place', layer: 'PLACE', button: 'City/Town', singular: 'city or town', plural: 'cities and towns', dotScale: 1.0, outlineFromZoom: 9 },
    { id: 'cousub', layer: 'COUSUB', button: 'County Subdivision', singular: 'county subdivision', plural: 'county subdivisions', dotScale: 1.0, outlineFromZoom: 9 },
    { id: 'county', layer: 'COUNTY', button: 'County', singular: 'county', plural: 'counties', dotScale: 1.3, outlineFromZoom: 6 },
    { id: 'state', layer: 'STATE', button: 'State', singular: 'state', plural: 'states', dotScale: 3.6, outlineFromZoom: 0, nationalOnly: true },
    { id: 'unsd', layer: 'UNSD', button: 'School District', singular: 'school district', plural: 'school districts', dotScale: 1.1, outlineFromZoom: 8 },
    { id: 'sldl', layer: 'SLDL', button: 'State Lower House', singular: 'state lower house district', plural: 'state lower house districts', dotScale: 1.25, outlineFromZoom: 7, districtVintage: '2023-2024 State Lower House Districts' },
    { id: 'sldu', layer: 'SLDU', button: 'State Upper House', singular: 'state upper house district', plural: 'state upper house districts', dotScale: 1.5, outlineFromZoom: 6, districtVintage: '2023-2024 State Upper House Districts' },
    { id: 'cd', layer: 'CD', button: 'Congress', singular: 'congressional district', plural: 'congressional districts', dotScale: 2.4, outlineFromZoom: 4, districtVintage: '2023-2024 Congressional Districts' },
];
export const geotypeById = (id) => GEOTYPES.find((g) => g.id === id);

// ---- dots for sparsely populated areas -----------------------------------------------------------
// On a map an area's size shows its land, not its people. An area is drawn as one dot, instead of
// being filled in, when all of these hold:
//   - it is sparse: fewer people per square km than a quarter of the average for the region the page
//     shows (the country, or the state), and never more than a quarter of the national average.
//     Nationally that cut is 9 people per square km: at county level such areas are three-fifths of
//     the land and under 4% of the people;
//   - it is at least as large on screen as its dot, outline included, at every moment the map shows
//     tiles of that zoom (checked at the start of the zoom band, where areas are drawn smallest, and
//     at the latitude of the southern tip of Florida and Texas, where they are drawn smallest), so
//     the dot really does take up less room;
//   - the map is zoomed out (below `maxZoom`); zoomed in, every area is filled.
export const US_DENSITY = 36.2;   // people per square km of land, from the state-level data
export const DOTS = {
    densityShare: 4,
    maxZoom: 8,
    minAreaFactor: 1,             // area on screen / dot on screen, at the least favourable moment
    referenceLatitude: 25,        // the southern edge of the lower 48; areas further north are drawn larger (Web Mercator)
    strokeWidth: 1,               // pixels of outline drawn outside the dot's radius
    radiusStops: [[2, 1.6], [4, 2.3], [6, 3.2], [8, 4.2], [10, 5.4], [13, 6.5]],   // [zoom, pixels] before dotScale
    maxRadius: 11,
};

/** The density (people per square km) at or below which an area counts as sparse on a page. */
export function sparseDensity(state = null) {
    const national = US_DENSITY / DOTS.densityShare;
    const cut = state ? Math.min(national, state.density / DOTS.densityShare) : national;
    return Number(cut.toPrecision(2));
}

/** The same cut-off, with what it is a quarter of ("the national average" or the state's), for the page's text. */
export function sparseRule(state = null) {
    const density = sparseDensity(state);
    const stateBased = Boolean(state) && state.density / DOTS.densityShare < US_DENSITY / DOTS.densityShare;
    return { density, basis: stateBased ? `${state.name}’s average` : 'the national average', maxZoom: DOTS.maxZoom };
}

/** Radius in pixels of a level's dot at a zoom (straight-line interpolation between the stops). */
export function dotRadiusAt(level, zoom) {
    const stops = DOTS.radiusStops;
    let radius = stops[stops.length - 1][1];
    if (zoom <= stops[0][0]) radius = stops[0][1];
    else {
        for (let i = 1; i < stops.length; i++) {
            if (zoom <= stops[i][0]) {
                const [z0, r0] = stops[i - 1];
                const [z1, r1] = stops[i];
                radius = r0 + ((zoom - z0) / (z1 - z0)) * (r1 - r0);
                break;
            }
        }
    }
    return Math.min(DOTS.maxRadius, radius * level.dotScale);
}

/**
 * The smallest land area (square km) that is dotted while the map shows tiles of zoom `tileZoom`
 * (map zoom from tileZoom up to tileZoom + 1). Smaller areas are filled: their dot would be the bigger
 * mark. Over that band an area's size on screen grows fourfold while its dot grows by a fifth at most,
 * so the start of the band is the least favourable moment, and that is where it is checked.
 */
export function minDottedAreaKm2(level, tileZoom) {
    const pixelsPerKm = (512 * 2 ** tileZoom) / (40075.017 * Math.cos((DOTS.referenceLatitude * Math.PI) / 180));
    const dotArea = Math.PI * (dotRadiusAt(level, tileZoom) + DOTS.strokeWidth) ** 2;
    return Number(((DOTS.minAreaFactor * dotArea) / pixelsPerKm ** 2).toPrecision(3));
}

// Estimates are pooled over presidential terms; each period is named by its last year.
export const PERIODS = [2012, 2016, 2020, 2024];
export const periodLabel = (endYear) => `${Number(endYear) - 3}–${Number(endYear)}`;

export const USA_BOUNDS = [[-125.398, 23.946], [-66.471, 49.625]];
export const MAP_MIN_ZOOM = 2;
export const MAP_MAX_ZOOM = 14;

// Not every state has every level: Nebraska has one legislative chamber, DC has only ZIP Codes,
// and six states are a single at-large congressional district.
export const STATES = [
    { name: 'Alabama', slug: 'alabama', fips: '01', density: 38.3, abbr: 'AL', bbox: [[-88.473227, 30.223334], [-84.88908, 35.008028]] },
    { name: 'Alaska', slug: 'alaska', fips: '02', density: 0.4947, abbr: 'AK', bbox: [[-179.148909, 51.214183], [-131.6461, 71.365162]], atLarge: true },
    { name: 'Arizona', slug: 'arizona', fips: '04', density: 24.29, abbr: 'AZ', bbox: [[-114.81651, 31.332177], [-109.045223, 37.00426]] },
    { name: 'Arkansas', slug: 'arkansas', fips: '05', density: 22.36, abbr: 'AR', bbox: [[-94.617919, 33.004106], [-89.644395, 36.4996]] },
    { name: 'California', slug: 'california', fips: '06', density: 97.94, abbr: 'CA', bbox: [[-124.409591, 32.534156], [-114.131211, 42.009518]] },
    { name: 'Colorado', slug: 'colorado', fips: '08', density: 21.51, abbr: 'CO', bbox: [[-109.060253, 36.992426], [-102.041524, 41.003444]] },
    { name: 'Connecticut', slug: 'connecticut', fips: '09', density: 287.5, abbr: 'CT', bbox: [[-73.727775, 40.980144], [-71.786994, 42.050587]] },
    { name: 'Delaware', slug: 'delaware', fips: '10', density: 196.2, abbr: 'DE', bbox: [[-75.788658, 38.451013], [-75.048939, 39.839007]], atLarge: true },
    { name: 'District of Columbia', slug: 'dc', fips: '11', density: 4355, abbr: 'DC', bbox: [[-77.119759, 38.791645], [-76.909395, 38.99511]] },
    { name: 'Florida', slug: 'florida', fips: '12', density: 155, abbr: 'FL', bbox: [[-87.634938, 24.523096], [-80.031362, 31.000888]] },
    { name: 'Georgia', slug: 'georgia', fips: '13', density: 71.66, abbr: 'GA', bbox: [[-85.605165, 30.357851], [-80.839729, 35.000659]] },
    { name: 'Hawaii', slug: 'hawaii', fips: '15', density: 87.42, abbr: 'HI', bbox: [[-178.334698, 18.910361], [-154.806773, 28.402123]] },
    { name: 'Idaho', slug: 'idaho', fips: '16', density: 8.592, abbr: 'ID', bbox: [[-117.243027, 41.988057], [-111.043564, 49.001146]] },
    { name: 'Illinois', slug: 'illinois', fips: '17', density: 89.1, abbr: 'IL', bbox: [[-91.513079, 36.970298], [-87.494756, 42.508481]] },
    { name: 'Indiana', slug: 'indiana', fips: '18', density: 73.13, abbr: 'IN', bbox: [[-88.09776, 37.771742], [-84.784579, 41.760592]] },
    { name: 'Iowa', slug: 'iowa', fips: '19', density: 22.05, abbr: 'IA', bbox: [[-96.639704, 40.375501], [-90.140061, 43.501196]] },
    { name: 'Kansas', slug: 'kansas', fips: '20', density: 13.87, abbr: 'KS', bbox: [[-102.051744, 36.993016], [-94.588413, 40.003162]] },
    { name: 'Kentucky', slug: 'kentucky', fips: '21', density: 44.06, abbr: 'KY', bbox: [[-89.571509, 36.497129], [-81.964971, 39.147458]] },
    { name: 'Louisiana', slug: 'louisiana', fips: '22', density: 41.78, abbr: 'LA', bbox: [[-94.043147, 28.928609], [-88.817017, 33.019457]] },
    { name: 'Maine', slug: 'maine', fips: '23', density: 17.06, abbr: 'ME', bbox: [[-71.083924, 42.977764], [-66.949895, 47.459686]] },
    { name: 'Maryland', slug: 'maryland', fips: '24', density: 245.6, abbr: 'MD', bbox: [[-79.487651, 37.911717], [-75.048939, 39.723043]] },
    { name: 'Massachusetts', slug: 'massachusetts', fips: '25', density: 348.2, abbr: 'MA', bbox: [[-73.508142, 41.237964], [-69.928393, 42.886589]] },
    { name: 'Michigan', slug: 'michigan', fips: '26', density: 68.74, abbr: 'MI', bbox: [[-90.418136, 41.696118], [-82.413474, 48.2388]] },
    { name: 'Minnesota', slug: 'minnesota', fips: '27', density: 27.67, abbr: 'MN', bbox: [[-97.239209, 43.499356], [-89.491739, 49.384358]] },
    { name: 'Mississippi', slug: 'mississippi', fips: '28', density: 24.36, abbr: 'MS', bbox: [[-91.655009, 30.173943], [-88.097888, 34.996052]] },
    { name: 'Missouri', slug: 'missouri', fips: '29', density: 34.57, abbr: 'MO', bbox: [[-95.774704, 35.995683], [-89.098843, 40.61364]] },
    { name: 'Montana', slug: 'montana', fips: '30', density: 2.876, abbr: 'MT', bbox: [[-116.050003, 44.358221], [-104.039138, 49.00139]] },
    { name: 'Nebraska', slug: 'nebraska', fips: '31', density: 9.859, abbr: 'NE', bbox: [[-104.053514, 39.999998], [-95.30829, 43.001708]], noLowerHouse: true },
    { name: 'Nevada', slug: 'nevada', fips: '32', density: 10.91, abbr: 'NV', bbox: [[-120.005746, 35.001857], [-114.039648, 42.002207]] },
    { name: 'New Hampshire', slug: 'new-hampshire', fips: '33', density: 59.4, abbr: 'NH', bbox: [[-72.557247, 42.69699], [-70.610621, 45.305476]] },
    { name: 'New Jersey', slug: 'new-jersey', fips: '34', density: 487.7, abbr: 'NJ', bbox: [[-75.559614, 38.928519], [-73.893979, 41.357423]] },
    { name: 'New Mexico', slug: 'new-mexico', fips: '35', density: 6.739, abbr: 'NM', bbox: [[-109.050173, 31.332301], [-103.001964, 37.000232]] },
    { name: 'New York', slug: 'new-york', fips: '36', density: 165.5, abbr: 'NY', bbox: [[-79.762152, 40.496103], [-71.856214, 45.01585]] },
    { name: 'North Carolina', slug: 'north-carolina', fips: '37', density: 82.94, abbr: 'NC', bbox: [[-84.321869, 33.842316], [-75.460621, 36.588117]] },
    { name: 'North Dakota', slug: 'north-dakota', fips: '38', density: 4.36, abbr: 'ND', bbox: [[-104.0489, 45.935054], [-96.554507, 49.000574]], atLarge: true },
    { name: 'Ohio', slug: 'ohio', fips: '39', density: 111.5, abbr: 'OH', bbox: [[-84.820159, 38.403202], [-80.518693, 41.977523]] },
    { name: 'Oklahoma', slug: 'oklahoma', fips: '40', density: 22.29, abbr: 'OK', bbox: [[-103.002565, 33.615833], [-94.430662, 37.002206]] },
    { name: 'Oregon', slug: 'oregon', fips: '41', density: 17.04, abbr: 'OR', bbox: [[-124.566244, 41.991794], [-116.463504, 46.292035]] },
    { name: 'Pennsylvania', slug: 'pennsylvania', fips: '42', density: 112.2, abbr: 'PA', bbox: [[-80.519891, 39.7198], [-74.689516, 42.26986]] },
    { name: 'Rhode Island', slug: 'rhode-island', fips: '44', density: 410, abbr: 'RI', bbox: [[-71.862772, 41.146339], [-71.12057, 42.018798]] },
    { name: 'South Carolina', slug: 'south-carolina', fips: '45', density: 65.74, abbr: 'SC', bbox: [[-83.35391, 32.0346], [-78.54203, 35.215402]] },
    { name: 'South Dakota', slug: 'south-dakota', fips: '46', density: 4.516, abbr: 'SD', bbox: [[-104.057698, 42.479635], [-96.436589, 45.94545]], atLarge: true },
    { name: 'Tennessee', slug: 'tennessee', fips: '47', density: 64.71, abbr: 'TN', bbox: [[-90.310298, 34.982972], [-81.6469, 36.678118]] },
    { name: 'Texas', slug: 'texas', fips: '48', density: 43.07, abbr: 'TX', bbox: [[-106.645646, 25.837377], [-93.508292, 36.500704]] },
    { name: 'Utah', slug: 'utah', fips: '49', density: 15.29, abbr: 'UT', bbox: [[-114.052962, 36.997968], [-109.041058, 42.001567]] },
    { name: 'Vermont', slug: 'vermont', fips: '50', density: 26.94, abbr: 'VT', bbox: [[-73.43774, 42.726853], [-71.464555, 45.016659]], atLarge: true },
    { name: 'Virginia', slug: 'virginia', fips: '51', density: 84.41, abbr: 'VA', bbox: [[-83.675395, 36.540738], [-75.242266, 39.466012]] },
    { name: 'Washington', slug: 'washington', fips: '53', density: 44.77, abbr: 'WA', bbox: [[-124.763068, 45.543541], [-116.915989, 49.002494]] },
    { name: 'West Virginia', slug: 'west-virginia', fips: '54', density: 28.81, abbr: 'WV', bbox: [[-82.644739, 37.201483], [-77.719519, 40.638801]] },
    { name: 'Wisconsin', slug: 'wisconsin', fips: '55', density: 42.01, abbr: 'WI', bbox: [[-92.888114, 42.491983], [-86.805415, 47.080621]] },
    { name: 'Wyoming', slug: 'wyoming', fips: '56', density: 2.294, abbr: 'WY', bbox: [[-111.056888, 40.994746], [-104.05216, 45.005904]], atLarge: true },
];
export const stateByFips = (fips) => STATES.find((s) => s.fips === fips);
export const stateBySlug = (slug) => STATES.find((s) => s.slug === slug);

/** Levels offered on a state's page. */
export function geotypesForState(state) {
    if (state.fips === '11') return GEOTYPES.filter((g) => g.id === 'zcta');
    return GEOTYPES.filter((g) => !g.nationalOnly && !(state.noLowerHouse && g.id === 'sldl'));
}

/** How an area is named in tooltips, the table and chart titles. */
export function areaName(geotypeId, name) {
    if (name === undefined || name === null || name === '') return '';
    return geotypeId === 'zcta' ? `ZIP Code ${name}` : String(name);
}
