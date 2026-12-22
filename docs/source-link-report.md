# Source link report

Checked 2026-12-22 against the original's last check date (13 December 2026). 135 unique links in `data/examples` (sources, evidence and checklist links).

| Result | Links |
|---|---|
| OK | 128 |
| Redirected to a different URL | 5 |
| Broken (4xx/5xx or no response) | 2 |
| Not reachable from the checking environment | 0 |

## Broken

These need a replacement source. Some sites refuse automated requests (403) even though the page works in a browser: check those by hand.

| Link | Status | Ends at | Used on |
|---|---|---|---|
| https://www.aleydasolis.com/en/ai-search/key-ai-search-insights-google-search-central-zurich-2026/ | 403 |  | ecommerce/brand-page.json (label 9); ecommerce/buying-guide.json (label 10); ecommerce/buying-guide.json (label 11); ecommerce/category-page.json (label 14); ecommerce/category-page.json (label 4); ecommerce/facet-page.json (label 11); ecommerce/facet-page.json (label 2); ecommerce/home-page.json (l |
| https://www.searchengineworld.com/do-ai-assistants-actually-render-your-javascript-when-grounding-we-put-it-to-the-test | 500 |  | ecommerce/brand-page.json (label 6); ecommerce/category-page.json (label 2); ecommerce/home-page.json (label 7); ecommerce/product-page.json (label 2); hub.json (page); publisher/article-page.json (label 2); publisher/home-page.json (label 8); saas/feature-page.json (label 2); saas/help-article.json |

## Redirected

The link still works but now lands on a different URL. Consider updating to the final URL.

| Link | Status | Ends at | Used on |
|---|---|---|---|
| https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview | 200 | https://blogs.bing.com/webmaster/2026/2/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview/ | hub.json (page) |
| https://developers.google.com/search/docs/crawling-indexing/google-common-crawlers | 200 | https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers | ecommerce/checkout-page.json (label 1); ecommerce/home-page.json (label 14); saas/home-page.json (label 13) |
| https://developers.openai.com/commerce/guides/key-concepts | 200 | https://developers.openai.com/commerce/guides/accept-payments | ecommerce/checkout-page.json (label 1); ecommerce/checkout-page.json (label 10); ecommerce/checkout-page.json (label 5); ecommerce/checkout-page.json (label 9); ecommerce/product-page.json (label 23) |
| https://docs.perplexity.ai/guides/bots | 200 | https://docs.perplexity.ai/docs/resources/perplexity-crawlers | ecommerce/home-page.json (label 14); hub.json (page); saas/home-page.json (label 13) |
| https://www.ftc.gov/legal-library/browse/policy-statements/statement-policy-regarding-comparative-advertising | 200 | https://www.ftc.gov/legal-library/browse/statement-policy-regarding-comparative-advertising | saas/comparison-page.json (label 12); saas/comparison-page.json (label 7) |

## Not checked

None.

## Notes

- **aleydasolis.com (403):** refused both a plain request and a headless browser from the checking environment. That looks like bot protection rather than a removed page, so check it in a normal browser before replacing it.
- **searchengineworld.com (500):** the site answered with a WordPress error page on every try (22 December 2026). It may be temporary. If it persists, replace it in the source data or drop it from the labels that cite it.
- **Redirects:** all five still resolve to the same document under a new URL. They are left as the original cites them; update them on the next re-import if you prefer the final URLs.
- The UK law links added in this adaptation (legislation.gov.uk, GOV.UK) were checked separately when they were added, and all return 200.
- Re-run with `SSL_CERT_FILE=… python3 -I scripts/check-source-links.py data/examples docs/source-link-report.md`.
