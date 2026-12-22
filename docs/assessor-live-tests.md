# URL Assessor: live test runs

Run on 22 December 2026 from the development environment, with the theme's own check library (the same code the REST endpoint uses). One page of each kind. Results change as those sites change.

| Page | Type (suggested automatically) | Score | Pass | Warn | Fail | Manual | Info |
|---|---|---|---|---|---|---|---|
| https://www.allbirds.co.uk/products/mens-wool-runners | ecommerce / product | 89 | 20 | 5 | 1 | 12 | 2 |
| https://www.atlassian.com/software/jira/pricing | saas / pricing | 90 | 14 | 3 | 1 | 6 | 2 |
| https://developers.google.com/search/blog/2026/12/the-ai-search-conversation | publisher / article | 83 | 14 | 2 | 3 | 5 | 4 |

## https://www.allbirds.co.uk/products/mens-wool-runners

```
200 https://www.allbirds.co.uk/products/mens-wool-runners 764509 bytes, 506 ms, robots 200, llms 200
sitemap: {"checked":["https:\/\/www.allbirds.co.uk\/sitemap.xml","https:\/\/www.allbirds.co.uk\/sitemap_products_1.xml?from=2205762912374&to=15072226705784"],"found":true,"news":false,"error":""}
detect: {"sector":"ecommerce","page_type":"product","signals":["Product structured data","Types found: ProductGroup, Brand, Offer, Product, AggregateRating"]}
score 89 {"pass":20,"warn":5,"fail":1,"manual":12,"info":2,"error":0}
pass  #1 A static, descriptive URL | /products/mens-wool-runners
pass  #2 An indexable page with content and links in the raw HTML | HTTP 200 · crawlable in robots.txt · no noindex · 15,149 words in the raw HTML
pass  #3 A descriptive title and meta description | Title (47 chars): "Men's Wool Runners | Natural Grey | Allbirds UK" · Description (148 chars): "The originals that started an international trend! Allbirds Men's Woo…"
warn  #4 One H1 and descriptive H2s | 8 H1s, first "Men's Wool Runner" · 71 H2s · 1 skipped level || Headings jump levels (for example H2 to H4). Keep the outline in order.
warn  #5 Breadcrumbs with crawlable links | Visible breadcrumbs with 3 links · no BreadcrumbList markup || Add BreadcrumbList markup that matches the visible breadcrumbs.
pass  #6 A comprehensive image gallery | 52 images · alt on 94% · width and height on 100% · lazy-loaded 39 of 49 below the first three · WebP/AVIF 0 of 52 || Give every image an alt attribute (alt="" for decorative ones); consider WebP or AVIF.
warn  #7 A product video with chapters and a transcript | 3 videos · no VideoObject markup · no transcript found || Add VideoObject markup (name, thumbnailUrl, uploadDate). Add a text transcript so search engines and AI tools can read the content.
pass  #8 Price, variants and stock shown as text | Price text: £45.00, $5.00, £110, £4.95 · stock: "Add to Cart - £110 Out of stock Notify…"
pass  #9 Delivery and returns shown before the cart | Delivery: "Free shipping on orders over £45.00 Skip to Conte…" · Returns: "help@allbirds.co.uk Returns/Exchanges FAQ/Contact…" || We found the words; check the costs, times and conditions are spelt out.
pass  #13 A complete specifications table | 1 table, 1 with header cells (largest 21 rows)
warn  #18 A rating summary with distribution and attributes | No visible rating · AggregateRating 4.6 from 801 || Show the rating and number of reviews on the page, matching the markup.
warn  #23 Controls that people, assistive technology and AI agents can use | 2 of 4 fields labelled · 106 of 116 buttons named || Give every field a <label> and every button a text name, so people using assistive technology and AI agents can use them.
pass  #24 The same data in the page, structured data and feeds | Markup price 110 GBP · also in the page text || Also keep your Merchant Center feed in step (we can't check feeds).
info  #25 A fast, stable page | Response 506 ms · HTML 747 KB · 0 render-blocking scripts · 3 stylesheets || Core Web Vitals (LCP, INP, CLS) need real-user data: check PageSpeed Insights or the Core Web Vitals report in Search Console. These figures are only hints.
pass  #26 Clear seller details and policies | Links found: contact, privacy, returns, about, terms || Check the company name and address are shown too.
fail  #27 In-page navigation | 0 jump links || Add a table of contents with links to the section headings (each heading needs an id).
pass  #29 Localized versions linked with hreflang | 86 alternates: en-US, x-default, en-NZ, en-AU, en-GB, ja, ko-KR, en-kw, en-AE, en-SA, en-PH, e… || We can't check the return links on the other versions from here.
pass  tech HTTPS, status and redirects | 200 over HTTPS · 0 redirects · 506 ms
pass  tech Robots meta and X-Robots-Tag | No robots directives (indexable by default)
pass  tech Canonical URL | Canonical: https://www.allbirds.co.uk/products/mens-wool-runners (self-referencing)
pass  tech Language attribute | lang="en-GB"
pass  tech Open Graph and Twitter cards | 6 of 6 tags
pass  tech Valid JSON-LD | 2 JSON-LD blocks: ProductGroup, Brand, Offer, Product, AggregateRating
pass  tech Internal links | 73 unique internal links · 13 links with no real href
pass  tech Content in the raw HTML | 15,149 words, 180 internal links in the raw HTML · text is 12% of the HTML
pass  tech Search and AI crawler access | Googlebot allowed · Bingbot allowed · OAI-SearchBot allowed · Claude-SearchBot allowed · PerplexityBot allowed · Applebot allowed · GPTBot allowed · ClaudeBot allowed · Google-Extended allowed · Applebot-Extended allowed · ChatGPT-User allowed · Claude-User allowed · Perplexity-User allowed
pass  tech Listed in the XML sitemap | 2 sitemaps checked · URL listed
info  tech llms.txt | /llms.txt found (5,813 bytes, Markdown heading, 8 links) || Present. Evidence that AI engines use llms.txt is mixed, so this isn't scored.
```

