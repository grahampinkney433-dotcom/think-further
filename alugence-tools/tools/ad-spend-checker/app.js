import { blocked, boot, button, client, cta, el, errorBox, leadForm, show, track, turnstile, uid } from '@alugence/core';
import { selectTerms } from '@alugence/ads-parse';
import { analyse, isPartial, toCsv } from '@alugence/ads-analyse';

const LABELS = {
	review_first: ['Review first', 'Check intent and landing page before changing bids', 'bad'],
	test: ['Test', 'Try tighter copy, landing page or bids', 'warn'],
	watch: ['Watch', 'Recheck next month', ''],
	protect: ['Protect', 'Keep it running', 'good'],
	exposed: ['Exposed', 'Add conversion data', 'warn'],
	no_ai_overview: ['No AI Overview', 'No action from this report', ''],
	unknown: ['Unknown', 'Retry', ''],
};
const POSITIONS = { above: 'Above', below: 'Below', no_ad_seen: 'No ad seen' };
const FIELDS = [['term', 'Search term', true], ['cost', 'Cost', true], ['conversions', 'Conversions'], ['clicks', 'Clicks'], ['impressions', 'Impressions']];
const HOW_TO_READ = "This is one check, on one device, at one moment. Google changes results by place, time and person. Google Ads also hides some search terms, so this file may not show all your spend. An AI Overview on a search doesn't prove it reduced your clicks.";

