# Legal review: Automated Decision Checker

**Status: awaiting review.** The tool stays closed to visitors until this is done.

To approve, record the reviewer, date and rules version in wp-admin → Alugence Tools. The version includes a fingerprint, so any change to the rules or wording closes the tool again.

The reviewer needs `tools/decision-checker/content.json` (wording), `rules.js` (logic) and `pages/decision-checker.html` (page copy). Signed-in editors can try the tool on its page.

## Decide this first

**Fixed rules.** The spec says a tool that "only applies a fixed yes/no rule we wrote" falls outside the rules, and that's how it's built. Commentary on the ICO's final guidance, published in December 2026, suggests this may be wrong. It reports that the ICO dropped its draft wording on simple rules set by a person, and that setting a rule in advance doesn't count as meaningful human involvement.

If the reviewer agrees, change `"fixedRuleIsOutside": true` to `false` in `content.json`. Fixed rules then go through the same questions as other tools.

We couldn't open the ICO's own page while building this, so please check the guidance itself:

- [Burges Salmon: what has changed](https://www.burges-salmon.com/articles/102oefe/ico-finalises-its-automated-decision-making-guidance-what-has-changed-and-what)
- [Lewis Silkin: the ICO's final guidance](https://www.lewissilkin.com/insights/2026/12/17/automated-decision-making-under-the-uk-gdpr-icos-final-guidance-102of3y)

## Also check

1. **Explicit consent for sensitive data.** Article 22B(2) needs the decision to be based entirely on data the person consented to. The tool doesn't ask that.
2. **Recognised legitimate interests.** Article 22B(4) applies when a decision relies on this basis "entirely or partly". The tool lets people pick only one lawful basis.
3. **Response times.** The draft notice promises a reply within one month, and up to two more for complex cases.
4. **The three checks.** Is "probably apply" the right strength for each verdict?
5. **The draft notice**, the disclaimer and the four questions on the page.
6. **Source links.** Confirm the two ICO addresses still work.

## What we confirmed

We read section 80 on [legislation.gov.uk](https://www.legislation.gov.uk/ukpga/2025/18/section/80). It inserts Articles 22A to 22D, in force from 5 February 2026.

## Next review

Review again when the ICO consults on its code of practice, expected in spring 2027, or after 12 months.
