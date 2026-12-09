import * as XLSX from 'xlsx';

/**
 * Parses an RFC-4180 CSV string (supporting quoted commas, escaped quotes, and CRLF/LF).
 * @param {string} text
 * @returns {{ headers: string[], rows: string[][] }}
 */
export function parseCsvText(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const allRows = [];
    let currentRow = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i += 1) {
        const char = clean[i];
        const nextChar = clean[i + 1];

        if (inQuotes) {
            if (char === '"' && nextChar === '"') {
                currentField += '"';
                i += 1;
            } else if (char === '"') {
                inQuotes = false;
            } else {
                currentField += char;
            }
        } else if (char === '"') {
            inQuotes = true;
        } else if (char === ',') {
            currentRow.push(currentField.trim());
            currentField = '';
        } else if (char === '\r' && nextChar === '\n') {
            currentRow.push(currentField.trim());
            if (currentRow.some((v) => v !== '')) allRows.push(currentRow);
            currentRow = [];
            currentField = '';
            i += 1;
        } else if (char === '\n' || char === '\r') {
            currentRow.push(currentField.trim());
            if (currentRow.some((v) => v !== '')) allRows.push(currentRow);
            currentRow = [];
            currentField = '';
        } else {
            currentField += char;
        }
    }

    currentRow.push(currentField.trim());
    if (currentRow.some((v) => v !== '')) allRows.push(currentRow);

    if (allRows.length === 0) return { headers: [], rows: [] };
    const headers = allRows[0].map((h, idx) => h || `Column_${idx + 1}`);
    return { headers, rows: allRows.slice(1) };
}

/**
 * Parses a File (.csv, .xlsx, .xls) into { headers, rows, fileType }.
 * @param {File} file
 * @returns {Promise<{ headers: string[], rows: string[][], fileType: 'csv' | 'excel' }>}
 */
export async function parseSpreadsheetFile(file) {
    const name = String(file?.name || '').toLowerCase();
    if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const workbook = XLSX.read(buffer, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) {
            return { headers: [], rows: [], fileType: 'excel' };
        }
        const sheet = workbook.Sheets[firstSheetName];
        const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' });
        const nonEmpty = matrix
            .map((r) => (Array.isArray(r) ? r.map((cell) => String(cell ?? '').trim()) : []))
            .filter((r) => r.some((v) => v !== ''));
        if (nonEmpty.length === 0) {
            return { headers: [], rows: [], fileType: 'excel' };
        }
        const headers = nonEmpty[0].map((h, idx) => h || `Column_${idx + 1}`);
        return { headers, rows: nonEmpty.slice(1), fileType: 'excel' };
    }

    const text = await file.text();
    const { headers, rows } = parseCsvText(text);
    return { headers, rows, fileType: 'csv' };
}

