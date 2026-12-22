import { blocked, boot, button, client, copyButton, cta, el, errorBox, leadForm, show, track, turnstile, uid } from '@alugence/core';

const POLL_EVERY = 3000;
const POLL_FOR = 3 * 60 * 1000;
const TYPES = /\.(pdf|docx)$/i;

const STATUS = {
	clear: ['Clear', 'good'],
	partial: ['Partly covered', 'warn'],
	missing: ['Missing', 'bad'],
	not_applicable: ['Not applicable', ''],
	unconfirmed: ["Couldn't confirm", 'warn'],
};
const FREQUENCY = { one_off: 'One-off', monthly: 'Monthly', annual: 'Yearly', usage_based: 'Based on usage', unclear: 'Unclear' };
const VAT = { included: 'Included', excluded: 'Not included', not_stated: 'Not stated' };
const BANDS = { well_specified: 'good', settle_first: 'warn', too_many_gaps: 'bad' };

boot('quote-checker', (app, config) => {
	const api = client(config);
	// Kept while the visitor corrects something, so a failed check doesn't lose their work.
	const draft = { text: '', goal: '', file: null };

	const note = () => el('p', { class: 'form-notice alg-note' }, config.competitorNote);
	const remember = (token) => history.replaceState(token ? { alugenceReport: token } : null, '');

	/* ---- Form ---- */

	function start(message, first) {
		const id = uid('quote');
		const error = errorBox();
		const chosen = el('p', { class: 'alg-small', role: 'status' });
		const picker = el('input', { id: `${id}-file`, type: 'file', accept: '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'aria-describedby': `${id}-limits` });
		const text = el('textarea', { id: `${id}-text`, rows: 8, maxlength: config.maxChars, value: draft.text });
		const goal = el('textarea', { id: `${id}-goal`, rows: 3, maxlength: 500, value: draft.goal });
		const permission = el('input', { type: 'checkbox' });
		const check = turnstile(config, error.say);
		const submit = el('button', { type: 'submit', class: 'btn btn--solid' }, 'Check this quote');
		const megabytes = Math.floor(config.maxBytes / 1048576);
		const clear = button('Remove file', () => { picker.value = ''; pick(null); picker.focus(); }, 'ghost-light');
		text.addEventListener('input', () => { draft.text = text.value; });
		goal.addEventListener('input', () => { draft.goal = goal.value; });

		function pick(file) {
			error.say('');
			if (file && !TYPES.test(file.name)) { error.say('Please choose a PDF or DOCX file.'); picker.value = ''; return; }
			if (file && file.size > config.maxBytes) { error.say(`That file is over ${megabytes} MB. Try a smaller version, or paste the text.`); picker.value = ''; return; }
			draft.file = file;
			chosen.textContent = file ? `Ready to check: ${file.name}` : '';
			clear.hidden = !file;
			pasted.hidden = Boolean(file);
		}
		picker.addEventListener('change', () => { if (picker.files[0]) pick(picker.files[0]); });

		const drop = el('div', { class: 'alg-drop alg-field' },
			el('label', { for: `${id}-file` }, 'Upload a PDF or DOCX'),
			picker,
			el('p', { class: 'alg-small', id: `${id}-limits` }, `Or drop it here. Up to ${megabytes} MB and 30 pages.`),
			chosen, clear);
		['dragenter', 'dragover'].forEach((type) => drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.add('is-over'); }));
		['dragleave', 'drop'].forEach((type) => drop.addEventListener(type, (e) => { e.preventDefault(); drop.classList.remove('is-over'); }));
		drop.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) { picker.value = ''; pick(e.dataTransfer.files[0]); } });

		const pasted = el('div', { class: 'alg-field' }, el('label', { for: `${id}-text` }, 'Or paste the text'), text);

		const form = el('form', { novalidate: true },
			drop, pasted, note(),
			el('div', { class: 'alg-field' },
				el('label', { for: `${id}-goal` }, 'What do you want this project to achieve?', el('span', { class: 'audit-optional' }, ' (optional)')),
				goal),
			el('label', { class: 'audit-choice' }, permission, el('span', {}, "I'm allowed to share this document for analysis.")),
			el('p', { class: 'alg-small' }, 'We send it to Anthropic, our AI supplier, and delete our copy when the check ends. ', el('a', { href: '#data-handling' }, 'How we handle your document')),
			check.node, error,
			el('div', { class: 'audit-actions' }, submit));

		form.addEventListener('submit', async (event) => {
			event.preventDefault();
			error.say('');
			if (!draft.file && !text.value.trim()) { error.say('Please upload a document or paste some text.'); picker.focus(); return; }
			if (!permission.checked) { error.say("Please confirm you're allowed to share this document."); permission.focus(); return; }
			if (!check.token()) { error.say('Please wait for the security check to finish, then try again.'); return; }
			const body = new FormData();
			if (draft.file) body.append('file', draft.file);
			else body.append('text', text.value);
			body.append('goal', goal.value);
			body.append('permission', '1');
			body.append('turnstile', check.token());
			submit.disabled = true;
			submit.textContent = draft.file ? 'Uploading…' : 'Sending…';
			track('tool_start', config.tool);
			try {
				const { token } = await api('POST', '/quote-checks', body);
				remember(token);
				waiting(token);
			} catch (e) {
				if (['limit', 'cap', 'unavailable'].includes(e.code)) { show(app, blocked(config, e.message)); return; }
				submit.disabled = false;
				submit.textContent = 'Check this quote';
				check.reset();
				error.say(e.message);
			}
		});

		show(app, el('div', { class: 'audit-card' },
			el('p', { class: 'audit-kicker' }, 'Free · no email needed'),
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Upload or paste the quote'),
			el('p', {}, "We check how completely it covers ten things a buyer needs. We don't rate the supplier or judge the price."),
			form), { focus: !first });
		pick(draft.file);
		if (message) error.say(message);
	}

	/* ---- Waiting ---- */

	const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

	async function waiting(token) {
		const status = el('p', { role: 'status' }, 'Reading the document and checking it against ten points. This usually takes a minute or two.');
		show(app, el('div', { class: 'audit-card' },
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Checking your quote'),
			el('div', { class: 'alg-wait' }, el('span', { class: 'alg-spinner', 'aria-hidden': 'true' }), status)));

		const until = Date.now() + POLL_FOR;
		let failures = 0;
		while (Date.now() < until) {
			try {
				const job = await api('GET', `/quote-checks/${token}`);
				failures = 0;
				if (finished(token, job)) return;
			} catch (e) {
				if (e.status === 404) { remember(null); start(e.message); return; }
				if (++failures > 5) { slow(token, "We've lost contact with the server, but the check may still be running."); return; }
			}
			await wait(POLL_EVERY);
		}
		slow(token, "This one is taking longer than usual. You can leave this page and we'll email you the link.");
	}

	function finished(token, job) {
		if (job.status === 'done') { draft.file = null; draft.text = ''; report(token, job); return true; }
		if (job.status === 'failed') { remember(null); start(job.message); return true; }
		return false;
	}

	function slow(token, message) {
		show(app, el('div', { class: 'audit-card' },
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Still working on it'),
			el('p', {}, message),
			el('div', { class: 'audit-actions' }, button('Check again', () => waiting(token), 'ghost-light')),
			leadForm(config, api, {
				title: 'Email me the link',
				submit: 'Email me when it is ready',
				payload: () => ({ token }),
				done: "Thanks. We'll email you when the check ends.",
			})));
	}

	/* ---- Report ---- */

	const where = (item) => {
		if (item.scan) return item.page ? `Read from a scan, check against page ${item.page}` : 'Read from a scan, check against the document';
		return item.page ? `Page ${item.page}` : null;
	};
	const quote = (item) => {
		if (!item.quote) return null;
		const source = where(item);
		return el('blockquote', { class: 'alg-quote' }, `“${item.quote}”`, source ? el('cite', {}, source) : null);
	};
	const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

	function report(token, job) {
		const r = job.report;
		const scored = r.score !== null;
		const notAQuote = r.type === 'other';
		track('tool_complete', config.tool, r.bandKey || 'no_score');
		const error = errorBox();

		const remove = button('Delete now', async () => {
			if (!window.confirm('Delete this report for good?')) return;
			remove.disabled = true;
			try {
				await api('POST', `/quote-checks/${token}/delete`);
				remember(null);
				show(app, el('div', { class: 'audit-card' },
					el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Report deleted'),
					el('p', {}, 'The private link no longer works.'),
					el('div', { class: 'audit-actions' }, button('Check another quote', () => start()))));
			} catch (e) {
				remove.disabled = false;
				error.say(e.message);
			}
		}, 'ghost-light');

		show(app, el('div', { class: 'audit-card audit-card--results' },
			el('p', { class: 'audit-kicker' }, scored ? `${r.score} out of 100` : 'No score'),
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, scored ? r.band : 'Not enough to assess'),
			scored ? el('p', {}, el('span', { class: `alg-tag alg-tag--${BANDS[r.bandKey]}` }, 'How complete the document is')) : null,
			el('p', { class: 'alg-lead' }, scored || !notAQuote ? r.summary : "This doesn't look like a quote for a technology or AI project, so we haven't scored it."),
			scored || notAQuote ? null : el('p', {}, "Too few of our checks could be confirmed in this document to give a fair score."),
			r.flagged ? el('div', { class: 'alg-stop' },
				el('h3', {}, 'Hidden or unusual instructions'),
				el('p', {}, 'This document contains text that seems written to influence a review. We ignored it. Ask the supplier why it is there.')) : null,
			note(),

			r.costs.length ? el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'Costs found'),
				el('p', { class: 'alg-small' }, "Copied as written. We haven't added them up."),
				el('table', { class: 'alg-table' },
					el('thead', {}, el('tr', {}, ['Item', 'Amount', 'How often', 'VAT', 'Where'].map((h) => el('th', { scope: 'col' }, h)))),
					el('tbody', {}, r.costs.map((c) => el('tr', {},
						el('th', { scope: 'row' }, c.item),
						el('td', { 'data-label': 'Amount' }, c.amount),
						el('td', { 'data-label': 'How often' }, FREQUENCY[c.frequency]),
						el('td', { 'data-label': 'VAT' }, VAT[c.vat]),
						el('td', { 'data-label': 'Where' }, where(c) || 'No page number')))))) : null,

			notAQuote ? null : el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'The ten checks'),
				el('ul', { class: 'alg-rows' }, r.checks.map((c) => el('li', {},
					el('div', { class: 'alg-rows__head' }, el('span', {}, c.label),
						el('span', { class: `alg-tag${STATUS[c.status][1] ? ` alg-tag--${STATUS[c.status][1]}` : ''}` }, STATUS[c.status][0])),
					c.finding ? el('p', {}, c.finding) : null,
					c.status === 'unconfirmed' ? el('p', {}, "We couldn't match this to the wording in your document, so it isn't in the score.") : null,
					quote(c),
					c.why ? el('p', {}, el('strong', {}, 'Why it matters: '), c.why) : null)))),

			r.vague.length ? el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'Vague promises'),
				el('ul', { class: 'alg-rows' }, r.vague.map((v) => el('li', {}, quote(v), el('p', {}, el('strong', {}, 'Ask for: '), v.ask))))) : null,

			r.questions.length ? el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'Questions to send the supplier'),
				el('ol', {}, r.questions.map((q) => el('li', {}, q))),
				copyButton('Copy the questions', () => r.questions.map((q, i) => `${i + 1}. ${q}`).join('\n'))) : null,

			r.simpler ? el('section', { class: 'alg-section' }, el('h3', { class: 'audit-sub' }, 'Worth asking first'), el('p', {}, r.simpler)) : null,

			cta(config, { title: 'Want a second opinion?', label: 'Book a call', band: r.bandKey || 'no_score' }),

			leadForm(config, api, {
				title: 'Email me the link',
				submit: 'Email me the link',
				text: "We'll send the private link to this report, not the report itself.",
				band: r.bandKey || 'no_score',
				payload: () => ({ token }),
			}),

			el('section', { class: 'alg-noprint' },
				el('h3', { class: 'audit-sub' }, 'Keep or delete this report'),
				el('p', { class: 'alg-small' }, `We've deleted your document. The report stays at its private link until ${day(job.expires)}. Anyone with the link can read it.`),
				copyButton('Copy private link', () => `${config.pageUrl}#report=${token}`),
				error,
				el('div', { class: 'audit-actions' }, remove, button('Print or save as PDF', () => window.print(), 'ghost-light'), button('Check another quote', () => { remember(null); start(); }, 'ghost-light'))),
			el('p', { class: 'alg-small' }, 'AI read this document and can make mistakes. Check anything important against the original. This is not legal advice.')));
	}

	const saved = history.state && history.state.alugenceReport;
	if (saved) waiting(saved);
	else start('', true);
	// Opening a private link in a tab that already shows this page.
	window.addEventListener('hashchange', () => {
		const match = /^#report=([a-f0-9]{32})$/.exec(window.location.hash);
		if (match) { history.replaceState({ alugenceReport: match[1] }, '', window.location.pathname + window.location.search); waiting(match[1]); }
	});
});
