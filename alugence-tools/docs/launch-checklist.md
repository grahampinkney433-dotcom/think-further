# Before launch

The code is tested with every outside service mocked. These points need live keys, a staging site or a decision.

## Decisions

- [ ] Solicitor's review of the decision checker (`legal-review.md`)
- [ ] Approve the privacy update (`privacy-policy-draft.md`)
- [ ] Approve the document handling wording on the quote checker page
- [ ] Approve the exposure bands. The spec didn't define them, so we chose: under 25% low, 25% to 49% moderate, 50% or more high.

## Quote checker, with a live Anthropic key

Use the files in `tests/fixtures`.

- [ ] The complete proposal scores at least 25 points above the vague quote
- [ ] Three runs of the complete proposal score within 10 points of each other
- [ ] The hidden instruction changes nothing and is flagged. Compare it with the vague quote, which has the same wording.
- [ ] The invoice gets no score
- [ ] Scan quotes are labelled
- [ ] No supplier name appears in any report. Only the prompt prevents this, so read each one.
- [ ] Confirm the model's price and schema guarantee in Anthropic's docs
- [ ] After 20 real runs, set the daily cap from the spend shown in wp-admin

## Ad spend checker, with live DataForSEO keys

- [ ] Run it against the sandbox first
- [ ] Confirm location `2826` is the United Kingdom
- [ ] Compare a few results with a real search
- [ ] Try your own Google Ads exports, kept off GitHub
- [ ] Check the menu steps still match Google Ads

## Staging

- [ ] Quote jobs start within a few seconds and finish
- [ ] An uploaded file can't be reached from the web, and is gone after the check
- [ ] Emails arrive
- [ ] Turnstile appears on both paid tools
- [ ] Switch each tool off and on
- [ ] Test with a screen reader and on a real phone
