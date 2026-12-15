// Remembers, for a while, which files the data CDN refused this browser.
//
// The CDN keeps one cached copy of each part of a file together with the cross-origin permission it
// was first served with, often permission for the TrueViews site only (see README, "The CDN"). The
// pages then read the same file from the storage bucket behind the CDN. Remembering the refusal
// saves the failed requests, and the errors they print in the console, on the next pages and visits.

const MEMORY_MS = 12 * 60 * 60 * 1000;   // the refused copies expire from the CDN in time
const PREFIX = 'trueviews:cdn-refused:';

/** True if the CDN refused this file (or archive) in this browser in the last 12 hours. */
export function cdnRefusedRecently(name) {
    try {
        const at = Number(window.localStorage.getItem(PREFIX + name));
        return at > 0 && Date.now() - at < MEMORY_MS;
    } catch {
        return false;   // storage blocked (private browsing, settings): just try the CDN
    }
}

export function rememberCdnRefusal(name) {
    try {
        window.localStorage.setItem(PREFIX + name, String(Date.now()));
    } catch {
        // storage blocked: nothing to remember with
    }
}
