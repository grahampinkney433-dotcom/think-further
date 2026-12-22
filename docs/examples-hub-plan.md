# Optimised Page Examples + URL Assessor — build plan

Status: **Built.** Phases 0–5 complete; see README for how it works. This plan is kept for reference.

Source: SEOFOMO Optimized Pages Examples (https://examples.seofomo.co/) by Aleyda Solis, CC BY 4.0.

---

## 1. Current theme summary (what we build on)

| Area | What exists | How the new section uses it |
|---|---|---|
| Bootstrap | `functions.php` requires `inc/*.php`; assets versioned from `style.css` (`TF_THEME_VERSION`); per-template conditional enqueues | Add `require inc/examples/bootstrap.php`; enqueue `examples.css/js` and `assessor.js` only on the new routes |
| Design tokens | `assets/css/main.css` `:root` — ink/paper neutrals, Signal Indigo `--accent #2b34e0`, Volt `--signal #cdf94e`, Beam `--beam #29d3c2`; Space Grotesk / IBM Plex Sans / IBM Plex Mono; `.theme-dark` scope; `--radius`, `--shadow`, `--ease-out` | All new styles use these tokens only. No SEOFOMO blue, pink labels, Montserrat or DM Sans |
| Header/footer | `header.php` / `footer.php`, `template-parts/cta.php` (dark CTA band), `template-parts/breadcrumbs.php` driven by `tf_breadcrumb_trail()` | Reuse header/footer and CTA band unchanged; extend `tf_breadcrumb_trail()` via a guard for the examples routes |
| SEO engine | `inc/seo.php`: title filter, meta description, OG/Twitter (`tf_og_tags`), JSON-LD (`tf_structured_data`, `tf_jsonld`), robots.txt, `/llms.txt` rewrite pattern (`add_rewrite_rule` + query var + `template_redirect` + flush on `after_switch_theme`). Auto-disables when Yoast/Rank Math active | Hook the same functions with an `tf_examples_is_route()` branch; follow the `/llms.txt` rewrite pattern exactly |
| Sitemap | Core WP sitemaps (`/wp-sitemap.xml`, referenced in robots.txt) | Register a custom `WP_Sitemaps_Provider` (`examples`) listing all 28 URLs |
| Existing free tool | `inc/ai-visibility-checker.php` + `page-templates/ai-visibility-checker.php` + `assets/js/ai-visibility-checker.js`: REST namespace `alugence/v1`, `wp_rest` nonce via `wp_localize_script`, IP rate limit via transients, honeypot, log table | Assessor copies these conventions (namespace, nonce, IP helper, rate limit, honeypot, `submitLead`-style CRM hook) |
| Admin | `inc/admin-setup.php` (Theme Setup page, flushes rewrites) | Add an "Examples Assessor" settings sub-page (PageSpeed key) and add the new routes to Theme Setup's flush |
| Tests/tooling | None (no `tests/`, `docs/`, `scripts/`, `data/`). PHP 8.3 CLI available here; no Composer/PHPUnit | Plain-PHP test runner (no new dependency) — see §7 |

Templates are untouched except `inc/seo.php` (one guarded branch in three functions) and `functions.php` (one `require`, one enqueue block).

---

## 2. Blocker found in Phase 0

`examples.seofomo.co` is **not reachable from this session** — the cloud environment's network allowlist refuses it (both curl and WebFetch). Phase 1 cannot start until the host is allowed. I have not fetched or invented any source content. I will request the allowlist change separately; once allowed I will verify the hub structure and the 24 / 281 counts before building.

Page slugs below are therefore **provisional** and will be aligned to the source URLs after extraction.

---

## 3. Fictional brand renames (pick one per sector)

The SEOFOMO logo, "Ranky" mascot and SEOFOMO newsletter/hub branding are not reused anywhere.

| Sector | Original | Option A (recommended) | Option B | Option C |
|---|---|---|---|---|
| Ecommerce (hoodie store) | SEOFOMO Store | **Northloop Supply Co.** | Fernweave Apparel | Kestrel & Thread |
| SaaS (AI visibility tool) | RankyRadar | **CiteScope** | Answerwell | Lumenly |
| Publisher | The Ranky Review | **The Field Ledger** | The Index Quarterly | Margin & Signal |

Before locking the names I'll run a quick check that none is an obvious live trademark in the same field. All mock copy (product names, prices, authors, URLs such as `northloop.example`) is rewritten to match; mock domains use the reserved `.example` TLD so nothing points at a real site.

---

## 4. Routes

Custom rewrite rules (no plugin), registered on `init`, flushed on `after_switch_theme` and by Theme Setup.

| URL | Query vars | Template |
|---|---|---|
| `/examples/` | `tf_ex=hub` | `templates/examples/hub.php` |
| `/examples/assess/` | `tf_ex=assess` | `templates/examples/assess.php` |
| `/examples/{sector}/` | `tf_ex=sector&tf_ex_sector=` | `templates/examples/sector.php` |
| `/examples/{sector}/{page}/` | `tf_ex=page&tf_ex_sector=&tf_ex_page=` | `templates/examples/page.php` |

`assess` is matched before `{sector}`. Unknown sector/page → proper 404 (`$wp_query->set_404()`). Trailing-slash canonical redirects follow WP defaults.

Sector slugs: `ecommerce`, `saas`, `publisher`.

Provisional page slugs (order = Previous/Next order across all 24):

- ecommerce: `home`, `category`, `facet`, `brand`, `product`, `buying-guide`, `delivery-returns`, `checkout`
- saas: `home`, `feature`, `solution`, `audience`, `integration`, `pricing`, `comparison`, `case-study`, `help-article`
- publisher: `home`, `topic-hub`, `article`, `news-article`, `how-to-guide`, `review-roundup`, `author`

---

## 5. File plan

```
data/examples/
  hub.json
  ecommerce/{slug}.json   (8)
  saas/{slug}.json        (9)
  publisher/{slug}.json   (7)
inc/examples/
  bootstrap.php           require list, constants
  data.php                JSON loader (static cache + transient), ordering, prev/next, stats
  routes.php              rewrite rules, query vars, template_include, 404s, flush
  seo.php                 title/meta/canonical/OG/JSON-LD/breadcrumb trail for the routes
  sitemap.php             WP_Sitemaps_Provider 'examples'
  render.php              template helpers: markers, label panels, badges, mock blocks
  mock-blocks/*.php       one partial per mock block type (header, hero, product-gallery,
                          price-box, pricing-table, article-body, byline, faq, footer, …)
inc/assessor/
  rest.php                POST /wp-json/alugence/v1/assess
  fetcher.php             safe fetch: scheme check, DNS→IP check, size cap, redirects
  context.php             parsed doc + headers + robots/llms/sitemap + timings
  runner.php              loads checks, maps labels → results, scoring
  scoring.php
  settings.php            Settings → Examples Assessor (PageSpeed key, rate limit)
  checks/
    interface-check.php   abstract Tf_Assess_Check { id, applies_to, run() }
    class-*.php           one class per check (list in §8)
templates/examples/
  hub.php  sector.php  page.php  assess.php
assets/css/examples.css   (inspector layout, markers, badges, bottom sheet, print CSS)
assets/js/examples.js     (inspector, tour, show-all toggle, keyboard)
assets/js/assessor.js     (form, progress, results, copy/download, lead hook)
scripts/validate-examples.php
tests/
  run.php                 tiny assertion runner (no PHPUnit dependency)
  fixtures/good.html  bad.html  js-rendered.html  robots-*.txt
  test-checks.php
docs/
  examples-hub-plan.md    (this file)
  source-link-report.md   broken/changed source links vs 13 Dec 2026
```

---

## 6. Data schema

### `hub.json`
```json
{
  "hero": { "eyebrow": "", "h1": "", "intro": "" },
  "what_youll_find": [ { "title": "", "body": "" } ],
  "comparison": {
    "intro": "",
    "rows": [ { "topic": "", "seo": "", "ai_search": "", "sources": [ { "title": "", "url": "" } ] } ]
  },
  "how_to_use": [ { "step": 1, "title": "", "body": "" } ],
  "badges": [ { "id": "google-requirement", "label": "Google requirement", "description": "", "weight": 3, "shape": "square" } ],
  "faqs": [ { "q": "", "a": "" } ],
  "disclaimer": { "fictional": "", "independence": "" },
  "attribution": { "text": "", "source_url": "", "licence_url": "https://creativecommons.org/licenses/by/4.0/" },
  "source_checked": "2026-12-13"
}
```
Expected: 14 comparison rows, 4 steps, 6 badges, 13 FAQs.

### `{sector}/{page}.json`
```json
{
  "sector": "ecommerce",
  "slug": "product",
  "order": 5,
  "page_type": "product",
  "title": "Product page",
  "meta": { "title": "", "description": "", "summary": "", "source_url": "" },
  "brand": { "name": "Northloop Supply Co.", "domain": "northloop.example" },
  "mock": {
    "url": "https://northloop.example/hoodies/…",
    "blocks": [ { "id": "title-tag", "type": "serp-preview", "data": { } } ]
  },
  "example_markup": [ { "label": "Product JSON-LD", "lang": "json", "code": "" } ],
  "labels": [
    {
      "id": "ecommerce-product-01",
      "number": 1,
      "element": "Title tag",
      "anchor": "title-tag",
      "why": "",
      "how": "",
      "seo_vs_ai": "",
      "checks": [ "" ],
      "badge": "google-guidance",
      "sources": [ { "title": "", "url": "" } ],
      "assessable": true,
      "check_id": "title"
    }
  ]
}
```
Badge ids: `google-requirement`, `google-guidance`, `web-standard`, `law-regulation`, `practice`, `mixed-evidence`.

`anchor` must match a `mock.blocks[].id` in the same file. Source text is captured verbatim (only brand names and mock data are changed); UK English is applied to Alugence-written text (UI, assessor messages). I'll flag in the report where verbatim source text is US English and ask whether to convert it.

### Validator (`scripts/validate-examples.php`)
Fails (non-zero exit) unless: 3 sectors, 24 pages, 281 labels, per-page counts match the table in the brief; every label field non-empty; `checks` ≥ 1; `sources` ≥ 1 with absolute `https?://` URLs and titles; badge id valid; `anchor` resolves to a block; numbers are 1..n contiguous; `check_id` set iff `assessable`; `check_id` exists in the check library; hub counts (14/4/6/13). Prints a per-page table.

---

## 7. Rendering, UX and SEO (Phase 2 + 3)

- **Server-rendered:** every label is in the HTML as an `<article id="label-N">` inside a "Recommendations" list. With JS off, that list is visible (the "Show all" state is the no-JS default). JS enhances it into the inspector.
- **Inspector layout:** CSS grid ~65/35; left = browser-frame canvas (address bar shows the mock `.example` URL) with mock blocks; right = sticky inspector with tabs Why / How / SEO vs AI / Checks / Sources (ARIA tabs pattern). ≤ 900px: inspector becomes a bottom sheet (`role="dialog"`, focus-managed, drag-free close button).
- **Markers:** square `<button>` tags, accent indigo on paper (Volt on dark), IBM Plex Mono numbers, `aria-label="Label 7: Product title"`. Active marker adds a 1px outline + offset ring to its target block.
- **Badges:** shape + colour + text — square (Google requirement), circle (Google guidance), diamond (Web standard), shield/pentagon (Law or regulation), triangle (Practice), half-filled circle (Mixed evidence); SVG inline, always paired with the text label, linked to the legend.
- **Tour:** Start tour → progress "Label 7 of 29", Back / Next / Exit; ←/→ move, Esc exits; scrolls target into view (`behavior: auto` under `prefers-reduced-motion`); focus returns to the start button on exit; position mirrored to `#label-7` so it's shareable.
- **Hub:** hero with stats computed from JSON; Step 1 sector picker / Step 2 page picker (radio groups + link, works without JS); "What you'll find"; editorial-grid sector cards with inline-SVG wireframe thumbnails per page type and "Start with …" CTA; two-column SEO | AI search split with source chips (stacks on mobile); how-to steps; badge legend; disclaimer + independence statement; FAQ accordion (`<details>`, reusing `tf_faq_section` styling); attribution; theme CTA band.
- **Navigation:** breadcrumbs (Home › Resources › Examples › Sector › Page), sector nav bar, Previous/Next across all 24 in order.
- **Attribution (CC BY 4.0):** on hub, on every example page footer strip, on the assessor, and as an FAQ entry: "Adapted from SEOFOMO Optimized Pages Examples by Aleyda Solis, licensed CC BY 4.0. Changes made: redesigned, rebranded, URL assessor added." with links to the original and the licence.
- **Newsletter replacement:** no SEOFOMO newsletter block; the theme's CTA band with "Book an AI search audit" / consultation link (`tf_cta_url()`), and the existing footer.
- **SEO for the section:**
  - Unique `<title>` / meta description per route from JSON; self-canonical; OG + Twitter via the existing `tf_og_tags` path.
  - JSON-LD: `BreadcrumbList` everywhere; hub `CollectionPage` (+ `hasPart` ItemList of sectors) and `FAQPage` matching the visible 13 FAQs; sector pages `CollectionPage`; example pages `WebPage` (with `about` and `isPartOf`), `Article` only where the original label set describes article pages — and only describing *our* page, never the fictional brand; assessor `WebApplication` (matches the existing tools convention).
  - No live `Product`/`Offer`/`Review`/`SoftwareApplication` JSON-LD for fictional entities; that markup appears in a visible "Example markup" `<pre><code>` panel.
  - Example pages indexable, with a visible "Fictional example" banner and in the title ("Product page example — …").
  - All 28 URLs in a dedicated core sitemap provider. Added to `/llms.txt` under a "Resources" group.
- **Accessibility:** one H1 per route; landmarks; visible `:focus-visible` using existing tokens; 4.5:1 contrast checked for marker/badge colours on paper and ink; `prefers-reduced-motion` disables transitions; target size ≥ 24px (WCAG 2.2 2.5.8).
- **Dark mode:** the theme has no global dark mode toggle, only `.theme-dark` sections. The canvas follows the theme (paper); the hub hero uses `.theme-dark` like other tool pages. I will not add a site-wide dark mode.

After Phase 3 I'll send you screenshots of the hub and the ecommerce product page (Playwright, local WP) and stop before Phase 4.

---

## 8. URL Assessor (Phase 4)

### Endpoint
`POST /wp-json/alugence/v1/assess` — body `{ url, sector, page_type, website (honeypot) }`, header `X-WP-Nonce` (`wp_rest`).

Also `POST /wp-json/alugence/v1/assess/detect` → `{ suggested_page_type, signals[] }` (fetches once, shares the 24h cache with the full run), so the page type can be suggested before the user confirms.

### Fetch & security
- Scheme must be `http`/`https`; port 80/443 only; no userinfo in the URL; max URL length 2048.
- Resolve host with `dns_get_record` (A + AAAA); reject if **any** address is private, loopback, link-local, CGNAT (100.64/10), multicast, reserved, `0.0.0.0/8`, IPv6 ULA/link-local/mapped-private (`filter_var` with `FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE` plus explicit CIDR list). Redirects are followed **manually** (`redirection => 0`, up to 5 hops) so every hop is re-validated — this closes the redirect-to-internal SSRF gap that `wp_safe_remote_get` alone leaves.
- `wp_safe_remote_get` with `timeout 15`, `limit_response_size 3 MB`, UA `AlugenceAssessor/1.0 (+https://alugence.com/examples/assess/)`. (Note: the site's canonical domain in the theme README is `alugence.ai`; I'll use `home_url('/examples/assess/')` so the UA URL is always correct unless you want it fixed.)
- Rate limit: 10 runs per IP per rolling hour (transient, filterable `tf_assess_rate_limit`). Cache: 24h per normalised URL + page type (`tf_assess_` + md5).
- Fetched HTML is only parsed with `DOMDocument` (`LIBXML_NONET`, errors suppressed); never rendered, never executed. All `found` values are truncated and escaped on output (`esc_html` server side, `textContent` client side).

### Context gathered
Final URL, status, redirect chain, response time, headers (incl. `X-Robots-Tag`), DOM + XPath, `/robots.txt`, `/llms.txt`, first sitemap from robots.txt (fallback `/sitemap.xml`, index followed one level, max 5 child sitemaps, best effort). Optional PageSpeed Insights (mobile) if a key is saved in Settings → Examples Assessor — **this needs `pagespeedonline.googleapis.com` and a free Google API key; I'll ask before wiring it** (it's free but it is an external API).

