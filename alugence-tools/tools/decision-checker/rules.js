/**
 * Decision checker rules. No page code here, so the logic can be tested and
 * reviewed on its own. Changing this file lapses the recorded legal approval.
 */

function significance(a) {
	const strong = ['legal', 'job', 'finance', 'housing', 'health', 'education', 'service'];
	const e = a.effects || [];
	if (e.some((x) => strong.includes(x))) return 'yes';
	if (e.some((x) => ['price', 'reputation', 'other', 'unsure'].includes(x))) return 'unclear';
	if (e.length === 0) return 'unclear';
	return a.vulnerable === 'no' ? 'no' : 'unclear';
}

function humanInvolvement(a) {
	if (['some', 'after', 'never'].includes(a.review)) return 'not_meaningful';
	if (a.review !== 'every_before') return 'unclear';
	const r = a.reviewer || {};
	const answers = ['info', 'trained', 'authority', 'time'].map((k) => r[k]).concat(a.lowRanked);
	if (answers.includes('no')) return 'not_meaningful';
	return answers.every((x) => x === 'yes') ? 'meaningful' : 'unclear';
}

/**
 * @param {object} a Answers.
 * @param {object} options fixedRuleIsOutside: treat a fixed yes/no rule as outside the
 *   automated decision rules. Set in content.json. See docs/legal-review.md first.
 */
export function evaluate(a, options = {}) {
	const { fixedRuleIsOutside = true } = options;
	const result = (verdict, extra = {}) => ({ verdict, stops: [], actions: [], ...extra });
	if (a.personal === 'no') return result('OUT_NO_PERSONAL_DATA');
	if (a.output === 'admin') return result('OUT_NO_DECISION');
	if (a.output === 'fixed_rule' && fixedRuleIsOutside) return result('LIKELY_OUT_FIXED_RULE');

	const sig = significance(a);
	const human = humanInvolvement(a);
	if (sig === 'no') return result('LIKELY_OUT_NOT_SIGNIFICANT', { sig, human });
	if (human === 'meaningful') return result('DECISION_SUPPORT', { sig, human });

	const certain = a.personal === 'yes' && a.output !== 'unsure'
		&& sig === 'yes' && human === 'not_meaningful';

	const stops = [];
	const actions = [];
	if (a.special === 'yes') {
		if (a.specialCondition === 'none') stops.push('SPECIAL_CATEGORY');
		else if (!['consent', 'contract_law_spi'].includes(a.specialCondition)) actions.push('CONFIRM_SPECIAL_CONDITION');
	} else if (a.special !== 'no') actions.push('CHECK_SPECIAL_DATA');
	if (a.basis === 'rli') stops.push('LAWFUL_BASIS');
	else if (!a.basis || a.basis === 'unsure') actions.push('CONFIRM_LAWFUL_BASIS');
	for (const s of ['inform', 'represent', 'human', 'contest']) {
		if (!(a.safeguards || []).includes(s)) actions.push('SAFEGUARD_' + s.toUpperCase());
	}
	if (a.dpia !== 'yes') actions.push('DPIA');

	return result(certain ? 'LIKELY_ADM' : 'NEEDS_REVIEW', { sig, human, stops, actions });
}

/** Question ids that apply to these answers, in order. */
export function flow(a, options = {}) {
	const { fixedRuleIsOutside = true } = options;
	const ids = ['use', 'personal'];
	if (a.personal === 'no') return ids;
	ids.push('output');
	if (a.output === 'admin' || (a.output === 'fixed_rule' && fixedRuleIsOutside)) return ids;
	ids.push('effects', 'vulnerable', 'review');
	if (a.review === 'every_before') ids.push('reviewer', 'lowRanked');
	ids.push('special');
	if (a.special === 'yes') ids.push('specialCondition');
	ids.push('basis', 'safeguards', 'dpia', 'eu');
	return ids;
}

/** Drop answers to questions that no longer apply. */
export function prune(a, options = {}) {
	const keep = flow(a, options);
	return Object.fromEntries(Object.entries(a).filter(([id]) => keep.includes(id)));
}

/** Tick or untick one option in a "pick all" question, honouring exclusive options. */
export function toggle(selected, value, exclusive = []) {
	if (selected.includes(value)) return selected.filter((v) => v !== value);
	if (exclusive.includes(value)) return [value];
	return selected.filter((v) => !exclusive.includes(v)).concat(value);
}

/** The three checks shown on the result: yes, no, unclear or skipped. */
export function checks(a, r) {
	let decision = 'unclear';
	if (r.verdict.startsWith('OUT_') || r.verdict === 'LIKELY_OUT_FIXED_RULE') decision = 'no';
	else if (a.personal === 'yes' && a.output !== 'unsure') decision = 'yes';
	return {
		decision,
		significant: r.sig || 'skipped',
		automated: { not_meaningful: 'yes', meaningful: 'no', unclear: 'unclear' }[r.human] || 'skipped',
	};
}
