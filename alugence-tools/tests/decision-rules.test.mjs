import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checks, evaluate, flow, prune, toggle } from '../tools/decision-checker/rules.js';

const content = JSON.parse(readFileSync(new URL('../tools/decision-checker/content.json', import.meta.url)));
const FOUR = ['SAFEGUARD_INFORM', 'SAFEGUARD_REPRESENT', 'SAFEGUARD_HUMAN', 'SAFEGUARD_CONTEST'];
const allYes = { info: 'yes', trained: 'yes', authority: 'yes', time: 'yes' };
const cv = { use: 'recruitment', personal: 'yes', output: 'scores', effects: ['job'], vulnerable: 'no', review: 'never', special: 'no', basis: 'legitimate_interests', safeguards: [], dpia: 'no' };
const reviewed = { ...cv, review: 'every_before', reviewer: allYes, lowRanked: 'yes' };
const credit = { ...cv, use: 'credit', output: 'decides', effects: ['finance'] };

const cases = [
	['1 no personal data', { use: 'other', personal: 'no' }, 'OUT_NO_PERSONAL_DATA', [], []],
	['2 fixed right-to-work question', { personal: 'yes', output: 'fixed_rule' }, 'LIKELY_OUT_FIXED_RULE', [], []],
	['3 CV scoring, never reviewed', cv, 'LIKELY_ADM', [], [...FOUR, 'DPIA']],
	['4 every case properly reviewed', reviewed, 'DECISION_SUPPORT', [], []],
	['5 low-ranked never seen', { ...reviewed, lowRanked: 'no' }, 'LIKELY_ADM', [], null],
	['6 training unsure', { ...reviewed, reviewer: { ...allYes, trained: 'unsure' } }, 'NEEDS_REVIEW', [], null],
	['7 health data, no condition', { ...credit, special: 'yes', specialCondition: 'none' }, 'LIKELY_ADM', ['SPECIAL_CATEGORY'], null],
	['8 recognised legitimate interests', { ...credit, basis: 'rli' }, 'LIKELY_ADM', ['LAWFUL_BASIS'], null],
	['9 no important effects', { ...cv, effects: ['none'], vulnerable: 'no' }, 'LIKELY_OUT_NOT_SIGNIFICANT', [], []],
	['10 vulnerable people affected', { ...cv, effects: ['none'], vulnerable: 'yes' }, 'NEEDS_REVIEW', [], null],
	['11 personalised pricing', { ...cv, use: 'pricing', effects: ['price'] }, 'NEEDS_REVIEW', [], null],
];
for (const [name, answers, verdict, stops, actions] of cases) {
	test(`spec case ${name}`, () => {
		const r = evaluate(answers);
		assert.equal(r.verdict, verdict);
		assert.deepEqual(r.stops, stops);
		if (actions) assert.deepEqual(r.actions, actions);
		assert.ok(content.verdicts[r.verdict]);
	});
}

test('changing an earlier answer clears later ones that no longer apply', () => {
	const full = { ...reviewed, special: 'yes', specialCondition: 'consent', eu: 'yes' };
	assert.deepEqual(prune(full), full);
	const notReviewed = prune({ ...full, review: 'some' });
	assert.ok(!('reviewer' in notReviewed) && !('lowRanked' in notReviewed));
	assert.ok(!('specialCondition' in prune({ ...full, special: 'no' })));
	assert.deepEqual(prune({ ...full, output: 'admin' }), { use: 'recruitment', personal: 'yes', output: 'admin' });
	assert.deepEqual(prune({ ...full, personal: 'no' }), { use: 'recruitment', personal: 'no' });
});

test('skip logic', () => {
	assert.deepEqual(flow({ personal: 'yes', output: 'fixed_rule' }), ['use', 'personal', 'output']);
	assert.ok(!flow(cv).includes('reviewer'));
	assert.ok(flow(reviewed).includes('lowRanked'));
	assert.ok(!flow(cv).includes('specialCondition'));
});

test('"none" and "not sure" cannot be combined with other effects', () => {
	const ex = content.questions.effects.exclusive;
	assert.deepEqual(toggle(['job', 'housing'], 'none', ex), ['none']);
	assert.deepEqual(toggle(['none'], 'job', ex), ['job']);
	assert.deepEqual(toggle(['none'], 'unsure', ex), ['unsure']);
	assert.deepEqual(toggle(['job', 'price'], 'job', ex), ['price']);
});

test('fixed rules can be moved inside the rules without touching the logic', () => {
	const options = { fixedRuleIsOutside: false };
	assert.equal(evaluate({ ...cv, output: 'fixed_rule' }, options).verdict, 'LIKELY_ADM');
	assert.ok(flow({ personal: 'yes', output: 'fixed_rule' }, options).includes('effects'));
});

test('three checks', () => {
	assert.deepEqual(checks(cv, evaluate(cv)), { decision: 'yes', significant: 'yes', automated: 'yes' });
	assert.deepEqual(checks(reviewed, evaluate(reviewed)), { decision: 'yes', significant: 'yes', automated: 'no' });
	assert.equal(checks({ personal: 'no' }, evaluate({ personal: 'no' })).significant, 'skipped');
});

test('content covers every code, and verdicts avoid banned words', () => {
	for (const code of [...FOUR, 'DPIA', 'CONFIRM_SPECIAL_CONDITION', 'CHECK_SPECIAL_DATA', 'CONFIRM_LAWFUL_BASIS', 'RESPOND']) assert.equal(content.actions[code].length, 2);
	for (const id of flow({ ...reviewed, special: 'yes' })) assert.ok(content.questions[id], id);
	for (const v of Object.values(content.verdicts)) assert.doesNotMatch(v.heading + v.reason, /\b(compliant|legal|illegal|safe)\b/i);
});