### Check library (`inc/assessor/checks/`)
Each: `id`, `applies_to` (page types or `*`), `run( DOMXPath $doc, Tf_Assess_Context $ctx ): array{status, found, message}`; status ∈ `pass|warn|fail|info|manual|error`.

| check_id | What it verifies |
|---|---|
| `http-status` | final 200, HTTPS, redirect chain length, response time |
| `title` | present, length 30–60 chars (warn outside), brand pattern ( `– Brand` / `| Brand`) |
| `meta-description` | present, 70–160 chars |
| `h1` | exactly one, non-empty |
| `heading-hierarchy` | no skipped levels |
| `canonical` | present, absolute, self vs other, single |
| `robots-meta` | meta robots + X-Robots-Tag; noindex/nofollow detection |
| `hreflang` | valid codes, absolute URLs, self-reference, `x-default` (only if present) |
| `html-lang` | `lang` present and valid BCP 47 |
| `robots-crawlers` | per-agent allow/disallow for the URL path: Googlebot, Bingbot, GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, Google-Extended, Applebot-Extended (list **re-verified against vendor docs** in Phase 4 and dated in code) |
| `llms-txt` | present + plausible Markdown (info only, Mixed evidence) |
| `jsonld-valid` | every JSON-LD block parses |
| `schema-types` | expected types for page type present (map below) |
| `schema-required` | required/recommended properties per Google docs for found types |
| `schema-breadcrumb` | `BreadcrumbList` present and item URLs absolute |
| `schema-organization` | Organization/`publisher` with name, logo, `sameAs` |
| `og-twitter` | og:title/description/image/url/type, twitter:card |
| `images` | alt coverage %, width/height %, `loading=lazy` below the first image, modern formats (webp/avif/`<picture>`) |
| `internal-links` | count of same-host links, empty-href / JS-only links |
| `breadcrumb-nav` | visible breadcrumb nav (`nav[aria-label*=readcrumb]`, `.breadcrumb`, or schema) |
| `facet-signals` | facet/parameter URL canonical/noindex (category/facet pages) |
| `js-dependence` | text-to-HTML ratio, empty `#root`/`#app`/`#__next` shells, `<noscript>` content |
| `byline-dates` | visible author + date, `datePublished`/`dateModified` (publisher) |
| `commerce-visibility` | price, availability, shipping, returns text in HTML (ecommerce) |
| `pricing-in-html` | pricing table/plan prices in raw HTML (SaaS) |
| `sitemap-contains` | sitemap reachable; URL listed (best effort → `info` if not determinable) |
| `cwv` | PageSpeed LCP/INP/CLS field data or lab fallback (only if key set) |

