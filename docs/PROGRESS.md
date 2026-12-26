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

## Phase 3: revenue

**Works**
- Connections to Shopify, WooCommerce, HubSpot, Salesforce, Klaviyo, Google Analytics, Search Console, Google Ads and Adobe Analytics, plus CSV files for orders, leads, products and customer questions. All are read-only in our code, tokens are encrypted, and one click disconnects.
- A small website script that spots visits from AI assistants and asks "How did you hear about us?". A WordPress plugin and a Shopify snippet pass the visit to the order.
- The Revenue page: AI revenue and leads by evidence, by assistant, page, product, region and prompt; quality against other channels; what each prompt may be worth; adverts beside AI; and a page that checks our totals against the shop and analytics.
- Customer groups of 20 or more people, personas, and prompts made from real customer questions with personal details removed.

**Not proven yet**
- No real shop, CRM or analytics account has been connected. Every connector was written from its docs or official library and tested against a stand-in. They are `blocked` in `PARITY.md` until an account exists.
- The WordPress plugin passes a syntax check. It has not run inside a real WooCommerce shop, and the Shopify snippet has not run in a real theme.

**Gate:** on test data, shop totals match to the penny, channel splits add up to the total, and the Google Analytics comparison explains the gap. Every figure carries an evidence label.
**Found and fixed:** revenue reports took 1.7 seconds after a big import and now take a fraction of that; growth was shown against a half-empty earlier period; a prompt's quarterly value sat beside a monthly one.
**Cost against model:** nothing measured, because no paid calls were made.

## Phase 4: act

**Works**
- Site: weekly crawl, 28 checks on each page, a problem list with fixes, and "Check my fix", which reads the page again. Crawler access for every bot in `config/bots.json`. Crawler visits from nine log sources or a file, with impostors separated.
- Accuracy: a fact sheet, AI claims checked against it, a severity for each wrong claim, the page it most likely came from, a drafted fix, and automatic closing when AI stops saying it.
- "Did it work?": a change is compared with matched prompts nobody touched, with a range and a plain verdict.
- Jobs ranked by effect, certainty and work, each with its evidence. Tasks need proof to finish. Outreach list with drafted messages.
- Writing: briefs, articles, page rewrites, questions and answers, summaries and comparisons, in an editor that scores as you type. Sent as drafts after approval.
- Home now answers all four questions.

**Not proven yet**
- Publishing and Trello were tested against stand-ins. Drafting was tested with recorded replies, so read the first real drafts with care.
- Real log feeds have not been tried.

**Gate: passed.** A browser test finds a missing page summary, is refused when it is not fixed, fixes it, and sees it verified and the task closed.
**Found and fixed:** the crawler counted www and plain addresses as two pages; problem names read like passes; the same crawler block was listed as two jobs.


## Phase 5: report and personalise

**Works**
- Dashboards built from blocks, saved views, your own dates, and comparison with the period before or a year earlier.
- Read-only links with an end date, a password, and money hidden unless switched on.
- Branded PDF and email reports, weekly or monthly, with a copy kept of each. The Monday brief. Readers can stop either from the email.
- Five alerts by email, Slack or webhook, each sent once.
- CSV and JSON downloads, a full workspace export, a REST API with an OpenAPI file, an MCP server, and a Looker Studio connector.
- Agency overview, pitch projects, a home page that starts with what matters to each role, a set-up checklist, 23 help pages, a glossary and a public methodology page.

**Not proven yet**
- The Looker Studio connector ran in a stand-in, not inside Google.
- No assistant from another company has connected to the MCP server. The official client library has.

**Gate: passed.** Tests run the daily job, receive a branded email with its PDF once and only once, and check that API and MCP keys stop at the plan's limit and see one workspace only.
**Found and fixed:** the "crawler blocked" alert asked for a column that does not exist; mid-grey brand colours gave hard-to-read text.


## Phase 6: match the market

**Works**
- Products: which of a shop's products AI shows, the price it quotes, gaps in the product feed, wrong prices, a "Can an agent buy?" check that never buys, and a library of adverts seen beside answers.
- Research on any brand or topic, how often questions are asked, and prompts asked as a type of customer.
- Sources: the searches AI runs and whether a page covers each, forum and video pages that rank, new mentions each week, and places that sell advertising.
- Visibility beside Google searches, and an industry comparison for those who join.
- The assistant, with memory and skills. Workflows and routines, runs over a pasted list, approvals and an activity log.
- Cleaner copies of pages for AI crawlers through a Cloudflare Worker, blocked unless they match the page.
- A browser extension, and downloads for the plugin, theme snippet and Worker.

**Not proven yet**
- The Worker, extension and plugins have run in tests only, not in Cloudflare, the Chrome Web Store or a real shop.
- Industry comparisons stay empty until at least five workspaces in one industry join.
- Single sign-on has not been tried with a real identity provider.

**Gate:** nothing in `docs/PARITY.md` is left to do. Four items are blocked, each with its reason.
**Found and fixed:** the home page could stop refreshing just before first results and say "No answers yet"; products added after tracking began were never matched to earlier answers; a workflow step read a column that does not exist; customers had no way to download the plugin or snippets.
**Cost against model:** web mentions add about 2 cents a project a month. All plans stay under their caps.


## Phase 7: launch

**Works**
- Legal pages (drafts for a lawyer), security, status and changelog pages, and links to them everywhere.
- Monitoring: late jobs, failing engines and spending raise an alert. A check tells an uptime monitor when jobs stop.
- One command, and a button in Admin, that says which live settings are missing or wrong.
- Runbooks, a launch checklist and a security review.
- WordPress: product page, upgraded free checker, crawler page and a "Log in" link, in [pull request 1](https://github.com/grahampinkney433-dotcom/think-further/pull/1). Not merged.

**Results**
- Load: 500 Starter customers and 1.4 million stored answers. The day's work took 2.2 hours and pages took under half a second. See `LOAD_TEST.md`.
- Restore: a backup was copied back and all 87 tables and 158 access rules matched.
- Accessibility: about 50 screens pass an automated WCAG 2.2 AA check, in light and dark. A person using a screen reader has not tried it.
- All database tests also pass with the limited rights that Supabase gives.

**Not proven yet**
- Nothing has run on the live hosts, with real keys or real AI answers.
- The security review was my own. Have someone independent do one.

**Found and fixed:** daily jobs would have run out of time at a few hundred customers; totals were rebuilt far too often; error reports could have held an email address; several screens had unlabelled parts for screen readers.

## After launch build: email first, a clear trial and a backup provider

**Works**
- The free check asks for brand, website and email, shows the result, and emails it with a trial link that fills in the address.
- A trial keeps the email first, then asks for a password, a brand and a card. The date and amount of the first payment show before the card.
- A separate, empty consent box. Its wording and date are stored. Marketing cannot be sent to anyone who did not tick it.
- Admin has a Leads page with source, brand, consent and trial status, and a CSV file.
- One-click cancel and undo, a cancellation email and a failed-payment email.
- Bright Data as a backup for the four daily engines, switched off. Margins are in `PROVIDER_TERMS.md`.
- The four blocked features say "Coming soon" in the app, help pages and website.

**Not proven yet:** Bright Data against a real account, and everything listed under Phase 7.
