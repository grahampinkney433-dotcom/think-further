import { boot, button, client, copyButton, cta, el, errorBox, leadForm, show, track, uid } from '@alugence/core';
import { checks, evaluate, flow, prune, toggle } from '@alugence/rules';

const CHECK_WORDS = { yes: 'Yes', no: 'No', unclear: 'Unclear', skipped: 'Not needed' };

boot('decision-checker', (app, config) => {
	const { content } = config;
	const { questions } = content;
	const options = { fixedRuleIsOutside: content.fixedRuleIsOutside };
	const api = client(config);

	// Memory only. Nothing is saved or sent.
	let answers = {};
	let at = 0;

	const labelFor = (id, value) => {
		const found = questions[id].options.find(([v]) => v === value);
		return found ? found[1] : '';
	};

	/* ---- Start ---- */

	function intro(first) {
		show(app, el('div', { class: 'audit-card' },
			el('p', { class: 'audit-kicker' }, 'Up to 12 questions · no email needed'),
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Check one tool at a time'),
			el('p', {}, 'Think of one system you use to screen, score or approve people, then answer for that system. Your answers stay in this browser tab.'),
			el('p', { class: 'alg-small' }, 'The result comes from fixed rules, not AI, so the same answers always give the same result.'),
			el('div', { class: 'audit-actions' }, button('Start the check', () => { track('tool_start', config.tool); question(); })),
			reviewed()), { focus: !first });
	}

	const reviewed = () => (config.reviewed ? el('p', { class: 'alg-small' }, `Rules last reviewed: ${config.reviewed}`) : null);

	/* ---- Questions ---- */

	function question() {
		const ids = flow(answers, options);
		const id = ids[at];
		const q = questions[id];
		const error = errorBox();
		const helpId = q.help ? uid('help') : null;
		const next = el('button', { type: 'submit', class: 'btn btn--solid' }, 'Next');

		let fields;
		if (q.grid) fields = q.rows.map(([key, text]) => el('fieldset', { class: 'alg-grid' }, el('legend', {}, text), choices(id, q, key)));
		else fields = choices(id, q);

		const form = el('form', { novalidate: true },
			el('fieldset', { class: 'audit-q', 'aria-describedby': helpId },
				el('legend', { class: 'audit-card__title alg-h2', 'data-focus': true }, q.text),
				q.help ? el('p', { class: 'alg-help', id: helpId }, q.help) : null,
				fields),
			error,
			el('div', { class: 'audit-actions' },
				button('Back', () => { if (at === 0) intro(); else { at--; question(); } }, 'ghost-light'),
				next));

		form.addEventListener('submit', (event) => {
			event.preventDefault();
			if (!answered(id, q)) {
				error.say(q.grid ? 'Please choose an answer for each line.' : 'Please choose an answer. "Not sure" is fine.');
				return;
			}
			answers = prune(answers, options);
			const now = flow(answers, options);
			if (at >= now.length - 1) result();
			else { at++; question(); }
		});

		// The number of questions depends on the answers, so show a share rather than "3 of 12".
		const total = flow({ personal: 'yes', output: 'scores', ...answers }, options).length;
		const share = Math.round((100 * at) / total);
		show(app, el('div', { class: 'audit-card' },
			el('div', { class: 'audit-progress', role: 'progressbar', 'aria-label': 'Progress', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(share) },
				el('span', { class: 'audit-progress__bar', style: `width:${share}%` })),
			el('p', { class: 'audit-kicker' }, `Question ${at + 1}`),
			form));
	}

	function answered(id, q) {
		if (q.grid) return q.rows.every(([key]) => (answers[id] || {})[key]);
		if (q.multiple) return !q.required || (answers[id] || []).length > 0;
		return Boolean(answers[id]);
	}

	function choices(id, q, row) {
		const name = uid('q');
		const boxes = q.options.map(([value, label]) => {
			const input = el('input', { type: q.multiple ? 'checkbox' : 'radio', name, value, checked: isChosen(id, q, value, row) });
			input.addEventListener('change', () => {
				if (q.multiple) {
					answers[id] = toggle(answers[id] || [], value, q.exclusive);
					boxes.forEach(([box]) => { box.checked = answers[id].includes(box.value); });
				} else if (row) answers[id] = { ...answers[id], [row]: value };
				else answers[id] = value;
			});
			return [input, el('label', { class: 'audit-choice' }, input, el('span', {}, label))];
		});
		return el('div', { class: 'audit-choices' }, boxes.map(([, label]) => label));
	}

	function isChosen(id, q, value, row) {
		if (q.multiple) return (answers[id] || []).includes(value);
		return (row ? (answers[id] || {})[row] : answers[id]) === value;
	}

	/* ---- Result ---- */

	/** Quote the answers that led to this verdict. */
	function because(verdict) {
		return content.verdicts[verdict].because.filter((id) => answers[id] !== undefined).flatMap((id) => {
			const q = questions[id];
			const a = answers[id];
			if (q.grid) {
				return q.rows.filter(([key]) => a[key] !== 'yes').map(([key, text]) => [`Reviewer has: ${text.charAt(0).toLowerCase()}${text.slice(1)}`, labelFor(id, a[key])]);
			}
			if (verdict === 'NEEDS_REVIEW' && (id === 'personal' || id === 'lowRanked') && a === 'yes') return [];
			const text = Array.isArray(a) ? a.map((v) => labelFor(id, v)).join(', ') : labelFor(id, a);
			return [[q.text, text]];
		});
	}

	function noticeParagraphs() {
		const { purposes, outcomes, paragraphs } = content.notice;
		const [purpose, who] = purposes[answers.use] || ['[purpose]', '[who]'];
		const effects = (answers.effects || []).map((e) => outcomes[e]).filter(Boolean);
		const affected = effects.length ? `it could affect ${effects.join(', ').replace(/, ([^,]*)$/, ' and $1')}. [Describe the possible outcomes]` : '[possible outcomes]';
		return paragraphs.map(([kind, text]) => [kind, text.replace('{purpose}', purpose).replace('{who}', who).replace('{outcomes}', affected)]);
	}

	/** Highlight anything still in square brackets. */
	const highlight = (text) => text.split(/(\[[^\]]+\])/).filter(Boolean).map((part) => (part.startsWith('[') ? el('mark', {}, part) : part));

	function result() {
		const r = evaluate(answers, options);
		const verdict = content.verdicts[r.verdict];
		const adm = Boolean(verdict.notice);
		const order = Object.keys(content.actions);
		const actions = r.actions.concat(adm ? ['RESPOND'] : []).sort((a, b) => order.indexOf(a) - order.indexOf(b));
		const three = checks(answers, r);
		const notice = adm ? noticeParagraphs() : null;
		track('tool_complete', config.tool, r.verdict);

		show(app, el('div', { class: 'audit-card audit-card--results' },
			el('p', { class: 'audit-kicker' }, 'Your result'),
			el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, verdict.heading),
			el('p', { class: 'alg-lead' }, verdict.reason),
			el('div', { class: 'alg-section' },
				el('p', { class: 'alg-label' }, 'Based on what you told us:'),
				el('ul', {}, because(r.verdict).map(([q, a]) => el('li', {}, `${q} `, el('strong', {}, `“${a}”`))))),
			answers.eu === 'yes' ? el('div', { class: 'form-notice form-notice--success' }, el('p', {}, content.euNote)) : null,

			r.stops.length ? el('div', { class: 'alg-stop' },
				el('h3', {}, 'Stop and check this first'),
				r.stops.map((code) => el('p', {}, content.stops[code]))) : null,

			el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'The three checks'),
				el('p', { class: 'alg-small' }, 'The rules apply when all three are "yes".'),
				el('ul', { class: 'alg-rows' }, Object.entries(three).map(([key, value]) => el('li', {},
					el('div', { class: 'alg-rows__head' }, el('span', {}, content.checks[key]),
						el('span', { class: `alg-tag${value === 'unclear' ? ' alg-tag--warn' : ''}` }, CHECK_WORDS[value])))))),

			actions.length ? el('section', { class: 'audit-recs' },
				el('h3', { class: 'audit-sub' }, 'What to do, most urgent first'),
				el('ol', { class: 'audit-recs__list' }, actions.map((code) => el('li', {},
					el('div', {}, el('strong', {}, content.actions[code][0]), el('br'), content.actions[code][1]))))) : null,

			notice ? el('section', { class: 'alg-section' },
				el('h3', { class: 'audit-sub' }, 'Draft notice to adapt'),
				el('p', { class: 'alg-small' }, 'Fill in the highlighted parts, and only promise what you can do.'),
				el('div', { class: 'alg-notice' }, notice.map(([kind, text]) => el(kind === 'h' ? 'h4' : 'p', {}, highlight(text)))),
				copyButton('Copy the notice', () => notice.map(([, text]) => text).join('\n\n')),
				el('p', { class: 'alg-small' }, content.noticeWarning)) : null,

			el('p', {}, el('strong', {}, content.disclaimer)),
			verdict.cta
				? cta(config, { title: verdict.cta, band: r.verdict })
				: cta(config, { title: 'See other free tools', label: 'Free tools', url: config.toolsUrl, band: r.verdict }),

			leadForm(config, api, {
				text: "We'll email your result and action list.",
				note: "We'll store your result and action list with your details, but not your answers.",
				band: r.verdict,
				payload: () => ({ verdict: r.verdict, stops: r.stops, actions }),
			}),

			el('p', { class: 'alg-small' }, 'Sources: ', content.sources.flatMap((s, i) => [i ? ', ' : '', el('a', { href: s.url, rel: 'noopener' }, s.label)]), '.'),
			reviewed(),
			el('div', { class: 'audit-actions alg-noprint' },
				button('Change my answers', () => { at = 0; question(); }, 'ghost-light'),
				button('Start again', () => { answers = {}; at = 0; intro(); }, 'ghost-light'))));
	}

	intro(true);
});
