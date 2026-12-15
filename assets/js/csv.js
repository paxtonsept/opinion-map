// A small CSV reader (RFC 4180: quoted fields, doubled quotes, commas and line breaks inside quotes).

/** @returns {string[][]} rows of fields */
export function parseCsvRows(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let i = 0;
    if (text.charCodeAt(0) === 0xfeff) i = 1;   // byte-order mark
    for (; i < text.length; i++) {
        const char = text[i];
        if (quoted) {
            if (char === '"') {
                if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
            } else field += char;
        } else if (char === '"' && field === '') {
            quoted = true;
        } else if (char === ',') {
            row.push(field);
            field = '';
        } else if (char === '\n' || char === '\r') {
            if (char === '\r' && text[i + 1] === '\n') i++;
            row.push(field);
            field = '';
            if (row.length > 1 || row[0] !== '') rows.push(row);
            row = [];
        } else field += char;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows;
}

/** @returns {Record<string, string>[]} one object per data row, keyed by the header row */
export function parseCsv(text) {
    const rows = parseCsvRows(text);
    if (rows.length === 0) return [];
    const header = rows[0];
    return rows.slice(1).map((fields) => {
        const record = {};
        for (let i = 0; i < header.length; i++) record[header[i]] = fields[i] ?? '';
        return record;
    });
}
