/**
 * Reads a Google Ads search terms export. No page code and no network, so it runs
 * in a Web Worker and in tests.
 */

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_ROWS = 100000;
const HEADER_ROWS = 10;

export class FileError extends Error {}

/* ---- Text ---- */

export function decode(buffer) {
	const b = new Uint8Array(buffer);
	if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
	if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
	// No byte order mark: UTF-16 text in English has a zero in every other byte.
	const sample = b.subarray(0, 400);
	let even = 0;
	let odd = 0;
	sample.forEach((v, i) => { if (v === 0) { if (i % 2) odd++; else even++; } });
	if (odd > sample.length / 5) return new TextDecoder('utf-16le').decode(b);
	if (even > sample.length / 5) return new TextDecoder('utf-16be').decode(b);
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(b);
	} catch (e) {
		return new TextDecoder('windows-1252').decode(b); // Saved from an older Excel: pound signs survive.
	}
}

/** Split delimited text into rows, honouring quoted fields. */
export function split(text, delimiter, limit = Infinity) {
	const rows = [];
	let row = [];
	let field = '';
	let quoted = false;
	const endRow = () => { row.push(field); field = ''; rows.push(row); row = []; };
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c !== '"') field += c;
			else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
		} else if (c === '"' && field === '') quoted = true;
		else if (c === delimiter) { row.push(field); field = ''; } else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			endRow();
			if (rows.length >= limit) return rows;
		} else field += c;
	}
	if (field !== '' || row.length) endRow();
	return rows;
}

/* ---- Columns ---- */

const tidy = (s) => String(s || '').replace(/^\ufeff/, '').replace(/\s+/g, ' ').trim().toLowerCase();
const COLUMNS = {
	term: /^(search terms?|search quer(y|ies)|quer(y|ies))$/,
	cost: /^(cost|spend|amount spent)( ?\(.*\))?$/,
	conversions: /^(conversions|conv\.)$/,
	clicks: /^clicks$/,
	impressions: /^(impressions|impr\.)$/,
	currency: /^currency( code)?$/,
};

export function findColumns(row) {
	const names = row.map(tidy);
	return Object.fromEntries(Object.entries(COLUMNS).map(([key, pattern]) => [key, names.findIndex((n) => pattern.test(n))]));
}

/** Find the delimiter and header row. header is -1 when the visitor needs to map columns. */
export function detect(text) {
	const tries = ['\t', ',', ';'].map((delimiter) => {
		const rows = split(text, delimiter, HEADER_ROWS);
		const header = rows.findIndex((row) => { const c = findColumns(row); return c.term >= 0 && c.cost >= 0; });
		return { delimiter, rows, header };
	});
	const hit = tries.find((t) => t.header >= 0);
	if (hit) return { ...hit, columns: findColumns(hit.rows[hit.header]) };
	const widest = (t) => Math.max(0, ...t.rows.map((r) => r.length));
	const best = tries.reduce((a, b) => (widest(b) > widest(a) ? b : a));
	const guess = best.rows.findIndex((r) => r.length === widest(best) && r.filter((c) => c.trim()).length > 1);
	return { ...best, header: -1, guess: Math.max(0, guess), columns: findColumns(best.rows[Math.max(0, guess)] || []) };
}

/* ---- Values ---- */

