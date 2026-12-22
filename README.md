# Alugence — WordPress Theme

Custom marketing theme for [alugence.ai](https://alugence.ai) — an AI consultancy with two practices: **business AI consultancy & transformation** (primary) and **AI search consultancy** (specialised service line).

Hand-built classic theme. No page builder, no build step, no plugin dependencies.

## Deploying with WP Pusher

1. In wp-admin, install and activate [WP Pusher](https://wppusher.com/).
2. Go to **WP Pusher → Install Theme**, connect GitHub, and enter this repository (`grahampinkney433-dotcom/think-further` — the repo keeps its original name; the theme inside it is Alugence), branch `main` (or your deploy branch).
3. Install, then activate **Alugence** under **Appearance → Themes**.

The repository root **is** the theme root (`style.css` lives at the top level), so no subdirectory configuration is needed.

## Post-install setup (1 minute)

1. Go to **Appearance → Theme Setup** and click **Run setup**. This creates the core pages with the right templates (Home, AI Consultancy, AI Search, Approach, Contact, Insights), assigns the navigation menu, sets the static homepage and posts page, and enables pretty permalinks. It's idempotent and never overwrites existing content.
2. **Business details & hero copy** — Customise → **Alugence Options**: contact email, booking/calendar link, LinkedIn, hero headline, footer tagline. In headline fields, wrap words in `*asterisks*` for the colour accent (e.g. `The ones that win *look further.*`).

## Case studies

Add engagements under **Case Studies** in wp-admin (client, sector and headline result live in the *Case Study Details* box). They appear at `/work/`, and the homepage automatically shows a "Selected work" section once at least one is published.

## Business AI Capabilities Audit (`/ai-audit/`)

An interactive readiness questionnaire (15 questions, 6 sections) that produces an AI Readiness Score out of 100 with per-section sub-scores, a band label (Emerging → Leading), and rules-based recommendations. Fully front-end — no backend involved in questions, scoring or results.

**Editing content:** everything lives in the `CONFIG` block at the top of `assets/js/audit.js` — questions and answer options (`SECTIONS`), section weights, score `BANDS`, and `RECOMMENDATIONS` (per-section, tiered `low`/`mid`). The comments in that file explain each knob.

**Connecting your email/CRM tool:** the optional "Email me my results" form calls a single function, `submitLead(lead)`, in `assets/js/audit.js`. It currently logs the payload and shows a success state. The doc block above it documents the exact payload shape and gives a drop-in `fetch()` example for a CRM webhook (HubSpot, Mailchimp, Zapier/Make, or a WP REST route calling `wp_mail()`). Replace that one function body and you're live.

Progress is auto-saved to `sessionStorage`, so visitors can go back or reload without losing answers. The page is created automatically by Theme Setup.

## Optimised page examples (`/examples/`) and URL Assessor (`/examples/assess/`)

An interactive library of 24 annotated example pages (281 labelled recommendations) across ecommerce, SaaS and publisher sites, adapted from [SEOFOMO Optimized Pages Examples](https://examples.seofomo.co/) by Aleyda Solis ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)): redesigned, rebranded to fictional UK brands, localised to UK law, URL assessor added. The attribution is shown on every page; keep it.

- **Routes:** `/examples/`, `/examples/{sector}/`, `/examples/{sector}/{page}/`, `/examples/assess/`. Custom rewrite rules, no plugin. They flush automatically on theme activation and when the rules change version. **Manual step if a route 404s:** Settings → Permalinks → Save changes.
- **Content:** JSON in `data/examples/` (`hub.json`, `index.json`, `{sector}/{page}.json`), rendered by `inc/examples/` and `templates/examples/`. Check it with `php scripts/validate-examples.php` (expects 3 sectors, 24 pages, 281 labels). Re-import steps are in `scripts/import-examples/README.md`.
- **SEO:** titles, descriptions, canonicals, BreadcrumbList, CollectionPage, FAQPage and WebPage JSON-LD, the `examples` core sitemap and an llms.txt section. No Product, Offer or Review schema is output for the fictional brands; the product page shows its example markup in a visible code panel.
- **URL Assessor:** `POST /wp-json/alugence/v1/assess` (plus `/assess/detect` and `/assess/lead`), code in `inc/assessor/`. It fetches the visitor's page once with `wp_safe_remote_get` (user agent `AlugenceAssessor/1.0`), refuses private and reserved addresses at every redirect hop, and caches results for 24 hours. Rate limit: 10 fetches per IP per hour (`tf_assess_rate_limit` filter). Behind a trusted proxy or CDN, return the real visitor IP with the `tf_assess_client_ip` filter.
- **Checks:** one class per check in `inc/assessor/checks/class-check-{id}.php`. Labels map to checks with `php scripts/map-checks.php` (129 of 281 are machine-checked; the rest show as manual checks with steps). The AI crawler list is in `inc/assessor/agents.php`, with the vendor docs it was verified against (filter `tf_assess_agents`).
- **Scoring:** weighted by each label's badge (Google requirement ×3, Google guidance, web standard and law ×2, practice ×1, mixed evidence ×0.5). Manual and information-only results aren't scored. The method is shown on the page.
- **Connecting your CRM:** the email-gated full report form appears only when something hooks `tf_assess_lead_submitted`:

  ```php
  add_filter( 'tf_assess_lead_submitted', function ( $handled, $lead, $report ) {
      // $lead: email, name, url, page_type, score, consent, created_at. $report: the full results.
      // Send to your CRM here, then:
      return true;
  }, 10, 3 );
  ```
- **Tests:** `php tests/run.php` runs the check library against `tests/fixtures/` (good, bad and JavaScript-rendered pages), the robots.txt parser, the SSRF address filter and the scoring. Source links are checked with `scripts/check-source-links.py`; see `docs/source-link-report.md`.

## SEO & GEO architecture (workbook build)

The site implements the "Alugence — SEO & GEO Requirements" workbook as a structural scaffold. The single source of truth is **`inc/seo-spec.php`**: every URL, H1, title tag (≤60), meta description (≤155), nav placement, schema type, sector use-case list and pricing tier lives there — edit that file, not templates. Body copy is clearly-labelled placeholder blocks (dashed indigo boxes) awaiting the content stage; copy pasted into a page's WP editor renders in each template's editor-content slot.

- **Architecture (Tab 2)** — two-arm silos (`/ai-consultancy/` 18 children, `/ai-search/` 6), `/industries/` ×10, `/case-studies/`, `/guides/` + `/blog/` + `/glossary/` + `/tools/` under Resources, trust pages (About, Team, bios at `/about/team/{person}/`, Careers, Pricing, Contact), legal. **Appearance → Theme Setup** creates the entire tree, dropdown menu, `/blog/%postname%/` permalinks and draft guide/glossary seeds in one click.
- **Schema (Tab 8)** — site-wide Organization (@id, areaServed GB/US, sameAs) + WebSite/SearchAction + BreadcrumbList; Service (+ItemList on pillars), FAQPage, AboutPage, ContactPage, OfferCatalog (pricing), WebApplication (tools), Article, DefinedTerm/DefinedTermSet, Person (bios).
- **GEO layer (Tab 9)** — canonical entity paragraph (`tf_entity_paragraph()`) reused verbatim on Home/About/llms.txt; definition-first blocks; question-format H2s; expanded `/llms.txt`; robots.txt AI-crawler allow-list (GPTBot, PerplexityBot, ClaudeBot, Google-Extended, etc.).
- **Tools** — `/tools/ai-roi-calculator/` implements Tab 16's exact calculation and readiness rubric with GBP/USD toggle; the gated report uses the documented `submitRoiLead()` hook in `assets/js/roi-calculator.js`.
- **Pricing (Tab 17)** — tiers in `tf_spec_pricing()`; figures are the workbook's INDICATIVE benchmarks — replace before launch.

## SEO & machine readability

Built in (and automatically disabled if Yoast or Rank Math is active): meta descriptions, Open Graph/Twitter cards (using the post's featured image), ProfessionalService JSON-LD, FAQPage JSON-LD on the service pages, and a live-generated **`/llms.txt`** describing the firm, services, case studies and latest insights to AI crawlers. If `/llms.txt` 404s after deployment, run **Appearance → Theme Setup** once (it refreshes rewrite rules).

## Contact form

The contact page includes a native form (nonce-verified, honeypot-protected) that emails the address set in the Customizer via `wp_mail()`. For reliable delivery, pair it with any SMTP plugin (e.g. WP Mail SMTP).

## Theme structure

```
style.css              Theme header (styles live in assets/css/main.css)
functions.php          Bootstrap: enqueues, head cleanup, JSON-LD
inc/                   Setup, Customizer, template tags, contact form,
                       case studies CPT, one-click admin setup
page-templates/        AI Transformation, AI Search, Approach, Contact
template-parts/        Page hero, CTA band, post + case study cards
archive/single-tf_case_study.php   /work/ case study templates
assets/css/main.css    Full design system (design tokens at the top)
assets/js/main.js      Canvas hero, scroll reveals, counters, nav — no dependencies
```

## Brand system (v1.0)

The theme implements the official Alugence identity:

- **Colour** — Ink `#0B0D12` / Paper `#F6F7F9` neutrals; **Signal Indigo `#2B34E0`** as the primary decision colour; **Volt `#CDF94E`** as the rationed energy accent (CTAs, headline emphasis, markers — never large fills or small text on white); **Beam `#29D3C2`** (`#0B7768` text-safe) cues the AI-search arm. 60/30/10 usage.
- **Typography** — Space Grotesk (display, 600), IBM Plex Sans (body, 17px), IBM Plex Mono (labels, 12px/0.16em uppercase), from Google Fonts.
- **System** — 1120px max width, 8-pt spacing, 6px/16px radii, one shadow token, and the signature motifs: forward arrow, fine grid, indigo mesh.
- **Two-arm cue** — pages using the AI Search template get a `tf-arm-search` body class that switches accent tokens (`--arm-light`/`--arm-dark`) from Indigo/Volt to Beam.

All tokens are CSS custom properties at the top of `assets/css/main.css`. Official logo SVGs ship in `assets/img/`.