Expected-schema map: product → Product+Offer(+AggregateRating/Review optional), BreadcrumbList, Organization; category/facet/brand → BreadcrumbList, (ItemList optional); article/news/how-to/review → Article|NewsArticle|BlogPosting with author, datePublished, dateModified, image; author → ProfilePage/Person; SaaS home/feature/pricing → Organization, SoftwareApplication (Offer on pricing); help article → Article (+ HowTo/FAQ as info only, since Google no longer shows those rich results); home → Organization + WebSite.

Every label with `assessable: true` maps to exactly one `check_id`; one check can serve several labels. Anything not machine-verifiable is `manual` and shows that label's `checks[]` as steps. A check that can't run (fetch failed, no robots.txt) returns `error`/`info`, never `pass`.

### Page-type auto-suggest
Signals from JSON-LD `@type` (Product → product; NewsArticle → news-article; Article/BlogPosting → article; ProfilePage/Person-only → author; SoftwareApplication + Offer table → pricing; CollectionPage/ItemList → category), then URL path keywords (`/pricing`, `/blog/`, `/author/`, `/help/`, `/vs/`, `/integrations/`, `/checkout`, `/delivery|returns|shipping`), then `og:type`. The user can always override.

### Scoring
Weights: Google requirement 3, Web standard 2, Law or regulation 2, Google guidance 2, Practice 1, Mixed evidence 0.5. Points: pass = 1, warn = 0.5, fail = 0. `manual`, `info` and `error` are excluded from both numerator and denominator. Score = Σ(weight × points) / Σ(weight) × 100, rounded. Explained in a "How we score" `<details>` on the results page.

