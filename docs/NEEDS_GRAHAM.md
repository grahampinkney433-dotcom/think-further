# What needs Graham

Filled in as the build goes. The final order is at the end of the build.

## Checks that need real data

- Label 100 real answers by hand and compare them with what the app found. The target in the spec is 95% on names and 85% on sentiment.
- Let tracking run for three days on a real account, then compare `cost_ledger` with the DataForSEO invoice.

## Publishing and logs: try each once for real

- **WordPress:** make an application password on a test site, connect it, and send one draft.
- **Shopify blog, Webflow and Google Docs:** register the apps (callback `/api/connect/{provider}/callback`), set the keys in `.env.example`, and send one draft to each. Google also has to approve the `drive.file` scope.
- **Trello:** paste your own key and token, and send one task. The request format was written without access to Trello's docs.
- **Crawler logs:** point one real log feed at `/api/logs`. Cloudflare is the quickest.
- **alugence.ai/bot:** our crawler links to this page to say who we are. It needs to exist before the first real crawl.

## Reports

- **Customers' own report addresses:** set `VERCEL_TOKEN` (limited to this project), `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID`. Until then, a new address raises an alert in Admin and you add it by hand in the hosting dashboard.
- **Looker Studio:** follow `integrations/looker-studio/README.md` once with a real key. To list it in Google's gallery, submit it for review.

## Later features: try each once for real

- **Browser extension:** run `npm run build:extension`, then load `extension/dist/alugence` in Chrome to try it. To publish, open a Chrome Web Store developer account (a one-off fee) and upload `extension/dist/alugence.zip`.
- **Pages for AI crawlers:** follow `integrations/cloudflare-worker/README.md` on one site you own.
- **Single sign-on:** switch on SAML in Supabase (a paid plan feature) and add one company identity provider. This unblocks P58.
- **WordPress plugin and Shopify snippet:** place one test order in a real WooCommerce shop and one in a Shopify development store.