## https://www.atlassian.com/software/jira/pricing

```
200 https://www.atlassian.com/software/jira/pricing 1944725 bytes, 527 ms, robots 200, llms 200
sitemap: {"checked":["https:\/\/www.atlassian.com\/sitemap.xml","https:\/\/www.atlassian.com\/blog\/post-sitemap.xml","https:\/\/www.atlassian.com\/sitemaps\/products.xml"],"found":true,"news":false,"error":""}
detect: {"sector":"saas","page_type":"pricing","signals":["Pricing URL (\/software\/jira\/pricing)","Types found: Organization, WebSite, WebPage, ReadAction, Product, Offer, UnitPriceSpecificat\u2026"]}
score 90 {"pass":14,"warn":3,"fail":1,"manual":6,"info":2,"error":0}
pass  #1 A public, crawlable pricing page | HTTP 200 · crawlable in robots.txt · no noindex · 1,094 words in the raw HTML
pass  #2 The starting price as text near the top | 3 distinct prices: $0, $8.48, $15.56 · first price 8% down the text
warn  #4 Currency, tax and billing terms | Currency: $0 · no tax wording · billing: "size: users Bill me: Monthly Annually S…" || State the currency, whether prices include tax, and the billing period next to the prices.
pass  #5 A full feature comparison table | 1 table, 1 with header cells (largest 82 rows)
fail  #11 A date and pricing changelog | No visible "updated" date · dateModified missing || Show when the page was last updated, so people and AI tools can judge if it is current.
pass  #12 Structured data that matches the visible prices | Product · Markup price 0 USD · also in the page text
pass  tech HTTPS, status and redirects | 200 over HTTPS · 0 redirects · 527 ms
pass  tech Robots meta and X-Robots-Tag | No robots directives (indexable by default)
pass  tech Canonical URL | Canonical: https://www.atlassian.com/software/jira/pricing (self-referencing)
pass  tech Language attribute | lang="en"
pass  tech hreflang | 12 alternates: x-default, ja, fr, de, es, pt-BR, zh-Hans, ko, ru, pl, it, nl || We can't check the return links on the other versions from here.
pass  tech Open Graph and Twitter cards | 6 of 6 tags
pass  tech Valid JSON-LD | 1 JSON-LD block: Organization, WebSite, WebPage, ReadAction, Product, Offer, UnitPriceSpecification, QuantitativeValue, ViewAc…
warn  tech Images | 1 image · alt on 100% · width and height on 0% · WebP/AVIF 0 of 1 || Set width and height to avoid layout shift; consider WebP or AVIF.
pass  tech Internal links | 64 unique internal links · 2 links with no real href
warn  tech Content in the raw HTML | 1,094 words, 93 internal links in the raw HTML · text is 0% of the HTML || The text is a small share of the HTML; heavy inline scripts can hide content behind JavaScript.
pass  tech Search and AI crawler access | Googlebot allowed · Bingbot allowed · OAI-SearchBot allowed · Claude-SearchBot allowed · PerplexityBot allowed · Applebot allowed · GPTBot allowed · ClaudeBot allowed · Google-Extended allowed · Applebot-Extended allowed · ChatGPT-User allowed · Claude-User allowed · Perplexity-User allowed
pass  tech Listed in the XML sitemap | 3 sitemaps checked · URL listed
info  tech llms.txt | /llms.txt found (26,607 bytes, Markdown heading, 71 links) || Present. Evidence that AI engines use llms.txt is mixed, so this isn't scored.
info  tech Speed signals | Response 527 ms · HTML 1,899 KB · 0 render-blocking scripts · 4 stylesheets || Core Web Vitals (LCP, INP, CLS) need real-user data: check PageSpeed Insights or the Core Web Vitals report in Search Console. These figures are only hints.
```

