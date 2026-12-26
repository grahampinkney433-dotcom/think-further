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

## Bright Data (backup, switched off)

Checked 26 December 2026. **Its website is blocked from the build environment.** These points come from search extracts of its own pages, not a full reading. No real answer has been collected with it.

| Topic | What we found | Source |
|---|---|---|
| Engines | ChatGPT, Gemini and Google AI Mode through its scraper library. Google AI Overviews through its search API. So it covers all four daily engines | [Gemini](https://brightdata.com/products/web-scraper/gemini), [ChatGPT](https://brightdata.com/products/web-scraper/chatgpt), [Google AI](https://brightdata.com/products/web-scraper/google-ai), [AI Overviews](https://docs.brightdata.com/api-reference/serp/google-search/ai-overview) |
| Not covered as we need it | One-city answers, the mentions database, question demand and web-mention search. These stay with DataForSEO | Our reading of the same pages |
| Price | $1.50 per 1,000 answers, pay as you go. A $499 monthly plan includes 384,000, then $1.30 per 1,000. DataForSEO's standard queue is $1.20 | [Scraper FAQ](https://docs.brightdata.com/products/scrapers/scrapers-library/faqs) |
| Billing risk | Requests that fail because of wrong input are still charged | Same |
| Licence | For the client's "internal business operations", with no right to sublicense. No reselling without written permission. Not to be used "to offer a similar or competitive product" | [Licence](https://brightdata.com/license), [docs copy](https://docs.brightdata.com/general/policy/license) |

**What this means:** it is not a way round DataForSEO's permission. **Get Bright Data's written permission before you switch it on**, because our customers are not our "internal operations". How to switch is in `RUNBOOKS.md`.

| Plan | Margin now | Bright Data, pay as you go | Bright Data, $1.30 rate |
|---|---|---|---|
| Starter, $10 | 44.7% | 37.5% | 42.3% |
| Growth, $39 | 49.2% | 42.3% | 46.9% |
| Agency, $99 | 46.8% | 39.5% | 44.4% |

Worked out by `npm run simulate-costs`, with every plan fully used. The $1.30 column leaves out the $499 commitment, which only pays for itself above about 330,000 answers a month, or roughly 140 full Starter customers.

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
