import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyse, isPartial, toCsv } from '../tools/ad-spend-checker/analyse.js';
import { cleanTerm, FileError, looksPersonal, number, readExport, selectTerms } from '../tools/ad-spend-checker/parse.js';

const buf = (text) => new TextEncoder().encode(text).buffer;
const utf16 = (text, { bom = true, big = false } = {}) => {
	const b = Buffer.from((bom ? '\ufeff' : '') + text, 'utf16le');
	if (big) b.swap16();
	return new Uint8Array(b).buffer;
};
const row = (term, cost, conversions, aio) => ({ term, cost, conversions, aio });
const CASE = [row('A', 200, 5, true), row('B', 160, 2, true), row('C', 120, 0, true), row('D', 60, 0, true), row('E', 260, 6, false), row('F', 100, 2, null)];

test('the spec test case gives exactly the expected figures', () => {
	const r = analyse(CASE, { cost: 1000, conversions: 20 });
	assert.deepEqual([r.checkedCost, r.exposedCost, r.exposurePct, r.coveragePct, r.avgCpa], [800, 540, 67.5, 80, 50]);
	assert.deepEqual(r.rows.map((x) => x.label), ['protect', 'test', 'review_first', 'watch', 'no_ai_overview', 'unknown']);
});
test('no conversions column means exposed, not performance labels', () => {
	const r = analyse(CASE.map((x) => ({ ...x, conversions: null })), { cost: 1000, conversions: null });
	assert.equal(r.avgCpa, null);
	assert.deepEqual(r.rows.map((x) => x.label), ['exposed', 'exposed', 'exposed', 'exposed', 'no_ai_overview', 'unknown']);
});
test('multipliers come from settings', () => {
	assert.equal(analyse(CASE, { cost: 1000, conversions: 20 }, { test: 1.7, review: 3 }).rows.map((r) => r.label).join(), 'protect,watch,watch,watch,no_ai_overview,unknown');
});
test('all lookups failing gives no percentage', () => {
	assert.equal(analyse([row('A', 5, 0, null)], { cost: 5, conversions: 1 }).exposurePct, null);
});
test('partial below 80 percent only', () => {
	const make = (ok, bad) => [...Array(ok).fill(row('a', 1, 0, true)), ...Array(bad).fill(row('b', 1, 0, null))];
	assert.equal(isPartial(make(8, 2)), false);
	assert.equal(isPartial(make(7, 3)), true);
});
test('CSV cells cannot run as formulas', () => {
	assert.equal(toCsv([['=1+1', '+a', '-b', '@c', 'x,"y"', null, 3]]), "\ufeff'=1+1,'+a,'-b,'@c,\"x,\"\"y\"\"\",,3\r\n");
});

test('numbers', () => {
	for (const [input, want] of [['1,234.56', 1234.56], ['£1,234.56', 1234.56], ['--', null], ['', null], ['1.234,56', 1234.56], ['12,5', 12.5], ['1,234', 1234], ['1,234,567', 1234567], ['0.00', 0], ['GBP 12.30', 12.3], [undefined, null]]) assert.equal(number(input), want, String(input));
});

const REPORT = 'Search terms report\n"1 November 2026 - 30 November 2026"\nSearch term,Campaign,Clicks,Impr.,Currency code,Cost,Conversions\nPiano  Shop,Secret,10,100,GBP,"1,234.56",2\npiano shop,Secret,1,10,GBP,0.44,1\nmy brand piano,Secret,5,50,GBP,500,5\n"a ""quoted"" term",Secret,1,1,GBP,10,--\njane@example.com,Secret,1,1,GBP,5,0\nTotal: Search terms,,17,161,GBP,"1,750.00",8\nTotal: Account,,17,161,GBP,"9,999.00",8\n';

