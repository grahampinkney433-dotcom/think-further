# Runbooks

What to do when something goes wrong, or on a set date. "Admin" means `/admin` in the app, open only to `PLATFORM_ADMIN_EMAILS`.

## How you will hear about trouble

- **Uptime monitor** (set up once, any provider): check `/api/health` and `/api/health?jobs=1` every 5 minutes. The second one fails when background jobs stop, which the app cannot tell you itself.
- **Platform alert email**: late jobs, a failing engine, spending at 80% of a cap. Sent at most once a day for each problem.
- **Sentry**: errors.
- **Stripe**: failed payments and disputes.

Write a line in Admin, "Status page note", as soon as customers could notice. Clear it afterwards.

## The app is down

1. Open `/api/health`. If it says the database is down, look at Supabase's status page and your project's usage.
2. If it does not answer, look at the last deployment in Vercel. If trouble began with it, press **Instant Rollback**.
3. A rollback does not undo a database change. Migrations only add things, so older code keeps working.

## Background jobs are late

1. Open Inngest and look at the failing job's error.
2. If every job stopped, check `INNGEST_SIGNING_KEY`, then sync the app again in Inngest with `/api/inngest`.
3. Nothing is lost. Each job picks up where it stopped, and checks for a day can be made until midnight UTC.

## One AI engine is failing

1. Admin, "Failures" shows the last error.
2. A "payment required" or balance error means DataForSEO needs money. Top up, and turn on automatic top-up.
3. If the vendor is down, wait. Failed checks are left out of every rate and shown as a failure rate.
4. If the answer format changed, the adapter needs a fix in `src/providers/answers/`. Do not guess at missing values.

## Switch to the backup data provider

Use this only if DataForSEO stops working for days or refuses permission. For a short fault, wait: failed checks are tried again.

1. Have Bright Data's **written permission** to show its data to your customers. Its standard licence does not give it.
2. Create the account. Make a SERP API zone, and set `BRIGHTDATA_API_KEY` and `BRIGHTDATA_SERP_ZONE` in the host.
3. Collect one real answer from each engine and compare it with the website. The adapter was written from documentation and has never seen a real reply.
4. In `config/plans.json`, raise the monthly cost cap: Growth from $21 to $23, and Agency from $55 to $62. Without this, the busiest customers on those plans would pause before the month ends.
5. In `config/providers.json`, set `brightdata.enabled` to `true`, then deploy. Answers already asked for are still collected from DataForSEO.
6. Watch Admin for a day. Prompts set to one city will fail, because the backup cannot ask from a city.

To go back, set `enabled` to `false` and deploy.

## Spending is too high

1. Admin, **Stop all spending**. It takes effect at once for everyone.
2. Look at "Cost by engine and feature" and the most expensive workspaces.
3. Turn spending back on when you know the cause.

**Raise the daily cap as you grow.** It starts at $50. A Starter customer costs up to about $0.17 a day, a Growth customer $0.64 and an Agency customer $1.75, so $50 covers about 300 full Starter customers. Keep the cap at roughly twice the expected daily total. At the cap, tracking stops for **every** customer until midnight UTC.

## A payment failed

Nothing to do. Tracking pauses after 3 days, the workspace becomes read-only after 7, and Stripe keeps trying. If someone says they paid, open their customer in Stripe and resend the latest event from Developers, Webhooks.

## A customer wants their data, or wants it gone

- They can do both themselves: Workspace settings, "Download everything" and "Delete workspace". Their own account is under Account.
- If they cannot sign in, check who they are first, then do it with them. Reply within one month.
- Copies in backups go within 30 days.

## A secret may have leaked

1. Make a new one in the provider's dashboard, put it in Vercel, and redeploy. Then delete the old one. Deleting a commit is not enough.
2. `ENCRYPTION_KEY`: changing it disconnects every customer's tools. Do it only if that key leaked, and tell customers to reconnect.
3. `PERSON_HASH_SALT`: never change it unless it leaked. Orders and visits before and after will no longer match.
4. `SNAPSHOT_API_KEY`: change it in Vercel and `wp-config.php` together.

## A data breach

1. Stop it: revoke keys, stop spending or roll back.
2. Write down what happened, when, whose data and how you know.
3. Tell affected customers within 48 hours, as the data processing agreement says.
4. If people could be harmed, tell the ICO within 72 hours of finding out: ico.org.uk, "Report a breach".

## Restore from a backup

Supabase makes daily backups on paid plans. Turn on point-in-time recovery once you have paying customers.

1. Turn on the kill switch, so nothing is bought twice.
2. In Supabase, Database, Backups, restore to a **new project**, not over the old one.
3. Point `DATABASE_URL` at it on a preview deployment and check a workspace you know.
4. Move production over, then run `npm run db:migrate` and turn spending back on.
5. In Stripe, Developers, Webhooks, resend events since the backup time. Repeats are safe.

**Practise every three months:** `SOURCE_DATABASE_URL=… npm run restore-test` copies a database into an empty local one, compares every table and checks that the access rules came too. It only reads from the source. It keeps customer data on that computer while it runs and deletes it at the end.

## Release a change

1. Branch from `ai-visibility-app`, and open the pull request against it, never against a theme branch.
2. CI must pass. Try the preview deployment.
3. If there is a new file in `supabase/migrations`, run `npm run db:migrate` against production **before** merging.
4. Merge, then open `/status`.

## Every month

- Compare the DataForSEO invoice with "Cost by engine and feature". More than 15% apart means a price or a count is wrong.
- Read the margins in Admin. A workspace above its cap needs a look.
- Merge package updates.
- Check that the model names in the settings are still offered.

## Every year

Renew the ICO registration, review the sub-processor list, and have someone independent test security.