boot('ad-spend-checker', (app, config) => {
	const api = client(config);
	let file = null; // What the worker read. Stays in this tab.
	let name = '';
	const setup = { brands: '', device: 'mobile', currency: '' };

	const money = (value) => {
		const code = (file && file.currency) || setup.currency;
		return code ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: code }).format(value) : new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
	};
	const count = (n) => new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 }).format(n);
	const plural = (n, one, many = `${one}s`) => `${count(n)} ${n === 1 ? one : many}`;
	const percent = (n) => `${n.toFixed(1).replace(/\.0$/, '')}%`;

	/* ---- Step 1: the file ---- */

	function read(buffer, mapping) {
		return new Promise((resolve, reject) => {
			const worker = new Worker(config.workerUrl, { type: 'module' });
			const end = (fn, value) => { worker.terminate(); fn(value); };
			worker.onmessage = ({ data }) => (data.error ? end(reject, new Error(data.error)) : end(resolve, data.file));
			worker.onerror = () => end(reject, new Error("We couldn't read that file in this browser. Try updating it, or use another one."));
			worker.postMessage({ buffer, mapping, parserUrl: config.parserUrl });
		});
	}

	function start(first) {
		const id = uid('ads');
		const error = errorBox();
		const busy = el('p', { class: 'alg-small', role: 'status' });
		const picker = el('input', { id, type: 'file', accept: '.csv,.tsv,.txt,text/csv', 'aria-describedby': `${id}-limits` });

		async function load(chosen) {
			error.say('');
			if (chosen.size > 10 * 1024 * 1024) { error.say('That file is over 10 MB. Try a shorter date range.'); return; }
			busy.textContent = 'Reading the file…';
			try {
				const buffer = await chosen.arrayBuffer();
				name = chosen.name || '';
				track('tool_start', config.tool);
				const result = await read(buffer, null);
				if (result.needsMapping) mapColumns(buffer, result);
				else { file = result; confirm(buffer); }
			} catch (e) {
				busy.textContent = '';
				picker.value = '';
				error.say(e.message);
			}
		}
		picker.addEventListener('change', () => { if (picker.files[0]) load(picker.files[0]); });

		const drop = el('div', { class: 'alg-drop alg-field' },
			el('label', { for: id }, 'Choose your search terms report (CSV)'),
			picker,
			el('p', { class: 'alg-small', id: `${id}-limits` }, 'Or drop it here. Up to 10 MB and 100,000 rows.'), busy);
		['dragenter', 'dragover'].forEach((type) => drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
		['dragleave', 'drop'].forEach((type) => drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
		drop.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });

		const sample = button('Try the sample', async () => {
			try {
				const response = await fetch(config.sampleUrl);
				if (!response.ok) throw new Error();
				const blob = await response.blob();
				blob.name = 'sample-search-terms.csv';
				load(blob);
			} catch (e) { error.say("We couldn't load the sample. Please try again."); }
		}, 'ghost-light');

		show(app, el('div', { class: 'audit-card' },
			el('p', { class: 'audit-kicker' }, 'Free · no email needed'),
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Add your search terms report'),
			el('p', {}, 'Your file stays on your device. We only send search terms to our server, never costs, clicks, conversions or campaign names.'),
			el('ol', {},
				el('li', {}, 'In Google Ads, open Campaigns, then Insights and reports, then Search terms.'),
				el('li', {}, 'Pick your dates. The last 30 to 90 days works well.'),
				el('li', {}, 'Show these columns: Search term, Cost, Clicks, Impressions and Conversions.'),
				el('li', {}, 'Choose Download, then .csv.')),
			drop, error,
			el('div', { class: 'audit-actions' }, sample, el('a', { class: 'btn btn--ghost-light', href: config.sampleUrl, download: 'sample-search-terms.csv' }, 'Download the sample'))), { focus: !first });
	}

	/* ---- Step 2: columns ---- */

	/** Let the visitor say which column is which. */
	function mapColumns(buffer, found) {
		const error = errorBox();
		const id = uid('map');
		const headerPick = el('select', { id: `${id}-header` }, found.rows.map((row, i) => el('option', { value: i }, `Row ${i + 1}: ${row.filter((c) => c.trim()).slice(0, 4).join(', ').slice(0, 60) || '(blank)'}`)));
		headerPick.value = String(found.guess);
		const selects = Object.fromEntries(FIELDS.map(([key]) => [key, el('select', { id: `${id}-${key}` })]));
		const fill = () => {
			const row = found.rows[Number(headerPick.value)];
			FIELDS.forEach(([key]) => {
				selects[key].replaceChildren(el('option', { value: -1 }, 'Not in this file'), ...row.map((cell, i) => el('option', { value: i }, cell.trim() || `Column ${i + 1}`)));
				selects[key].value = String(Number(headerPick.value) === found.guess ? found.columns[key] : -1);
			});
		};
		headerPick.addEventListener('change', fill);
		fill();
		const field = (label, control) => el('div', { class: 'alg-field' }, el('label', { for: control.id }, label), control);
		const form = el('form', { novalidate: true },
			field('Which row has the column names?', headerPick),
			FIELDS.map(([key, label, required]) => field(required ? label : `${label} (optional)`, selects[key])),
			error,
			el('div', { class: 'audit-actions' }, button('Back', () => start(), 'ghost-light'), el('button', { type: 'submit', class: 'btn btn--solid' }, 'Continue')));
		form.addEventListener('submit', async (event) => {
			event.preventDefault();
			const columns = Object.fromEntries(FIELDS.map(([key]) => [key, Number(selects[key].value)]));
			if (columns.term < 0 || columns.cost < 0) { error.say('Please choose the search term and cost columns.'); return; }
			if (columns.term === columns.cost) { error.say('Search term and cost need different columns.'); return; }
			try {
				file = await read(buffer, { header: Number(headerPick.value), columns });
				confirm(buffer);
			} catch (e) { error.say(e.message); }
		});
		show(app, el('div', { class: 'audit-card' },
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Match your columns'),
			el('p', {}, "We couldn't find the columns ourselves. Tell us which is which."), form));
	}

	/* ---- Step 3: confirm and choose ---- */

	function confirm(buffer) {
		const id = uid('set');
		const error = errorBox();
		const summary = el('div', { role: 'status' });
		const brands = el('input', { id: `${id}-brands`, type: 'text', value: setup.brands, autocomplete: 'off', 'aria-describedby': `${id}-help` });
		const device = (value, label) => {
			const input = el('input', { type: 'radio', name: `${id}-device`, value, checked: setup.device === value, onchange: () => { setup.device = value; } });
			return el('label', { class: 'audit-choice' }, input, el('span', {}, label));
		};
		const check = turnstile(config, error.say);
		const go = el('button', { type: 'submit', class: 'btn btn--solid' }, 'Check these searches');
		let chosen;

		function update() {
			setup.brands = brands.value;
			chosen = selectTerms(file, { brands: brands.value, max: config.maxTerms, maxLength: config.maxLength });
			const { brand, personal, long } = chosen.removed;
			const left = [
				brand ? plural(brand, 'brand term') : null,
				personal ? `${plural(personal, 'term')} that looked like personal details` : null,
			].filter(Boolean);
			const all = chosen.top.length === config.maxTerms ? `your top ${config.maxTerms} terms` : `your ${plural(chosen.top.length, 'term')} with spend`;
			summary.replaceChildren(...(chosen.top.length ? [
				el('p', { class: 'alg-lead' }, `We'll check ${all}, covering ${percent(chosen.coveragePct)} of the spend in this file.`)]
				: [el('p', { class: 'alg-lead' }, 'There are no terms with spend left to check.')]),
			...(left.length ? [el('p', { class: 'alg-small' }, `Left out: ${left.join(' and ')}.`)] : []),
			...(long ? [el('p', { class: 'alg-small' }, `Too long to look up: ${plural(long, 'term')}.`)] : []));
			go.disabled = !chosen.top.length;
		}
		let timer;
		brands.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 300); });

		const currency = el('input', { id: `${id}-currency`, type: 'text', maxlength: 3, value: setup.currency, placeholder: 'GBP', autocomplete: 'off' });
		const form = el('form', { novalidate: true },
			file.currency ? null : el('div', { class: 'alg-field' }, el('label', { for: currency.id }, 'Currency code (optional)'), currency),
			el('div', { class: 'alg-field' },
				el('label', { for: brands.id }, 'Brand names to leave out', el('span', { class: 'audit-optional' }, ' (optional)')),
				brands,
				el('p', { class: 'alg-small', id: `${id}-help` }, 'Separate them with commas. This happens on your device.')),
			el('fieldset', { class: 'audit-q' },
				el('legend', { class: 'alg-label' }, 'Which device should we check?'),
				el('div', { class: 'audit-choices' }, device('mobile', 'Mobile'), device('desktop', 'Desktop'))),
			summary, check.node, error,
			el('div', { class: 'audit-actions' }, button('Back', () => start(), 'ghost-light'), go));

		form.addEventListener('submit', async (event) => {
			event.preventDefault();
			clearTimeout(timer);
			update();
			if (!chosen.top.length) return;
			const code = currency.value.trim().toUpperCase();
			if (code && !/^[A-Z]{3}$/.test(code)) { error.say('Use a three-letter currency code, such as GBP.'); currency.focus(); return; }
			setup.currency = code;
			if (!check.token()) { error.say('Please wait for the security check to finish, then try again.'); return; }
			go.disabled = true;
			try {
				// Search terms and device only. Costs stay in this tab.
				const run = await api('POST', '/ad-checks', { terms: chosen.top.map((r) => r.term), device: setup.device, turnstile: check.token() });
				await lookUp({ ...chosen, device: setup.device, token: run.token, found: run.results });
			} catch (e) {
				if (['limit', 'cap', 'unavailable'].includes(e.code)) { show(app, blocked(config, e.message)); return; }
				go.disabled = false;
				check.reset();
				error.say(e.message);
			}
		});

		const rows = FIELDS.map(([key, label]) => [label, file.names[key] || (key === 'conversions' ? "Not found. We can't label performance without it" : 'Not found')]);
		update();
		show(app, el('div', { class: 'audit-card' },
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Does this look right?'),
			name ? el('p', { class: 'alg-small' }, name) : null,
			el('table', { class: 'alg-table alg-section' }, el('tbody', {},
				[...rows, ['Currency', file.currency || 'Not shown in the file'], ['Rows', count(file.rowCount)], ['Different search terms', count(file.terms.length)]]
					.map(([label, value]) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, value))))),
			buffer ? el('p', {}, button('Change the columns', async () => {
				try { mapColumns(buffer, await read(buffer, 'inspect')); } catch (e) { error.say(e.message); }
			}, 'ghost-light')) : null,
			form));
	}

	/* ---- Step 4: look up ---- */

	/** Fill in every result that is still missing, ten at a time. */
	async function lookUp(run) {
		const missing = run.top.map((r, i) => i).filter((i) => !run.found[i] || run.found[i].aio === null);
		const bar = el('progress', { max: run.top.length, value: run.top.length - missing.length, 'aria-label': 'Searches checked' });
		const status = el('p', { role: 'status' }, `Checked ${run.top.length - missing.length} of ${run.top.length} searches.`);
		show(app, el('div', { class: 'audit-card' },
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Checking Google results'),
			bar, status,
			el('p', { class: 'alg-small' }, 'This can take a few minutes. Keep this tab open.')));

		let notice = '';
		for (let at = 0; run.token && at < missing.length; at += config.batch) {
			const batch = missing.slice(at, at + config.batch);
			try {
				const { results } = await api('POST', `/ad-checks/${run.token}/lookup`, { terms: batch.map((i) => run.top[i].term) });
				batch.forEach((i, n) => { run.found[i] = results[n]; });
			} catch (e) {
				notice = e.message; // Those terms stay unknown.
				if (e.status === 404) run.token = null;
				if (['gone', 'cap', 'network', 'unavailable'].includes(e.code)) break;
			}
			const done = run.top.length - missing.length + Math.min(missing.length, at + config.batch);
			bar.value = done;
			status.textContent = `Checked ${done} of ${run.top.length} searches.`;
		}
		run.tries = (run.tries || 0) + 1;
		results(run, notice);
	}

	/* ---- Step 5: results ---- */

	function results(run, notice) {
		const rows = run.top.map((r, i) => {
			const found = run.found[i] || { aio: null };
			return { ...r, conversions: file.hasConversions ? r.conversions : null, aio: found.aio, position: found.ad_position, checked: found.checked_at };
		});
		const a = analyse(rows, run.totals, config.multipliers);
		const partial = isPartial(rows);
		const failed = rows.filter((r) => r.aio === null).length;
		const band = a.exposurePct === null ? 'no_result' : config.bands.find(([min]) => a.exposurePct >= min)[1];
		track('tool_complete', config.tool, band);

		const first = a.rows.filter((r) => r.label === 'review_first' || r.label === 'test').sort((x, y) => y.cost - x.cost).slice(0, 10);
		const places = { above: 0, below: 0, no_ad_seen: 0 };
		a.rows.forEach((r) => { if (r.aio && r.position) places[r.position]++; });
		const canRetry = failed && run.token && run.tries < 2;

		show(app, el('div', { class: 'audit-card audit-card--results' },
			el('p', { class: 'audit-kicker' }, partial ? 'Partial result' : 'Your result', a.exposurePct === null ? '' : ` · ${band}`),
			a.exposurePct === null
				? el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, "We couldn't check any of these searches")
				: [el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, `${percent(a.exposurePct)} of the spend we checked was on searches showing an AI Overview.`),
					el('p', { class: 'alg-lead' }, `That's ${money(a.exposedCost)} of the ${money(a.checkedCost)} we checked, which is ${percent(a.coveragePct)} of the spend in your file after exclusions.`)],
			failed ? el('div', { class: 'form-notice form-notice--error' },
				el('p', {}, partial ? el('strong', {}, 'Partial. ') : null, `${plural(failed, 'lookup')} failed. We've marked ${failed === 1 ? 'it' : 'them'} unknown and left ${failed === 1 ? 'it' : 'them'} out of the figures. `, notice)) : null,
			canRetry ? el('div', { class: 'audit-actions alg-section alg-noprint' }, button('Retry failed lookups', () => lookUp(run))) : null,

			el('section', { class: 'alg-section' }, el('h3', { class: 'audit-sub' }, 'How to read this'), el('p', {}, HOW_TO_READ)),

			el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'Look here first'),
				first.length ? el('ol', { class: 'alg-rows' }, first.map((r) => el('li', {},
					el('div', { class: 'alg-rows__head' }, el('span', {}, r.term), tag(r.label)),
					el('p', {}, `${money(r.cost)} spent, ${r.conversions > 0 ? `${money(r.cost / r.conversions)} per conversion` : 'no conversions'}. Your average is ${money(a.avgCpa)} per conversion.`),
					el('p', {}, `${LABELS[r.label][1]}.`))))
					: el('p', {}, a.avgCpa === null ? "We can't rank these without conversion data. Add the Conversions column and run it again." : 'Nothing stands out in the searches we checked.')),

			el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'Where the first ad appeared'),
				el('p', { class: 'alg-small' }, "On searches with an AI Overview. This is the first ad we saw, which may not be yours."),
				el('ul', {},
					el('li', {}, `Above the AI Overview: ${places.above}`),
					el('li', {}, `Below it: ${places.below}`),
					el('li', {}, `No ad seen: ${places.no_ad_seen}`))),

			fullTable(a.rows, run),

			cta(config, { title: 'Get your PPC and AI search reviewed together', band }),
			a.exposurePct === null ? null : leadForm(config, api, {
				title: 'Ask us about this result',
				submit: 'Send my headline result',
				text: "We'll email you the headline figure and get in touch.",
				note: `We only send your details, ${percent(a.exposurePct)} and "${band}". Your file, search terms and costs stay on your device.`,
				band,
				payload: () => ({ exposure: Math.round(a.exposurePct * 10) / 10 }),
				done: "Thanks. We've emailed your headline result and we'll be in touch.",
			}),
			el('div', { class: 'audit-actions alg-noprint' }, button('Check another file', () => { file = null; start(); }, 'ghost-light'))));
	}

	const tag = (label) => el('span', { class: `alg-tag${LABELS[label][2] ? ` alg-tag--${LABELS[label][2]}` : ''}` }, LABELS[label][0]);
	const seen = (r) => (r.aio === null ? 'Unknown' : r.aio ? 'Yes' : 'No');

	function fullTable(rows, run) {
		const order = Object.keys(LABELS);
		const columns = [
			['term', 'Search term', (r) => r.term, (r) => r.term],
			['cost', 'Cost', (r) => money(r.cost), (r) => r.cost, true],
			['conversions', 'Conversions', (r) => (r.conversions === null ? 'No data' : count(r.conversions)), (r) => r.conversions, true],
			['aio', 'AI Overview', seen, seen],
			['position', 'First ad', (r) => POSITIONS[r.position] || '–', (r) => POSITIONS[r.position] || ''],
			['label', 'Label', (r) => tag(r.label), (r) => order.indexOf(r.label)],
		];
		let sort = { key: 'cost', down: true };
		const id = uid('table');
		const body = el('tbody');
		const heads = columns.map(([key, label, , , numeric]) => el('th', { scope: 'col', class: numeric ? 'is-num' : null }, el('button', { type: 'button', onclick: () => apply(key, sort.key === key ? !sort.down : Boolean(numeric)) }, label)));
		const pick = el('select', { id, onchange: () => apply(pick.value, ['cost', 'conversions'].includes(pick.value)) }, columns.map(([key, label]) => el('option', { value: key }, label)));

		function apply(key, down) {
			sort = { key, down };
			pick.value = key;
			const value = columns.find(([k]) => k === key)[3];
			const sorted = [...rows].sort((x, y) => {
				const [p, q] = [value(x), value(y)];
				return (typeof p === 'string' ? p.localeCompare(q, 'en-GB') : p - q) * (down ? -1 : 1);
			});
			heads.forEach((th, i) => { if (columns[i][0] === key) th.setAttribute('aria-sort', down ? 'descending' : 'ascending'); else th.removeAttribute('aria-sort'); });
			body.replaceChildren(...sorted.map((r) => el('tr', {}, columns.map(([k, label, text, , numeric]) => (k === 'term'
				? el('th', { scope: 'row' }, text(r))
				: el('td', { 'data-label': label, class: numeric ? 'is-num' : null }, text(r)))))));
		}
		apply('cost', true);

		const download = button('Download CSV', () => {
			const csv = toCsv([
				['Search term', 'Cost', 'Currency', 'Conversions', 'AI Overview', 'First ad', 'Label', 'Suggested next step', 'Device', 'Checked at'],
				...rows.map((r) => [r.term, r.cost.toFixed(2), file.currency || setup.currency, r.conversions, seen(r), POSITIONS[r.position] || '', LABELS[r.label][0], LABELS[r.label][1], run.device, r.checked]),
			]);
			const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
			const link = el('a', { href: url, download: 'ai-overview-ad-spend.csv' });
			document.body.append(link);
			link.click();
			link.remove();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		}, 'ghost-light');

		const used = order.filter((key) => rows.some((r) => r.label === key));
		return el('section', { class: 'alg-section' },
			el('h3', { class: 'audit-sub' }, 'All the searches we checked'),
			el('div', { class: 'alg-field alg-sort alg-noprint' }, el('label', { for: id }, 'Sort by'), pick),
			el('table', { class: 'alg-table' }, el('caption', { class: 'screen-reader-text' }, `Results by search term, checked on ${run.device}`), el('thead', {}, el('tr', {}, heads)), body),
			el('ul', { class: 'alg-small' }, used.map((key) => el('li', {}, el('strong', {}, LABELS[key][0]), `: ${LABELS[key][1]}.`))),
			el('div', { class: 'audit-actions alg-noprint' }, download, button('Download report (PDF)', () => window.print(), 'ghost-light')));
	}

	start(true);
});