test('title rows, totals, separators, duplicates and exclusions', () => {
	const f = readExport(buf(REPORT));
	assert.equal(f.needsMapping, false);
	assert.equal(f.rowCount, 5);
	assert.equal(f.currency, 'GBP');
	assert.equal(f.terms[0].term, 'piano shop');
	assert.equal(f.terms[0].cost, 1235);
	assert.equal(f.terms[0].conversions, 3);
	const s = selectTerms(f, { brands: 'My Brand' });
	assert.deepEqual(s.top.map((t) => t.term), ['piano shop', 'a quoted term']);
	assert.deepEqual(s.totals, { cost: 1245, conversions: 3 });
	assert.deepEqual(s.removed, { brand: 1, personal: 1, long: 0 });
	assert.equal(s.coveragePct, 100);
});
test('UTF-16 with tabs, with and without a byte order mark, either byte order', () => {
	const tabs = REPORT.replace('"1,234.56"', '1,234.56').replace('"1,750.00"', '1,750.00').replace('"9,999.00"', '9,999.00').split('\n').map((l, i) => (i < 2 ? l : l.replace(/,(?!\d{3}\.)/g, '\t'))).join('\r\n');
	for (const options of [{}, { bom: false }, { big: true }, { big: true, bom: false }]) {
		assert.equal(readExport(utf16(tabs, options)).terms[0].cost, 1235, JSON.stringify(options));
	}
});
test('older Excel encodings keep the pound sign', () => {
	const bytes = Buffer.from('Search term,Cost\npiano,\xa312.50\n', 'latin1');
	const f = readExport(new Uint8Array(bytes).buffer);
	assert.deepEqual([f.currency, f.terms[0].cost, f.hasConversions], ['GBP', 12.5, false]);
	assert.equal(selectTerms(f).totals.conversions, null);
});
test('header variants and semicolons', () => {
	assert.equal(readExport(buf('Search terms;Conv.;Cost\nx y;2;12,50\n')).terms[0].cost, 12.5);
	assert.equal(readExport(buf('Search term,Cost (GBP),Cost / conv.\nx,4,2\n')).currency, 'GBP');
});
test('mixed currencies stop with a clear message', () => {
	assert.throws(() => readExport(buf('Search term,Currency code,Cost\na,GBP,1\nb,EUR,2\n')), (e) => e instanceof FileError && /one currency/.test(e.message));
	assert.throws(() => readExport(buf('Search term,Cost\na,£1\nb,€2\n')), FileError);
});
test('unknown headers ask for mapping, then work', () => {
	const file = buf('My report\nKeyword typed,Money out,Sales\npiano,12,1\n');
	const f = readExport(file);
	assert.equal(f.needsMapping, true);
	assert.equal(f.guess, 1);
	const g = readExport(file, { header: 1, columns: { term: 0, cost: 1, conversions: 2, clicks: -1, impressions: -1 } });
	assert.deepEqual([g.terms[0].cost, g.terms[0].conversions, g.names.cost], [12, 1, 'Money out']);
	assert.equal(readExport(buf(REPORT), 'inspect').guess, 2);
});
test('a header after row 10 is not found', () => {
	assert.equal(readExport(buf('a,b\n'.repeat(10) + 'Search term,Cost\nx,1\n')).needsMapping, true);
});
test('limits and bad files', () => {
	assert.throws(() => readExport(new ArrayBuffer(10 * 1024 * 1024 + 1)), /10 MB/);
	assert.throws(() => readExport(buf('Search term,Cost\n' + 'x,1\n'.repeat(100001))), /100,000/);
	assert.throws(() => readExport(buf('')), /empty/);
	assert.throws(() => readExport(buf('PK\u0003\u0004rubbish')), /Excel/);
	assert.throws(() => readExport(buf('just some words\nand more\n')), FileError);
	assert.throws(() => readExport(buf('Search term,Cost\n')), /no search terms/);
});
test('personal details are removed, ordinary searches are kept', () => {
	for (const t of ['jane.doe@example.com reviews', 'call 07700 900123', '+44 20 7946 0958', 'plumber sw1a 1aa', 'plumber sw1a1aa', 'b33 8th house price']) assert.ok(looksPersonal(t), t);
	for (const t of ['ps5 2tb', 'iphone 15 pro 256gb', 'piano shops near me', 'yamaha p125a 88 keys', 'plumber sw1a', '2026 tax rates']) assert.ok(!looksPersonal(t), t);
});
test('operators are stripped', () => {
	assert.equal(cleanTerm('site:example.com  Intitle:"piano" -cheap +shop'), 'example.com piano cheap shop');
	assert.equal(cleanTerm('e-commerce c++ inside: story'), 'e-commerce c++ inside: story');
});
test('brand names match whole words', () => {
	const f = { hasConversions: true, terms: ['acme piano', 'acmeish', 'thinkfurther ads', 'pianos'].map((term) => ({ term, cost: 1, conversions: 0 })) };
	assert.deepEqual(selectTerms(f, { brands: 'Acme, think further' }).top.map((t) => t.term), ['acmeish', 'pianos']);
});
test('top 50 by cost; long and free terms are not sent', () => {
	const terms = Array.from({ length: 60 }, (_, i) => ({ term: `t${i}`, cost: 60 - i, conversions: 0 }));
	terms[0].term = 'x'.repeat(81);
	terms.push({ term: 'free', cost: 0, conversions: 0 });
	const s = selectTerms({ hasConversions: true, terms });
	assert.equal(s.top.length, 50);
	assert.equal(s.top[0].term, 't1');
	assert.equal(s.removed.long, 1);
	assert.equal(s.totals.cost, 1830);
});
test('the sample file reads cleanly', () => {
	const f = readExport(new Uint8Array(readFileSync(new URL('../tools/ad-spend-checker/sample-search-terms.csv', import.meta.url))).buffer);
	assert.equal(f.rowCount, 11);
	assert.ok(Math.abs(f.terms.reduce((t, r) => t + r.cost, 0) - 4581.36) < 0.001);
});
