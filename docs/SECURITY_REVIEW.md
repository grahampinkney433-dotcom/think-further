# Security review

Done 26 December 2026 by reading the code and running tests. **This was a self-review. Have someone independent test the live app before you take real customers.**

## What was checked

| Area | Result | Proof |
| --- | --- | --- |
| One customer reading another's data, through the app, API, MCP, shared links and assistant | Blocked in the database | `tests/db/isolation.test.ts`, `report.test.ts`, `parity.test.ts` |
| Pages, actions and routes a stranger can call | 10 open actions and 18 open routes, each listed with its protection. A new one fails the build until someone lists it | `tests/unit/surface.test.ts` |
| Plan limits avoided through the app, API or MCP | Enforced on the server from Stripe's messages | `quota.test.ts`, `billing.test.ts` |
| The app being tricked into calling private addresses | Every address is resolved, checked, pinned and checked again after a redirect. One file does all such calls | `foundation.test.ts`, `surface.test.ts` |
| Forged or repeated messages from Stripe and Shopify | Signatures checked; repeats and late arrivals are safe | `billing.test.ts`, `revenue.test.ts` |
| Harmful HTML in AI answers, web pages, drafts and logos | Cleaned before display, and a strict content policy as a second wall | `report.test.ts`, `site.test.ts` |
| Hidden instructions in answers and pages | Marked as untrusted. The assistant can only read, and a person approves every change | `parity.test.ts` |
| Personal data sent to AI models | Names, contact details and order rows are not sent. Free text is cleaned | `revenue.test.ts`, `foundation.test.ts` |
| Keys for customers' tools | Encrypted, with the key outside the database. Never shown again | `revenue.test.ts` |
| Guessing passwords and flooding forms | Limits by address and network. Sign-up and reset replies do not reveal who has an account | `ratelimit.test.ts` |
| Clickjacking, script injection, plain HTTP | Headers on every page | `src/proxy.ts`, `next.config.ts` |
| Known faults in packages | None on the day. CI checks each change | `npm audit` |
| Secrets in the public repository | None found. Checked before each commit and in CI | `npm run secrets` |

## Found and fixed in this review

- Error reports could have repeated an email address or share link from an error message. They are now removed first, and Sentry's own collection of cookies, headers, page bodies and people is off.
- The browser was allowed to contact Sentry, which nothing uses. That permission is gone.

## Accepted for now

| Risk | Why it is acceptable | What would change that |
| --- | --- | --- |
| Styles may be written inline | The chart and theme code needs it. Scripts are still locked down | A report of misuse |
| Visitor addresses come from the host's own header | Vercel sets it and a visitor cannot forge it | Moving to another host: check which header it sets |
| No two-step sign-in with an app | Google and company sign-in cover it for most teams | Customer demand |
| The Google Ads permission allows changes | Google has no read-only choice. A test checks that the code never writes | Google adding one |
| Jobs use the database's owner account | They work across customers. No visitor's request reaches it except through checked services | n/a |

## Settings to choose at launch

- Supabase: turn on leaked-password protection and secure password change, and set the minimum length to 10.
- GitHub: turn on secret scanning, push protection and Dependabot alerts.
- Two-step sign-in for you on GitHub, Vercel, Supabase, Stripe, DataForSEO, Resend and your DNS host.
