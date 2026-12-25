# Provider terms

Checked 25 December 2026. **This is a reading list for a lawyer, not legal advice.** The build environment could not open most vendors' legal pages, so "Source" says how each point was found. Items marked "open" have not been read.

## DataForSEO (ChatGPT, Gemini, AI Mode, AI Overviews, mentions database, AI keyword data)

| Topic | What we found | Source |
|---|---|---|
| Showing data in our product | The FAQ says the terms do not restrict turning API output into reports, dashboards or scores inside our own product, or showing those to our paying users, with no cap on end users | Search extract of the [legal FAQ](https://dataforseo.com/help-center/quick-answers-to-frequently-asked-legal-questions) |
| Resale and redistribution | No right to resell, sublicense or redistribute. Untransformed feeds, white-label API access, MCP endpoints and open datasets need a **separate written agreement** | Same |
| Storage | No limit on how long a client keeps its own copies | Same |
| Attribution | None required | Same |
| Section 7.1 | We carry the risk if use of search data breaches a search engine's terms, and must indemnify DataForSEO | Same |

**What we did:** the dashboard shows answers. The REST API, MCP server, Looker Studio connector and bulk exports return our own metrics and citation totals, not answer text, until a written agreement exists.

**For the lawyer:** section 7.1 and the indemnity; whether citation URLs count as "transformed"; whether white-label reports and share links count as display or redistribution; whether pooled industry benchmarks are allowed.

## Perplexity Agent API

Prices and API shape read from the official docs. **API terms: open.** Ask about storing answers for up to 36 months, showing them to customers and naming the product.

## Claude API and xAI API

Claude pricing read from the official docs. **Commercial terms: open.** Ask about displaying web-search results and citations, and about using outputs to compare competing products.

## Google (Analytics, Search Console, Ads, Merchant Center)

Limited Use rules apply to data from Google APIs: use it only for features the user can see, do not sell it, do not let people read it without consent, and do not use it to train general models. The app only reads, and never sends rows to an LLM. The Ads API has its own terms and requires a developer token.

## HubSpot, Shopify, WooCommerce, Salesforce, Klaviyo, Adobe Analytics

Each marketplace app needs review and a published privacy policy. Shopify also needs its three privacy webhooks, which are built at `/api/webhooks/shopify`.

## YouTube, Reddit, TikTok

We only read public search results through DataForSEO. We do not log in, scrape or bypass protection. **TikTok coverage is limited to pages that Google has indexed.** Reddit's own data terms would apply if we moved to its API.
