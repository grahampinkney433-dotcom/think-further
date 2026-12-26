# Parity

Generated from `docs/parity.json` by `npm run parity`. Edit the JSON, not this file.

**72 done, 4 blocked, 0 in progress, 0 to do.**

- **done**: works end to end on data that does not need an outside account, with a passing test.
- **blocked**: built and tested against responses written from the provider's documentation, but not yet proven with a real account, or not possible for the reason given.

P01 to P59 and D1 to D7 come from the spec. P60 onwards were added in Phase 0 after re-checking the market; sources are at the end.

| ID | Feature | Seen in | Status | Built in | Proved by | Note |
|---|---|---|---|---|---|---|
| P01 | Scheduled prompt tracking across engines, daily or weekly | All | done | `src/services/tracking.ts`<br>`src/jobs/index.ts` | `tests/db/tracking.test.ts` | Runs hourly and only creates what is missing. Tested on recorded-style answers |
| P02 | Engines from section 3, chosen per project | All | done | `src/lib/config.ts`<br>`config/engines.json`<br>`src/providers/answers/index.ts` | `tests/db/tracking.test.ts` | Engines without a compliant route are shown as unavailable |
| P03 | Country, region and language targeting; local (city-level) tracking | Peec, Profound, ZipTie | done | `src/services/prompts.ts` | `tests/db/services.test.ts` |  |
| P04 | Full stored answer with history, highlighted mentions and a diff between runs | ZipTie, Surfer | done | `src/services/answers.ts`<br>`src/components/answer-text.tsx` | `tests/db/services.test.ts`<br>`tests/e2e/tracking.spec.ts` |  |
| P05 | Downloadable answer snapshot image rendered from the stored answer, labelled as a render | ZipTie | done | `src/app/api/answers/[answerId]/image/route.tsx` | `tests/e2e/tracking.spec.ts` |  |
| P06 | Topics, tags, categories, branded/non-branded and intent classification, funnel stage | Peec, ZipTie | done | `src/lib/classify.ts`<br>`src/services/prompts.ts` | `tests/db/services.test.ts`<br>`tests/unit/extract.test.ts` |  |
| P07 | Bulk import (CSV, paste), bulk edit, pause, archive | Peec, Scrunch | done | `src/services/prompts.ts`<br>`src/lib/csv.ts` | `tests/db/services.test.ts` |  |
| P08 | Sub-brands, product lines and multiple owned domains | Peec, Semrush Enterprise AIO | done | `src/services/brands.ts`<br>`src/lib/extract.ts` | `tests/db/services.test.ts`<br>`tests/unit/extract.test.ts` |  |
| P09 | On-demand re-check | Market standard | done | `src/services/tracking.ts` | `tests/db/tracking.test.ts` | Uses action credits |
| P10 | Anonymous public snapshot check for lead generation | Searchable, Semrush | done | `src/services/snapshots.ts`<br>`src/app/api/v1/snapshots/route.ts` | `tests/db/services.test.ts`<br>`tests/e2e/tracking.spec.ts` |  |
| P11 | Visibility score, mention rate, share of voice, position, trends | All | done | `src/lib/metrics.ts`<br>`src/services/measure.ts` | `tests/unit/metrics.test.ts`<br>`tests/db/services.test.ts` |  |
| P12 | Sentiment with evidence | Peec, Otterly, Surfer, Semrush | done | `src/services/analysis.ts` | `tests/db/tracking.test.ts` | A judgement without an exact quote is thrown away |
| P13 | Unlimited competitors, auto-suggested, with benchmark and head-to-head views | Peec, Adobe, Semrush | done | `src/services/brands.ts`<br>`src/app/p/[projectId]/visibility/page.tsx` | `tests/db/services.test.ts` |  |
| P14 | Composite per-prompt priority score | ZipTie | done | `src/lib/metrics.ts`<br>`src/services/measure.ts` | `tests/unit/metrics.test.ts` |  |
| P15 | Brand perception: attributes AI associates with the brand, custom attributes | Peec, Semrush | done | `src/services/accuracy.ts`<br>`src/app/p/[projectId]/visibility/perception.tsx` | `tests/db/act.test.ts`<br>`tests/e2e/act.spec.ts` | Custom attributes group several wordings into one |
| P16 | Objections AI raises about the brand | Peec | done | `src/services/accuracy.ts`<br>`src/app/p/[projectId]/visibility/perception.tsx` | `tests/db/act.test.ts` |  |
| P17 | Fact-checking of AI claims against a brand fact sheet, with wrong-claim alerts | Peec, Scrunch | done | `src/services/accuracy.ts`<br>`src/services/alerts.ts` | `tests/db/act.test.ts`<br>`tests/db/report.test.ts` |  |
| P18 | Lift analysis: before/after a change, with a predictor | Peec, Semrush Enterprise AIO | done | `src/services/lift.ts`<br>`src/app/p/[projectId]/actions/page.tsx` | `tests/db/act.test.ts` | Compared with matched prompts nobody worked on |
| P19 | Industry benchmarks and category leaderboards from pooled, anonymised public answers | Semrush, Ahrefs | done | `src/services/benchmarks.ts`<br>`src/app/p/[projectId]/visibility/beside.tsx` | `tests/db/parity.test.ts`<br>`tests/e2e/parity.spec.ts` | Off until a workspace joins. Nothing shows below five workspaces. The board is empty until enough customers join |
| P20 | AI prompt and keyword demand estimates | Profound, Peec, Semrush, Ahrefs | done | `src/services/research.ts` | `tests/db/parity.test.ts` | Exact question first, then its main phrase. Always labelled Estimated |
| P21 | Research any brand or topic without setup, using a licensed mentions database | Ahrefs, Semrush | done | `src/services/research.ts`<br>`src/app/p/[projectId]/prompts/research/page.tsx` | `tests/db/parity.test.ts`<br>`tests/e2e/parity.spec.ts` | Runs on the supplier's mentions database. Results are kept for a week |
| P22 | Prompt suggestions from URL, keywords, Search Console and competitors | ZipTie, Adobe, Peec | done | `src/services/prompts.ts` | `tests/db/services.test.ts` | Search Console suggestions need a connected account |
| P23 | Personas applied to prompts | Peec, Scrunch, Bluefish | done | `src/services/segments.ts`<br>`src/app/p/[projectId]/prompts/personas/page.tsx` | `tests/db/parity.test.ts`<br>`tests/e2e/parity.spec.ts` |  |
| P24 | Query fan-out: the sub-queries engines run, with coverage per sub-query | Surfer, Peec, Semrush Enterprise AIO | done | `src/services/research.ts`<br>`src/app/p/[projectId]/sources/more.tsx` | `tests/db/parity.test.ts`<br>`tests/unit/parity.test.ts` |  |
| P25 | Domain-, subdomain- and URL-level citation analytics, citation share | All | done | `src/services/sources.ts` | `tests/db/services.test.ts` |  |
| P26 | Source classification: owned, competitor, editorial, review, forum, video, reference, marketplace | Peec | done | `src/lib/extract.ts`<br>`config/sources.json` | `tests/unit/extract.test.ts` |  |
| P27 | Mention gap and citation gap versus competitors | Surfer, Peec, Ahrefs | done | `src/services/sources.ts` | `tests/db/services.test.ts` |  |
| P28 | Outreach list from gap sources, with status tracking and draft pitches | Market extension | done | `src/services/outreach.ts`<br>`src/app/p/[projectId]/actions/page.tsx` | `tests/db/act.test.ts` | We never send a pitch |
| P29 | YouTube, Reddit and TikTok brand-mention monitoring | Ahrefs | done | `src/services/research.ts`<br>`src/app/p/[projectId]/sources/more.tsx` | `tests/db/parity.test.ts` | Weekly, for the brand and two competitors, through Google results |
| P30 | Search demand and web mentions alongside AI visibility | Ahrefs, Semrush | done | `src/services/research.ts`<br>`src/app/p/[projectId]/visibility/beside.tsx` | `tests/db/parity.test.ts` |  |
| P31 | Page-level audit: crawlability, extractability, structure, schema, freshness, authorship, evidence, rendering without JavaScript | Otterly, Searchable, Semrush | done | `src/lib/page-checks.ts`<br>`src/services/site.ts`<br>`src/app/p/[projectId]/site/[auditId]/page.tsx` | `tests/unit/site.test.ts`<br>`tests/db/act.test.ts` |  |
| P32 | Site-wide crawl, issue list, scheduled re-crawl, fix verification | Searchable, Semrush | done | `src/services/site.ts`<br>`src/app/p/[projectId]/site/page.tsx` | `tests/db/act.test.ts`<br>`tests/e2e/act.spec.ts` | Weekly, plus on demand. A fix is confirmed by reading the page again |
| P33 | AI crawler access check for 40+ bots: robots.txt, status codes, CDN/WAF blocks | Peec | done | `src/services/site.ts`<br>`src/lib/robots.ts`<br>`config/bots.json` | `tests/db/act.test.ts`<br>`tests/e2e/act.spec.ts` |  |
| P34 | Bot analytics from logs: Cloudflare, CloudFront, Fastly, Akamai, Google Cloud, Vercel, Netlify, WordPress, webhook, file upload. Verify bots by published IP ranges or reverse DNS, not user agent alone | Profound, Peec, Adobe, Otterly | done | `src/services/bots.ts`<br>`src/lib/bot-logs.ts`<br>`src/app/api/logs/route.ts` | `tests/unit/site.test.ts`<br>`tests/db/act.test.ts` | Formats follow each provider's docs. Try one real feed of each before advertising it |
| P35 | AI referral traffic from GA4 and logs | Searchable, Peec, Adobe | done | `src/services/bots.ts`<br>`src/services/revenue.ts`<br>`src/lib/site-script.ts` | `tests/db/act.test.ts`<br>`tests/db/revenue.test.ts` |  |
| P36 | Schema and `llms.txt` generators. State plainly that `llms.txt` has no proven effect on visibility | Market standard | done | `src/lib/generators.ts`<br>`src/app/p/[projectId]/site/page.tsx` | `tests/unit/site.test.ts` | The page says llms.txt has no proven effect |
| P37 | Edge optimisation: serve agent-friendly rendering of the same content via a Cloudflare Worker first, with preview, deploy, rollback and audit log | Adobe, Scrunch | done | `src/services/edge.ts`<br>`src/lib/edge.ts`<br>`src/app/api/edge/route.ts`<br>`integrations/cloudflare-worker/worker.js` | `tests/db/parity.test.ts`<br>`tests/unit/parity.test.ts`<br>`tests/e2e/parity.spec.ts` | The Worker has run in tests, not yet on a real Cloudflare site |
| P38 | Browser extension: is this page citable? | Adobe | done | `extension/src/citable.ts`<br>`extension/src/popup.ts`<br>`scripts/build-extension.ts` | `tests/unit/extension.test.ts`<br>`tests/e2e/extension.spec.ts` | Works when loaded by hand. The store listing needs the owner's account |
| P39 | Prioritised recommendations across site, owned content, earned media and wrong claims | Peec, Adobe, Otterly | done | `src/services/recommend.ts`<br>`src/app/p/[projectId]/actions/page.tsx` | `tests/db/act.test.ts`<br>`tests/e2e/act.spec.ts` |  |
| P40 | Content briefs per page and section | ZipTie, Peec | done | `src/services/content.ts`<br>`src/app/p/[projectId]/content/new/page.tsx` | `tests/db/act.test.ts` |  |
| P41 | Article drafting, optimisation of existing pages, FAQs, summaries, comparison tables | Searchable, Profound, Adobe | done | `src/services/content.ts`<br>`src/app/p/[projectId]/content/[contentId]/page.tsx` | `tests/db/act.test.ts`<br>`tests/e2e/act.spec.ts` |  |
| P42 | Content editor with live score, entity and question coverage | Surfer | done | `src/lib/content-score.ts`<br>`src/components/editor.tsx` | `tests/unit/site.test.ts`<br>`tests/e2e/act.spec.ts` |  |
| P43 | Publishing to WordPress, Shopify and Webflow as drafts, plus Google Docs export | Profound, Surfer | blocked | `src/providers/integrations/publish.ts`<br>`src/services/publish.ts` | `tests/db/act.test.ts` | Built and tested against stand-ins. Needs a real WordPress site, a Shopify app, a Webflow app and Google's approval of the Drive scope |
| P44 | AI agent chat over the workspace: company context, memory, reusable skills | Peec, Searchable, Profound | done | `src/services/assistant.ts`<br>`src/app/p/[projectId]/assistant/page.tsx` | `tests/db/parity.test.ts`<br>`tests/e2e/parity.spec.ts` |  |
| P45 | Workflow builder: trigger, steps, approval, output; plus bulk runs in a grid | Profound | done | `src/services/workflows.ts`<br>`src/components/workflow-editor.tsx` | `tests/db/parity.test.ts`<br>`tests/e2e/parity.spec.ts` |  |
| P46 | Task board with owner, due date and proof of completion; Trello export | Market standard | done | `src/services/tasks.ts`<br>`src/app/p/[projectId]/actions/page.tsx` | `tests/db/act.test.ts`<br>`tests/e2e/act.spec.ts` | Trello export uses the customer's own Trello key |
| P47 | Catalogue import: Shopify, WooCommerce, Merchant Center feed, CSV | Peec | done | `src/services/integrations.ts`<br>`src/lib/feed.ts` | `tests/db/parity.test.ts`<br>`tests/db/revenue.test.ts`<br>`tests/unit/parity.test.ts` |  |
| P48 | SKU-level visibility, price shown, merchant shown, position, shopping fan-outs | Profound, Peec, Searchable, Semrush Enterprise AIO | done | `src/services/products.ts`<br>`src/app/p/[projectId]/products/page.tsx` | `tests/db/parity.test.ts` |  |
| P49 | AI shopping agent readiness audit | Searchable | done | `src/services/products.ts` | `tests/db/parity.test.ts` | Reads pages as an agent would. Never adds to a basket or buys |
| P50 | Library of ads shown in AI answers for tracked prompts | Peec, Searchable | done | `src/services/products.ts` | `tests/db/parity.test.ts` |  |
| P51 | Custom dashboards, saved views, date comparison, annotations | Peec | done | `src/services/dashboards.ts`<br>`src/services/blocks.ts`<br>`src/components/dashboard-editor.tsx`<br>`src/components/views.tsx` | `tests/db/report.test.ts`<br>`tests/e2e/report.spec.ts` |  |
| P52 | Shareable read-only links with expiry and password | Peec | done | `src/services/shares.ts`<br>`src/app/s/[token]/page.tsx` | `tests/db/report.test.ts`<br>`tests/e2e/report.spec.ts` |  |
| P53 | Scheduled PDF and email reports, white label | Searchable | done | `src/services/reports.ts`<br>`src/providers/pdf/report.tsx`<br>`src/services/branding.ts` | `tests/db/report.test.ts`<br>`tests/unit/report.test.ts`<br>`tests/e2e/report.spec.ts` | A customer's own web address for links needs hosting keys. See NEEDS_GRAHAM.md |
| P54 | Alerts by email, Slack and webhook: visibility drop, competitor overtakes, new negative claim, lost citation, bot blocked | Market standard | done | `src/services/alerts.ts`<br>`src/services/webhooks.ts` | `tests/db/report.test.ts` |  |
| P55 | CSV and JSON export, REST API, MCP server, Looker Studio connector | Peec, Otterly, Searchable, Profound | done | `src/services/operations.ts`<br>`src/services/api.ts`<br>`src/services/mcp.ts`<br>`src/services/exports.ts`<br>`integrations/looker-studio/Code.gs` | `tests/db/report.test.ts`<br>`tests/unit/report.test.ts` | The Looker Studio connector is tested outside Google. Listing it in the gallery needs Graham |
| P56 | Projects/workspaces, unlimited seats, roles, client-only role, agency overview | Searchable, Peec | done | `src/services/organisations.ts`<br>`src/services/portfolio.ts` | `tests/db/services.test.ts`<br>`tests/db/isolation.test.ts`<br>`tests/db/report.test.ts` |  |
| P57 | GA4, Search Console and Adobe Analytics connections | Adobe, Semrush Enterprise AIO, Searchable | blocked | `src/providers/integrations/google.ts`<br>`src/providers/integrations/crm.ts`<br>`src/services/integrations.ts` | `tests/db/revenue.test.ts`<br>`tests/e2e/money.spec.ts` | Built and tested against a stand-in. Needs Google and Adobe app registrations |
| P58 | SSO/SAML, audit log, data retention controls | Profound, Peec, Searchable | blocked | `src/services/organisations.ts`<br>`src/services/context.ts`<br>`src/app/o/[orgId]/settings/page.tsx` | `tests/db/services.test.ts` | Audit log and retention work. Single sign-on rules are tested, but a real sign-in needs SAML switched on in Supabase and a company identity provider |
| P59 | Embedded help, glossary, onboarding checklist, demo workspace | Market standard | done | `docs/help/start.md`<br>`src/lib/help.ts`<br>`src/services/checklist.ts`<br>`scripts/seed-demo.ts` | `tests/unit/report.test.ts`<br>`tests/db/report.test.ts`<br>`tests/e2e/report.spec.ts` |  |
| P60 | Local business and map cards shown in answers | Peec | done | `src/services/analysis.ts`<br>`src/app/p/[projectId]/answers/[answerId]/page.tsx` | `tests/db/tracking.test.ts` |  |
| P61 | Answer feature flags (shopping, ads, maps, tables) with filters | Peec | done | `src/services/analysis.ts`<br>`src/services/answers.ts` | `tests/db/tracking.test.ts` |  |
| P62 | Disambiguation for brand names that are also ordinary words | Ahrefs | done | `src/lib/extract.ts` | `tests/unit/extract.test.ts` |  |
| P63 | Agent routines on a schedule that deliver a finished report | Peec | done | `src/services/workflows.ts` | `tests/db/parity.test.ts` |  |
| P64 | Human review step and team activity view | Profound | done | `src/services/workflows.ts`<br>`src/app/p/[projectId]/actions/reviews/page.tsx` | `tests/db/parity.test.ts`<br>`tests/e2e/parity.spec.ts` |  |
| P65 | Agency pitch workspace for a prospect | Searchable, AthenaHQ | done | `src/services/organisations.ts`<br>`src/services/dashboards.ts`<br>`src/services/branding.ts` | `tests/db/report.test.ts` |  |
| P66 | Telling AI agents from people by on-page behaviour | Profound | done | `src/services/collect.ts`<br>`src/lib/site-script.ts` | `tests/db/parity.test.ts`<br>`tests/unit/parity.test.ts` | Counts only, labelled Estimated |
| P67 | Buying ads or partner placements on the pages AI cites | Evertune | done | `src/services/products.ts`<br>`src/app/p/[projectId]/sources/placements/route.ts` | `tests/db/parity.test.ts` | Finds places that sell space and exports a list. Never buys or changes an advert |
| P68 | Brand visibility in Reddit threads that rank in Google | Ahrefs | done | `src/services/analysis.ts`<br>`src/services/research.ts` | `tests/db/parity.test.ts` |  |
| P69 | Severity score on wrong claims | Bluefish | done | `src/services/accuracy.ts` | `tests/db/act.test.ts` |  |
| D1 | AI Revenue and Lead Share | Alugence | done | `src/services/revenue.ts`<br>`src/lib/attribution.ts`<br>`src/services/collect.ts` | `tests/db/revenue.test.ts`<br>`tests/unit/attribution.test.ts`<br>`tests/e2e/money.spec.ts` | Works today with CSV files and the website script. One-click connections wait for app registrations |
| D2 | First-party personalisation | Alugence | done | `src/services/segments.ts` | `tests/db/revenue.test.ts` | Works today with CSV files. Smallest group is 20 people |
| D3 | Paid and AI together | Alugence | blocked | `src/services/paid.ts` | `tests/db/revenue.test.ts` | Built and tested against a stand-in. Needs Google Ads API access |
| D4 | Customer branding on reports, brand kit, role-based home | Alugence | done | `src/services/branding.ts`<br>`src/services/brandkit.ts` | `tests/db/report.test.ts`<br>`tests/unit/report.test.ts`<br>`tests/e2e/report.spec.ts` |  |
| D5 | Proof: change log to outcome, evidence trail, confidence labels | Alugence | done | `src/services/lift.ts`<br>`src/services/recommend.ts`<br>`src/services/news.ts` | `tests/db/act.test.ts` | Every job lists its evidence, and every result shows its range |
| D6 | Correction desk | Alugence | done | `src/services/accuracy.ts`<br>`src/app/p/[projectId]/actions/page.tsx` | `tests/db/act.test.ts` |  |
| D7 | The Monday brief | Alugence | done | `src/services/brief.ts`<br>`src/services/reports.ts` | `tests/db/report.test.ts` |  |