### Results UX
Score ring + pass/warn/fail/manual counts; each label row: number, element, badge, status, what we found (actual value, e.g. `Title (52 chars): "…"`), message, link to `/examples/{sector}/{page}/#label-N`. "Copy summary" (clipboard, plain text), "Download report" (print stylesheet → browser print/save as PDF; no PDF library). Optional email-gated full report: form posts to `alugence/v1/assess/lead`, which calls `apply_filters( 'tf_assess_lead_submitted', $handled = false, $lead, $report )` — you connect your CRM there; default behaviour stores nothing and shows a "thanks" state. Front-end mirrors `submitLead()` from `audit.js`.

---

## 9. QA plan (Phase 5)

- `php scripts/validate-examples.php` → 24 / 281, zero gaps.
- `php tests/run.php` → check library vs `good.html`, `bad.html`, `js-rendered.html` fixtures, robots parser cases, SSRF IP filter cases (10.x, 127.x, 169.254.x, ::1, fc00::, CGNAT, DNS rebind-style redirect).
- `php -l` on every PHP file; a local WordPress (wp-cli + SQLite or MariaDB) to run the routes with `WP_DEBUG` on → zero notices; Playwright for console errors, mobile layout, keyboard tour; Lighthouse accessibility ≥ 95 (Chromium is preinstalled; Lighthouse itself would be an npm dev tool run once, not shipped — I'll ask first).
- Three live URLs (ecommerce product, SaaS pricing, publisher article) — needs those hosts allowed from this session; otherwise I'll run them from your staging site and paste results.
- Source links: HEAD/GET every source URL, write `docs/source-link-report.md` (status, redirects, changed titles vs 13 Dec 2026). Same network caveat — `developers.google.com`, `schema.org`, `w3.org`, etc. must be reachable.

## 10. Deploy

- Rewrite rules flush on `after_switch_theme` and in Appearance → Theme Setup. Manual step: **Settings → Permalinks → Save changes** (no edits needed).
- Branch: the brief asks for `feature/examples-hub`; this session is set to push to `claude/sharp-sagan-p0rrgw`. **I'll use `claude/sharp-sagan-p0rrgw` unless you confirm I may create and push `feature/examples-hub`.**
- Commits: (1) plan, (2) data + validator, (3) routes/data layer, (4) templates + CSS/JS, (5) section SEO + sitemap, (6) assessor backend + checks, (7) assessor UI, (8) tests + reports, (9) README.

## 11. Decisions I need from you

1. Approve this plan (or changes).
2. Pick one brand name per sector (§3).
3. Allow `examples.seofomo.co` for this session (Phase 1 is blocked without it), plus the source-link hosts for the link report.
4. Branch: `claude/sharp-sagan-p0rrgw` (default) or `feature/examples-hub`.
5. PageSpeed Insights: wire it (free Google API key, set in wp-admin) or skip.
6. Verbatim source text in US English: keep verbatim (recommended for attribution accuracy) or convert to UK English.
