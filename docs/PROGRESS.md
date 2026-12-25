# Progress

What works, what does not, and the test results at each phase gate. Cost figures here are modelled, never measured, while the repo is public.

## Phase 0: verify and plan

- Created the orphan branch, licence, working rules, secret scanning and CI.
- Re-checked 19 competitors through search extracts. Vendor sites themselves are blocked from the build environment. Added 10 features (P60 to P69).
- Read the DataForSEO API reference, Perplexity docs and Google's GA4 help directly.
- The cost model reproduces the spec's table: Starter $5.51, a 44.9% margin. On live mode it would cost $12.23.
- **Found:** DataForSEO needs a separate written agreement before answer data can go out through an API or MCP server. Those routes return only our own metrics until then.
- **Gate:** passed on Graham's instruction to continue without approval.

## Phase 1: foundation

**Works**
- Sign-up, email confirmation, log in, password reset, invitations, five roles including view-only clients. Tested against the real Supabase Auth server running locally.
- Row-level security on every table. A test fills more than 50 tables for one customer and proves another cannot read or change any of them as a user, API key or shared link.
- Stripe trial with a card, paid, failed payment (tracking stops after day 3, read-only after day 7), cancelled. Webhooks are signed, safe to repeat and safe out of order. One trial per website and per card.
- Prompt, project, country, page-check and credit limits. A cost ledger, a cap per customer, a global daily cap and a kill switch.
- Admin page, style guide in light and dark, branded emails.

**Not proven yet**
- Stripe was tested against a stand-in written from its docs, not a real test account. The same goes for Resend.
- Google sign-in and SAML need accounts, so only the code paths exist.
- alugence.ai could not be opened from the build environment, so the style guide was checked against the theme's CSS tokens, not beside the live homepage.

**Tests:** 37 unit, 23 database, 5 browser. **Found and fixed:** people who accepted an invitation were sent back to it; hidden tooltips made pages scroll sideways.
**Cost against model:** nothing measured, because no paid calls were made.

## Phase 2: tracking and visibility

**Works**
- Daily checks on ChatGPT, Gemini, Google AI Overviews and AI Mode, and weekly on Perplexity, through the cheaper standard queue. Every answer is stored in full with its links, products, ads, places and searches.
- The free public check, which follows a visitor through sign-up into their new workspace.
- Set-up that reads the customer's home page and suggests competitors and prompts, with a first answer within a minute on test data.
- Visibility, Prompts, Sources, Answers and Settings screens, in light, dark and phone sizes.
- A demo workspace with 120 days of made-up data, built in about 15 seconds by `npm run db:seed-demo`.

**Not proven yet**
- No real engine answer has been collected, because there is no DataForSEO account. The adapters are written from its docs and tested against a stand-in.
- The spec's gate tests on 100 hand-labelled real answers and three days of live tracking need that account. They are listed in `NEEDS_GRAHAM.md`.

**Found and fixed:** the first page after set-up could load before any check existed and look broken; phone charts had unreadably small labels; extra checks were counted in daily rates.
**Cost against model:** nothing measured, because no paid calls were made.