## Market check, 25 December 2026

The build environment's network blocks almost every vendor site, so these notes come from **search extracts, not from reading each page**. Re-check any row before using it in marketing.

| Product | What was found | Source | Effect on the list |
|---|---|---|---|
| Peec AI | Shopping analytics (17 June 2026); Peec Agent and expanded actions (October); chart, form and map rendering in stored chats, with filters (5 November); finished reports from scheduled routines (11 December); Meta AI added | [Changelog](https://peec.ai/changelog), [API changelog](https://docs.peec.ai/api/changelog) | P60, P61, P63 |
| Profound | Workflows renamed Agents (February); Agent API (April); marketplace (June); human review step and team view (31 July); shopping nodes (28 August); on-page agent detection | [Changelog](https://www.tryprofound.com/changelog) | P64, P66 |
| Ahrefs Brand Radar | Entity matching (August); sentiment report and separate track and explore views (October); Reddit-in-search index (3 December); YouTube video visibility | [Changelog](https://ahrefs.com/blog/new-features) | P62, P68 |
| Adobe Brand Visibility | Renamed from LLM Optimizer (August); brand claims (October); opportunities (November); MCP server and assistant | [Release notes](https://experienceleague.adobe.com/en/docs/brand-visibility/using/essentials/release-notes) | Covered by P17, P39, P44, P55 |
| Semrush | AI Visibility Toolkit and Enterprise AIO: share of voice, sentiment, prompt research, GA4 link, forecasting | [Help page](https://www.semrush.com/kb/1626-ai-visibility-features) | Covered |
| Searchable | Ads in answers, agentic commerce audit, pitch workspaces, white-label reports. From $125 a month | [Features](https://www.searchable.com/features) | P65 |
| Otterly AI | Grok, DeepSeek, Meta AI and Naver added (2 December); Bing AI Mode replaced Copilot (1 December); agent analytics (August); MCP server (June); ChatGPT ad reporting paused. From $29 a month | [Changelog](https://help.otterly.ai/changelog) | Covered. Note the ads risk on P50 |
| Surfer | Gemini tracking, mention gap, sentiment, workspaces, MCP | [Updates](https://surferseo.com/updates) | Covered |
| ZipTie | Composite score, page and section advice, query generator | [Site](https://ziptie.dev/) | Covered |
| Scrunch | Separate page version for agents, influencer signals | [Comparison](https://scrunch.com/blog/best-answer-engine-optimization-aeo-generative-engine-optimization-geo-tools-2026) | Covered by P37 |
| AthenaHQ | Pitch workspaces, HubSpot and Shopify links | [Comparison](https://athenahq.ai/articles/scrunchai-vs-athenahq-comparison/) | P65 |
| Evertune | 25 million person panel; ads on cited pages and partner placements | [Comparison](https://www.evertune.ai/resources/insights-on-ai/top-15-generative-engine-optimization-geo-platforms-for-2026) | P67 |
| Bluefish | Claim checking with severity (May) | [Blog](https://www.bluefishai.com/blog/the-10-best-geo-platforms) | P69 |
| HubSpot AEO | $50 a month alone; CRM-informed prompts in Marketing Hub | [Product page](https://www.hubspot.com/products/aeo) | Covered by D2 |
| Goodie, Promptwatch, AirOps, Similarweb, SE Ranking | Revenue attribution, crawler logs, page-level joins with Search Console and GA4 | [Goodie](https://higoodie.com/blog/best-aeo-software-tools/), [Promptwatch](https://promptwatch.com/best-geo-and-ai-visibility-platforms-compared-2026), [AirOps](https://www.airops.com/blog/ai-search-visibility-tools) | Covered |

### Prices and facts checked against the spec

| Item | Spec | Found | Source |
|---|---|---|---|
| DataForSEO LLM Scraper | $0.0012 standard, $0.004 live | Same. Standard can take up to 45 minutes | [Pricing](https://dataforseo.com/pricing/ai-optimization/llm-scraper) (search extract) |
| Google AI Mode | $0.0012 standard | Same | [API docs example](https://docs.dataforseo.com/v3/serp/google/ai_mode/task_post/) |
| AI Overviews | $0.0012 | $0.0006 plus $0.0006 for loading the overview, refunded when there is none | [API docs](https://docs.dataforseo.com/v3/serp/google/organic/task_post/) |
| Perplexity search | About $0.006 per answer | Search fell to $2.50 per 1,000 calls. Tokens are extra | [Official pricing](https://docs.perplexity.ai/docs/getting-started/pricing) (read directly) |
| Claude search | $5 to $10 per 1,000 | $10 per 1,000 plus tokens | [Official pricing](https://platform.claude.com/docs/en/about-claude/pricing) (read directly) |
| Grok search | $5 to $10 per 1,000 | $5 per 1,000 plus tokens | [Pricing](https://docs.x.ai/developers/pricing) (search extract) |
| GA4 AI Assistant channel | May 2026 | Confirmed, and AI Overviews and AI Mode are in Organic Search | [Google help](https://support.google.com/analytics/answer/9756891) (read directly) |
| Mentions database | About $0.10 per request | Documented example charges $0.103 for 3 rows | [API docs](https://docs.dataforseo.com/v3/ai_optimization/llm_mentions/search/live/) |