## https://developers.google.com/search/blog/2026/12/the-ai-search-conversation

```
200 https://developers.google.com/search/blog/2026/12/the-ai-search-conversation 636364 bytes, 365 ms, robots 200, llms 404
sitemap: {"checked":["https:\/\/developers.google.com\/sitemap.xml"],"found":null,"news":false,"error":""}
detect: {"sector":"publisher","page_type":"article","signals":["Article URL (\/search\/blog\/2026\/12\/the-ai-search-conversation)","Types found: BreadcrumbList, ListItem"]}
score 83 {"pass":14,"warn":2,"fail":3,"manual":5,"info":4,"error":0}
pass  #1 A static, descriptive URL | /search/blog/2026/12/the-ai-search-conversation
pass  #2 Indexable, fast article HTML | HTTP 200 · crawlable in robots.txt · no noindex · 14,111 words in the raw HTML
pass  #3 Breadcrumbs to the topic hub | Visible breadcrumbs with 1 link · BreadcrumbList with 3 items
pass  #4 A specific headline that matches the content | H1 "How to be heard within the AI search conversation" · title shares 100% of its words
pass  #5 A byline linked to an author page, with expertise | Byline: "Posted by Danny Sullivan, Search Ecosystem" · links to an author page · no author in markup || Add the author to the Article markup too.
fail  #6 Published and updated dates | No visible date · datePublished missing · dateModified missing || Show when it was published and updated, and add datePublished and dateModified to the markup.
info  #7 A clear affiliate and funding disclosure | No disclosure wording · 0 affiliate-style links (0 marked rel="sponsored") of 41 outbound links || No affiliate links detected. If you earn from links on this page, disclose it near them and use rel="sponsored".
fail  #9 A table of contents with jump links | 0 jump links || Add a table of contents with links to the section headings (each heading needs an id).
warn  #11 Original photos and data | 8 images · alt on 100% · width and height on 0% · lazy-loaded 5 of 5 below the first three · WebP/AVIF 0 of 8 || Set width and height to avoid layout shift; consider WebP or AVIF.
fail  #15 Article structured data with author | Article: not found || Add Article markup in JSON-LD.
pass  tech HTTPS, status and redirects | 200 over HTTPS · 0 redirects · 365 ms
pass  tech Robots meta and X-Robots-Tag | No robots directives (indexable by default)
pass  tech Canonical URL | Canonical: https://developers.google.com/search/blog/2026/12/the-ai-search-conversation (self-referencing)
pass  tech Language attribute | lang="en"
pass  tech hreflang | 20 alternates: en, x-default, ar, zh-Hans, zh-Hant, fr, de, hi, id, it, ja, ko, pl, pt-BR, ru,… || We can't check the return links on the other versions from here.
warn  tech Open Graph and Twitter cards | 5 of 6 tags · missing og:description || Add the missing tags.
pass  tech Valid JSON-LD | 1 JSON-LD block: BreadcrumbList, ListItem
pass  tech Internal links | 1,793 unique internal links · 316 links with no real href
pass  tech Content in the raw HTML | 14,111 words, 1,851 internal links in the raw HTML · text is 14% of the HTML
pass  tech Search and AI crawler access | Googlebot allowed · Bingbot allowed · OAI-SearchBot allowed · Claude-SearchBot allowed · PerplexityBot allowed · Applebot allowed · GPTBot allowed · ClaudeBot allowed · Google-Extended allowed · Applebot-Extended allowed · ChatGPT-User allowed · Claude-User allowed · Perplexity-User allowed
info  tech Listed in the XML sitemap | 1 sitemap checked · couldn't check every child sitemap || Large sitemap index: we only read the first few sitemaps.
info  tech llms.txt | /llms.txt: HTTP 404 || No llms.txt. It is an informal proposal: no major search or AI engine has said it uses one.
info  tech Speed signals | Response 365 ms · HTML 621 KB · 0 render-blocking scripts · 3 stylesheets || Core Web Vitals (LCP, INP, CLS) need real-user data: check PageSpeed Insights or the Core Web Vitals report in Search Console. These figures are only hints.
```

Manual checks are not listed above; the results page shows each one with its steps. The publisher test uses a Google Search Central blog post because the news sites we tried (BBC, The Guardian) can't be reached from this environment.
