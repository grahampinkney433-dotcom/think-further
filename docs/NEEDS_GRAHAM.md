# What needs Graham

Everything here needs an account, a payment, a signature or a decision that only you can give. The steps are in order. Steps 1 to 3 can run side by side and have the longest waits.

**Put keys straight into the hosting dashboard. Never in chat, a file or a commit.** `.env.example` lists every setting, with a note beside each.

## 1. Start today: these have a wait

1. **DataForSEO.** Open an account and add $50. Ask them in writing for permission to show their data to your customers and in the free check, and to offer it through white-label reports, share links, an API, an MCP server and Looker Studio. Do not advertise these until they agree.
2. **A company and Stripe.** Stripe needs a registered company, a bank account and your VAT position.
3. **ICO registration**, for handling personal data in the UK.
4. **A lawyer.** Send them `docs/legal/` and `docs/PROVIDER_TERMS.md`. They need to settle refunds, the limit on liability and data transfers.
5. **Google verification**, for Analytics and Search Console, and Google Ads API access. See `docs/LAUNCH_BLOCKERS.md`.

## 2. Protect the code

In GitHub, Settings, Advanced Security: turn on **secret scanning**, **push protection** and **Dependabot alerts**. I was not allowed to do this for you.

Consider making the repository private. Competitors can read all of this code today. The app and WP Pusher both work with a private repository, but WP Pusher may need its paid plan.

## 3. Create the accounts

| Account | What to do | Settings it gives you |
| --- | --- | --- |
| Supabase, paid plan | New project in London. Turn on daily backups. Under Authentication: paste the four emails from `brand/auth-emails`, set the site address to `https://app.alugence.ai`, allow `https://app.alugence.ai/**` as a return address, set a 10-character minimum, turn on leaked-password protection and secure password change, and send email through Resend | `DATABASE_URL` (transaction pooler), `SUPABASE_*` |
| Resend | Add your domain and its DNS records | `RESEND_API_KEY`, `EMAIL_FROM` |
| Inngest | Create an app. After step 4, sync it with `https://app.alugence.ai/api/inngest` | `INNGEST_*` |
| Perplexity | Buy a little credit. Its terms still need reading by a person: I could not open them | `PERPLEXITY_API_KEY` |
| AI model for judging and writing | Create a key with a monthly limit. Choose one cheap model and one stronger one | `LLM_API_KEY`, `LLM_SMALL_MODEL`, `LLM_STRONG_MODEL` |
| Cloudflare Turnstile | One widget for `alugence.ai` and `app.alugence.ai` | `TURNSTILE_*` |
| Sentry | New Next.js project, EU region | `SENTRY_DSN` |
| Uptime monitor, any | Watch the two addresses in `docs/RUNBOOKS.md` | none |

Make these three yourself, with the commands beside them in `.env.example`: `ENCRYPTION_KEY`, `PERSON_HASH_SALT` and `SNAPSHOT_API_KEY`. Keep a copy of the first two in a password manager. Losing them cannot be undone.

## 4. Put the app online, in Stripe test mode

1. In Vercel (Pro plan), import this repository. **Set the production branch to `ai-visibility-app`** and the region to London. Never point it at a theme branch.
2. Add every setting from `.env.example`. Leave `BRIGHTDATA_*` and `EARLY_FEATURES` empty. Leave `STRIPE_LIVE_ALLOWED=false`. Set `PLATFORM_ADMIN_EMAILS` to your address.
3. From a computer with the repository, run `npm run db:migrate` with the production `DATABASE_URL`.
4. In Vercel, add the domain `app.alugence.ai`. It shows **one CNAME record for `app`**. Add exactly that at your DNS host, and change no other record. Vercel gives each project its own value, so I cannot tell you it in advance.
5. Run `npx tsx scripts/stripe-setup.ts` with the Stripe **test** key. It creates the plans and prices.
6. In Stripe, add a webhook to `https://app.alugence.ai/api/webhooks/stripe` with the events that the launch check lists. Put its secret in `STRIPE_WEBHOOK_SECRET`.
7. Open Admin and press "Check that every setting is ready to launch", or run `npm run launch-check`. Fix what it lists.
8. Run `npm run db:seed-demo` with the production settings to add the labelled demo workspace.
9. Do the "Be a customer" part of `docs/LAUNCH_CHECKLIST.md` with Stripe's test card, `4242 4242 4242 4242`.

## 5. Go live

1. Once the lawyer has signed off, set `LEGAL_ENTITY`, `LEGAL_ADDRESS`, `ICO_NUMBER` and `LEGAL_APPROVED_ON`. Until then every legal page says "Draft".
2. In Stripe live mode: turn on Stripe Tax and add your logo. Then swap in the live key, set `STRIPE_LIVE_ALLOWED=true`, and repeat steps 4.5 and 4.6 in live mode.
3. Work through `docs/LAUNCH_CHECKLIST.md`.
4. Only then merge the WordPress pull request: https://github.com/grahampinkney433-dotcom/think-further/pull/1. First confirm in WP Pusher that it deploys `claude/think-further-website-at6y5o`. I assumed so, because the `main` branch in the README does not exist.
5. Raise the daily spending cap as customers join. It starts at $50, which covers about 300 full Starter customers. `docs/RUNBOOKS.md` explains how.

## 6. After launch: what unblocks the rest

Until then these say "Coming soon" in the app and on the website. To try one, add its name to `EARLY_FEATURES` in the host. When it works, take it out of `comingSoon` in `config/integrations.json`, and update the FAQ on the website.

| Blocked | What it needs |
| --- | --- |
| P43 Publishing to WordPress, Shopify, Webflow and Google Docs | Connect a test site for WordPress. Register the other apps. Send one draft to each |
| P57 Analytics and Search Console | Google verification from step 1. Adobe needs a customer who has it |
| P58 Single sign-on | Turn on SAML in Supabase and try one company's sign-in. Audit log and data limits already work |
| D3 Paid ads beside AI | Google Ads API access from step 1 |

Each app you register returns to `https://app.alugence.ai/api/connect/{provider}/callback`. Shopify also needs `read_all_orders`, protected customer data access, and its privacy messages sent to `/api/webhooks/shopify`. Until these land, customers can upload CSV files.

Try each of these once for real before you advertise it:

- **Shops:** one test order through the WordPress plugin and one through the Shopify snippet.
- **Crawler logs:** one real feed to `/api/logs`. Cloudflare is quickest.
- **Pages for AI crawlers:** `integrations/cloudflare-worker/README.md`, on a site you own.
- **Browser extension:** `npm run build:extension`, load `extension/dist/alugence` in Chrome, then upload the zip to the Chrome Web Store (one-off fee).
- **Looker Studio:** `integrations/looker-studio/README.md`.
- **Trello:** your own key and one task. I wrote this without access to Trello's docs.
- **Customers' own report addresses:** `VERCEL_TOKEN`, limited to this project. Until then you add each address by hand.
- **Your brand:** compare `/styleguide` with the live homepage. I could not open the live site.
