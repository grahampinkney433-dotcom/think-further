# Launch checklist

The steps to get here are in [NEEDS_GRAHAM.md](NEEDS_GRAHAM.md). Do these on the live app, on launch day, in order. Stop at the first one that fails.

## Settings

- [ ] `npm run launch-check` with the production settings says "Ready to launch". Admin shows the same list.
- [ ] `/api/health` and `/api/health?jobs=1` both say `ok`.
- [ ] The uptime monitor watches both, and a test alert reached your phone.

## Be a customer

Use a private window and an email address that is not a platform admin.

- [ ] Run a free check. It refuses to start without an email, and the result arrives by email.
- [ ] Follow the trial link in that email. Your address is already filled in, and the marketing box is empty.
- [ ] Admin, Leads shows you, with the right source and consent.
- [ ] Sign up. The confirmation email arrives in under a minute, not in spam.
- [ ] Start the Starter trial with a card. The page shows the date and amount of the first payment first.
- [ ] Go from sign-up to a first real answer in under 5 minutes.
- [ ] Read five answers. Does the app find your brand where you can see it, and only there?
- [ ] Next morning, daily tracking has run and Home shows it.
- [ ] The Monday brief arrives.
- [ ] Cancel with one click. The app shows the end date and that nothing will be taken, and an email arrives.
- [ ] Download everything, then delete the workspace.

## Money

- [ ] Subscribe with a real card to the Starter plan. The invoice shows your company name, VAT number and the right tax.
- [ ] Refund it in Stripe.
- [ ] Admin shows the real cost of that workspace. After three days, compare it with the DataForSEO invoice.
- [ ] Press **Stop all spending** in Admin, check that tracking stops, then turn it back on.

## Legal

- [ ] No legal page says "Draft".
- [ ] The sub-processors page lists only the suppliers you use, with the right regions.
- [ ] DataForSEO's written agreement covers what you sell. If it has not arrived, launch without advertising the API, MCP server or Looker Studio, and take "Reports without our name" off the Growth and Agency plans on the website and in `src/app/o/[orgId]/billing/page.tsx`.
- [ ] Shopify, WooCommerce, HubSpot, Salesforce and Klaviyo have each been connected once to a real account. They have only been tested with stand-ins. Take any that has not off the website's "What does it connect to?" answer.

## Website

- [ ] Only now, merge the WordPress pull request and follow the steps in it.
- [ ] Run a free check on `alugence.ai`, open the full result, and start a trial from it.
- [ ] Every "Start free trial" and "Log in" link opens the app.
- [ ] Prices on `/ai-visibility/` match Stripe.

## First week

- [ ] Look at Admin daily: failures, late jobs, cost by engine, margins.
- [ ] Label 100 real answers by hand and compare. Aim for 95% on names and 85% on tone.