/** Number from an export cell, or null for "--" and blanks. */
export function number(value) {
	let s = String(value ?? '').replace(/[^\d.,-]/g, '');
	if (!/\d/.test(s)) return null;
	const comma = s.lastIndexOf(',');
	const dot = s.lastIndexOf('.');
	// 1.234,56 and 12,5 use a decimal comma. 1,234 and 1,234.56 don't.
	if (comma > dot && !/,\d{3}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
	else s = s.replace(/,/g, '');
	const n = Number(s);
	return Number.isFinite(n) ? n : null;
}

const SYMBOLS = { '£': 'GBP', '€': 'EUR', $: 'USD', US$: 'USD', A$: 'AUD', CA$: 'CAD', NZ$: 'NZD', '₹': 'INR', '¥': 'JPY' };
function currencyOf(cell) {
	const mark = String(cell || '').replace(/[\d.,\s\u00a0\u202f-]/g, '');
	if (!mark) return null;
	return SYMBOLS[mark.toUpperCase()] || (/^[A-Z]{3}$/i.test(mark) ? mark.toUpperCase() : null);
}

/* ---- Terms ---- */

const OPERATORS = /(^|\s)-?(?:all(?:inanchor|intext|intitle|inurl)|cache|define|filetype|ext|id|inanchor|info|intext|intitle|inurl|link|related|site):\s*/gi;

/** Same clean-up as the server: no operators, quotes or extra spaces. */
export const cleanTerm = (term) => String(term).replace(/[\u0000-\u001f\u007f"]+/g, ' ').replace(OPERATORS, '$1').replace(/(^|\s)[-+](?=\S)/g, '$1').replace(/\s+/g, ' ').trim().toLowerCase();

// Real postcode areas, so "ps5 2tb" isn't mistaken for an address.
const AREAS = 'AB|AL|B|BA|BB|BD|BF|BH|BL|BN|BR|BS|BT|CA|CB|CF|CH|CM|CO|CR|CT|CV|CW|DA|DD|DE|DG|DH|DL|DN|DT|DY|E|EC|EH|EN|EX|FK|FY|G|GL|GU|GY|HA|HD|HG|HP|HR|HS|HU|HX|IG|IM|IP|IV|JE|KA|KT|KW|KY|L|LA|LD|LE|LL|LN|LS|LU|M|ME|MK|ML|N|NE|NG|NN|NP|NR|NW|OL|OX|PA|PE|PH|PL|PO|PR|RG|RH|RM|S|SA|SE|SG|SK|SL|SM|SN|SO|SP|SR|SS|ST|SW|SY|TA|TD|TF|TN|TQ|TR|TS|TW|UB|W|WA|WC|WD|WF|WN|WR|WS|WV|YO|ZE';
const POSTCODE = new RegExp(`\\b(?:${AREAS})\\d[A-Z\\d]?\\s*\\d[ABD-HJLNP-UW-Z]{2}\\b`, 'i');
const EMAIL = /\S+@\S+\.\S+/;
const PHONE = /(?:\+|\b)\d(?:[\s().-]*\d){8,}/;
export const looksPersonal = (term) => EMAIL.test(term) || PHONE.test(term) || POSTCODE.test(term);

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Matches a brand as whole words, plus the run-together form of longer names. */
export function brandMatcher(input) {
	const brands = String(input || '').split(/[,\n]+/).map(cleanTerm).filter((b) => b.length > 1);
	if (!brands.length) return () => false;
	const words = new RegExp(`(^|[^\\p{L}\\p{N}])(?:${brands.map(escapeRegExp).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu');
	const joined = brands.map((b) => b.replace(/\s/g, '')).filter((b) => b.length > 5);
	return (term) => words.test(term) || joined.some((b) => term.replace(/\s/g, '').includes(b));
}

/* ---- The whole file ---- */

/**
 * @param {ArrayBuffer} buffer File contents.
 * @param {object|string} mapping Optional { header, columns } chosen by the visitor, or 'inspect' to get the choices.
 * @returns {object} needsMapping with sample rows, or terms merged and sorted by cost.
 */
export function readExport(buffer, mapping = null) {
	if (buffer.byteLength > MAX_BYTES) throw new FileError('That file is over 10 MB. Try a shorter date range.');
	const text = decode(buffer).replace(/^\ufeff/, '');
	if (!text.trim()) throw new FileError('That file is empty.');
	if (text.startsWith('PK\u0003\u0004')) throw new FileError('That looks like an Excel file. In Google Ads, choose .csv when you download.');
	const found = detect(text);
	const inspect = mapping === 'inspect'; // The visitor wants to correct our guess.
	if (inspect && found.header >= 0) return { needsMapping: true, rows: found.rows, guess: found.header, columns: found.columns };
	if (found.header < 0 && (!mapping || inspect)) {
		if (Math.max(...found.rows.map((r) => r.length)) < 2) throw new FileError("We couldn't find any columns in that file. In Google Ads, choose .csv when you download.");
		return { needsMapping: true, rows: found.rows, guess: found.guess, columns: found.columns };
	}
	const header = mapping ? mapping.header : found.header;
	const columns = { ...found.columns, ...(mapping ? mapping.columns : {}) };
	const all = split(text, found.delimiter);
	const names = all[header] || [];

	const merged = new Map();
	const codes = new Set();
	const symbols = new Set();
	let count = 0;
	for (let i = header + 1; i < all.length; i++) {
		const row = all[i];
		const raw = String(row[columns.term] ?? '').trim();
		const first = String(row[0] ?? '').trim();
		// "Total: Search terms", "Total: Account" and similar summary rows.
		if (/^total\s*:/i.test(first) || /^total\s*:/i.test(raw) || /^totals?$/i.test(first) || /^totals?$/i.test(raw)) continue;
		if (!raw || raw === '--') continue;
		if (++count > MAX_ROWS) throw new FileError('That file has more than 100,000 rows. Try a shorter date range.');
		if (columns.currency >= 0 && /^[A-Z]{3}$/i.test(String(row[columns.currency] ?? '').trim())) codes.add(row[columns.currency].trim().toUpperCase());
		const mark = currencyOf(row[columns.cost]);
		if (mark) symbols.add(mark);

		const term = cleanTerm(raw);
		if (!term) continue;
		const entry = merged.get(term) || { term, cost: 0, conversions: 0, clicks: 0, impressions: 0 };
		for (const key of ['cost', 'conversions', 'clicks', 'impressions']) {
			if (columns[key] >= 0) entry[key] += number(row[columns[key]]) || 0;
		}
		merged.set(term, entry);
	}
	const currencies = codes.size ? codes : symbols;
	if (currencies.size > 1) throw new FileError(`That file mixes currencies (${[...currencies].join(', ')}). Please export one currency at a time.`);
	if (!count) throw new FileError("We found the columns but no search terms under them. Check the date range and try again.");
	const inHeader = /\(([A-Z]{3})\)/i.exec(names[columns.cost] || '');

	return {
		needsMapping: false,
		rowCount: count,
		names: Object.fromEntries(Object.entries(columns).map(([key, i]) => [key, i >= 0 ? String(names[i] ?? '').trim() : null])),
		hasConversions: columns.conversions >= 0,
		currency: [...currencies][0] || (inHeader ? inHeader[1].toUpperCase() : null),
		terms: [...merged.values()].sort((a, b) => b.cost - a.cost),
	};
}

/** Remove brand and personal terms, total what's left, and pick the terms to look up. */
export function selectTerms(file, { brands = '', max = 50, maxLength = 80 } = {}) {
	const isBrand = brandMatcher(brands);
	const removed = { brand: 0, personal: 0, long: 0 };
	const kept = file.terms.filter(({ term }) => {
		if (looksPersonal(term)) { removed.personal++; return false; }
		if (isBrand(term)) { removed.brand++; return false; }
		return true;
	});
	const totals = {
		cost: kept.reduce((t, r) => t + r.cost, 0),
		conversions: file.hasConversions ? kept.reduce((t, r) => t + r.conversions, 0) : null,
	};
	const usable = kept.filter((r) => {
		if (r.cost <= 0) return false;
		// Too long to look up. It still counts towards the file's total spend.
		if ([...r.term].length > maxLength) { removed.long++; return false; }
		return true;
	});
	const top = usable.slice(0, max);
	const cost = top.reduce((t, r) => t + r.cost, 0);
	return { top, totals, removed, coveragePct: totals.cost > 0 ? (100 * cost) / totals.cost : 0 };
}
