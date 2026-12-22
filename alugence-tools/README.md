# Alugence Tools

A WordPress plugin with three free tools for alugence.ai:

| Tool | Page | Shortcode |
|---|---|---|
| Automated Decision Checker | `/tools/automated-decision-checker/` | `[alugence_decision_checker]` |
| AI Quote Checker | `/tools/ai-quote-checker/` | `[alugence_quote_checker]` |
| AI Overview Ad Spend Checker | `/tools/ai-overview-ad-spend-checker/` | `[alugence_ad_spend_checker]` |

Needs WordPress 6.5, PHP 7.4 and the `zip`, `xmlreader` and `mbstring` extensions. There's no build step.

## Set it up on staging

1. In **WP Pusher → Install Plugin**, use this repository and your branch, and set **Repository subdirectory** to `alugence-tools`. Updating the theme doesn't install or activate the plugin.
2. Add the keys to `wp-config.php`. Never put them in this repository.

   ```php
   define( 'ALUGENCE_ANTHROPIC_KEY', '…' );
   define( 'ALUGENCE_DATAFORSEO_LOGIN', '…' );
   define( 'ALUGENCE_DATAFORSEO_PASSWORD', '…' );
   define( 'ALUGENCE_TURNSTILE_SECRET', '…' );
   ```

3. Activate the plugin and open **Alugence Tools** in wp-admin. Add the Turnstile site key, then choose **Create missing tool pages as drafts**. This never changes a page that already exists.
4. Check each page, then publish it. The tools page and related pages link to a tool only when it's published and working.

A paid tool stays closed until all its keys are set. The decision checker stays closed, with `noindex`, until a solicitor's review of the current rules version is recorded. See `docs/legal-review.md`.

### Optional constants

| Constant | Use |
|---|---|
| `ALUGENCE_PRIVATE_DIR` | Folder for uploads. Must be outside the web root. Without it we use `alugence-private` beside the WordPress folder, then the system temp folder. |
| `ALUGENCE_TRUSTED_IP_HEADER` | For example `HTTP_CF_CONNECTING_IP`. Set it only if all traffic comes through that proxy. Without it, visitors behind Cloudflare can share one daily limit. |
| `ALUGENCE_DATAFORSEO_BASE` | `https://sandbox.dataforseo.com` for testing. |
| `ALUGENCE_TURNSTILE_SITEKEY` | Overrides the setting. |

### Hosting

- **Cron:** run `wp-cron.php` from a real server cron every minute. Quote checks run in the background, and the hourly clean-up depends on it.
- **Upload limit:** PHP's `upload_max_filesize` and `post_max_size` must be above 10 MB, or the quote checker offers a lower limit.
- **Time limit:** a quote check can need several minutes of PHP time in the background.
- **Page cache:** clear it after changing settings or recording the legal review. Don't cache `/wp-json/alugence-tools/`.
- **Email:** use an SMTP plugin so results arrive.

## Changing things

| To change | Edit |
|---|---|
| Caps, daily limits, retention, model, prices, multipliers | wp-admin → Alugence Tools |
| Decision questions, wording and rules | `tools/decision-checker/content.json` and `rules.js`. Any change lapses the legal approval. |
| Quote checklist, weights and bands | `tools/quote-checker/checklist.json`. Update the page copy too. |
| Quote prompt | `tools/quote-checker/prompt.txt` |

## Tests

```
node --test alugence-tools/tests/*.mjs
php alugence-tools/tests/integration.php /path/to/throwaway-wordpress --erase
```

The second command empties the plugin's tables. It only runs on `localhost`, and mocks every outside service. `tests/fixtures` holds five fictional quotes for live checks: a complete proposal, a vague quote, a scan, an invoice and one with a hidden instruction. Never commit real ad exports or client quotes.

## Bundled libraries

- Action Scheduler 3.9.3 (GPL-3.0-or-later). Version 4 needs a newer WordPress.
- smalot/pdfparser 2.15.0 (LGPL-3.0)
