# Decisions

Newest last. "Reversible" means it can change without moving customer data.

| # | Decision | Why | Reversible |
|---|---|---|---|
| 1 | Built on the orphan branch `ai-visibility-app` | The spec asks for it. The environment allowed the name, so the `claude/` fallback was not needed | Yes |
| 2 | Gates did not stop for approval | Graham's instruction for this build overrides the spec's gates. Each gate's result is in `PROGRESS.md` | n/a |
| 3 | Inngest for jobs, not Trigger.dev | Both offer retries, concurrency and cron. Inngest needs no separate worker deployment, and its functions are thin wrappers, so moving is a one-file change. Official pricing pages could not be opened from the build environment; third-party figures disagree. Confirm before launch | Yes |
| 4 | The app connects to Postgres directly and switches to its own `app_user` role | Supabase's Data API lets any signed-in browser query tables directly, which would bypass the paywall. `anon` and `authenticated` get no grants here, so the only way in is through server code | Yes |
| 5 | `brands` holds owned brands, sub-brands, product lines and competitors, with a `kind` column | The spec's separate tables would duplicate alias, domain and metric handling | Costly later |
| 6 | Raw answers sit in one shared table; each tenant has its own analysis row | Gives the deduplication the spec wants. Tenants can only read a raw answer they have an analysis row for, and nothing tells them it was shared | Costly later |
| 7 | A shared raw answer is charged to the first tenant that asked for it | The ledger then adds up to the provider's invoice | Yes |
| 8 | Raw answer text is withheld from the API, MCP server and Looker Studio by default | DataForSEO's published legal FAQ allows showing processed data to paying users inside our product, but says redistribution, white-label API access and MCP endpoints need a separate written agreement. The switch is `rawRedistribution` in `config/providers.json` | Yes |
| 9 | Model IDs come from `LLM_SMALL_MODEL` and `LLM_STRONG_MODEL` | Keeps them out of code and lets them change without a deploy | Yes |
| 10 | No sentiment, recommendation or claims without an LLM key | Those need judgement. The product shows "not analysed" instead of guessing | Yes |
| 11 | Perplexity uses the Agent API's `low` effort setting with standard web search | Its search price fell to $2.50 per 1,000 calls in July 2026. The cost model keeps the spec's more cautious $0.0057 per answer until real usage is measured | Yes |
| 12 | Brand research costs 20 credits | One lookup costs about $0.12. This keeps a fully spent allowance inside every plan's cap, and a trial can still afford one lookup | Yes |
| 13 | Growth and Agency cost caps are $21 and $55 | The spec only sets Starter's $6. These sit just above each plan's worst case before card fees | Yes |
| 14 | DeepSeek, Meta AI, Mistral, Qwen, Naver, ERNIE and Copilot are adapter slots | No compliant search-backed route is confirmed. They appear in settings as unavailable, with the reason | Yes |
| 15 | HTML parsing uses `htmlparser2` and `css-select` directly, not Cheerio | Cheerio's current release pulls in parser versions with known denial-of-service issues, and this app parses untrusted pages | Yes |
| 16 | Charts are our own SVG components | They follow the brand's chart rules, work without JavaScript and render in PDFs | Yes |
| 17 | SAML single sign-on goes through Supabase Auth | Writing our own SAML is a security risk with no benefit | Yes |
| 18 | The WordPress plugin is GPL | WordPress.org expects it. It was written for this project and contains no theme code | n/a |
| 19 | `docs/SPEC.md` is in the public repo | Graham asked for it. It shows plan margins and strategy to anyone who looks. See `NEEDS_GRAHAM.md` | Yes, but history stays |
| 20 | A second trial on the same card is cancelled, not charged | The customer was told they would pay nothing today, so charging at once would break that promise. They can still subscribe without a trial | Yes |
| 21 | Stripe prices are found by lookup key, such as `starter_gbp_month` | `scripts/stripe-setup.ts` makes them from `config/plans.json`, so no price IDs need copying into settings | Yes |
| 22 | Owners can still use a password when single sign-on is required | A broken identity provider would otherwise lock everyone out | Yes |
| 23 | Sign-in, sign-up and data access all run on the server | The browser never holds a Supabase key or session it can use to reach data directly | Yes |
| 24 | Playwright is pinned to 1.63.0 | It matches the browser already installed in the build environment | Yes |
| 25 | Position and sentiment count towards the Alugence Score in proportion to how often the brand is named | Without this, a brand named once, first and warmly, would outscore one named often | Yes |
| 26 | Parts of the score with no data are left out and the other weights scaled up | Counting missing data as zero would be a made-up number | Yes |
| 27 | Charts plot the seven days up to each point | One day of answers is too few to separate change from noise | Yes |
| 28 | Only scheduled checks count towards rates | Otherwise re-checking a prompt you are worried about would skew your own figures | Yes |
| 29 | Claude, Grok and similar engines run weekly, only for prompts that name them, and use credits | They cost several times more per answer than the core engines | Yes |
| 30 | Prompts from personas, reviews, support tickets, transcripts and CRMs are never shared between customers | The wording itself could reveal something private | No |
| 31 | An unanswered model refusal is not retried and shows as "could not analyse" | Retrying costs money for the same result | Yes |
| 32 | Anyone signed in can look at one shared demo workspace, and nobody can change it | It lets people see a full account before their own data arrives. Every page carries a "made up" banner | Yes |
| 33 | A rival is suggested when it appears word for word in at least 15% of a sample of recent answers, and in three or more | Fewer would fill the list with one-off names | Yes |
| 34 | Clicks from Google's AI Overviews and AI Mode come from Search Console and are shown on their own, without revenue | Google Analytics files those clicks under Organic Search, so nobody can say what they spent. Guessing would be a made-up number | Yes |
| 35 | Observed and Declared are never added together silently. "Either one" counts an order once | The same customer is often in both | No |
| 36 | The website script stores nothing in the browser unless the site says the visitor agreed. No IP address, cookie or browser details are kept | Avoids needing a cookie banner for the basic version, and keeps personal data out | Yes |
| 37 | An order in an uploaded file that a connected shop also sent is counted once | Otherwise revenue would double | No |
| 38 | If both Google Analytics and Adobe Analytics are connected, only Google Analytics counts | Adding them would count every visit twice | Yes |
| 39 | A paid click from an AI assistant counts as paid | It cost money, so it is not AI visibility | Yes |
| 40 | Estimates use a range and say which parts are guesses. With no demand figure or order value there is no estimate | The spec forbids invented metrics. Defaults are in `config/integrations.json` | Yes |
| 41 | Money in a currency with no exchange rate is left out and counted on screen | Guessing a rate would be a made-up number | Yes |
| 42 | The control group for "does AI bring more searches" is any prompt tagged `holdout` | A plain tag needs no new screen | Yes |
| 43 | Monthly value of a prompt is scaled to 30.4 days whatever dates are shown | It sits beside a monthly "could add" figure, so both must use the same period | Yes |
| 44 | A change against the earlier period shows only if we hold data for all of that period | A half-empty earlier period makes growth look huge | Yes |
| 45 | Uploaded files are limited to 10 MB | Matches the server's request limit | Yes |
| 46 | Google Ads uses access granted to the Google Cloud project, not a developer token | Google is retiring developer tokens from September 2026 | n/a |
| 47 | A site is read once a week, with the month's page checks split over five weeks. No single crawl reads more than 250 pages | A plan's allowance should last all month | Yes |
| 48 | Site checks were written from published standards and vendor docs, not from the theme's PHP checker | The theme is GPL and this branch is not | No |
| 49 | An issue is closed only after we read the page again and the check passes. A task linked to an issue cannot be finished without that | The gate asks for detection, fix and verified result | Yes |
| 50 | Crawler visitors' addresses are checked in memory and never saved. We keep hourly counts by crawler, page and status | An address is personal data and the count is all we need | No |
| 51 | A crawler that publishes no addresses is shown as "cannot be checked", not as proven | User agents are easy to fake | Yes |
| 52 | Shopify blog posts use a separate connection with write permission | The main Shopify connection stays read-only | Yes |
| 53 | Content goes out only as a draft, and only once someone approves it. Google Docs export skips approval | Nothing should go live from here. A Google Doc is private to the person exporting | Yes |
| 54 | Trello uses the customer's own key and token | No Alugence app or approval is needed | Yes |
| 55 | Lift compares the change in mention rate with the change on up to 20 matched prompts nobody worked on. The range allows for days differing from each other | A general rise would otherwise look like a win | Yes |
| 56 | The predictor uses the customer's own past tests, or the gap between prompts that do and do not link to their site. With neither it gives no forecast | Anything else would be a made-up number | Yes |
| 57 | A wrong claim closes after 14 quiet days and enough newer answers, and opens again if it returns | One quiet day proves nothing | Yes |
| 58 | Drafts may use only the customer's facts and the sources shown. Missing facts become [ADD: …] and unbacked figures are listed | Stops made-up claims reaching a live site | Yes |
| 59 | The content score measures coverage and clarity, and says it is not a forecast | No score has been shown to predict AI mentions | Yes |
| 60 | Home lists only changes outside the 95% range, plus dated events | Small moves are noise | Yes |
| 61 | One set of report blocks, drawn for the web, PDF, email and shared links | A number cannot differ between them | Yes |
| 62 | One list of operations behind the REST API, the MCP server and the assistant | Limits and isolation are enforced once | Yes |
| 63 | MCP uses an API key in a header. No sign-in page for it yet | Works with most tools now. Some assistants accept only OAuth servers | Yes |
| 64 | Shared links hide money unless switched on, and then show totals only | Links get forwarded | Yes |
| 65 | Pitch projects track for 14 days, then stop | They must not use up paying clients' prompts | Yes |
| 66 | Logos are PNG or JPEG only | SVG can carry scripts, and email apps ignore it | Yes |
| 67 | Report fonts come from a short list we host | No outside font service, and the PDF matches the web page | Yes |
| 68 | A report is kept as it was sent, and is not redrawn when later answers arrive | A client's copy must match ours | Yes |
| 69 | Exports, the API and Looker Studio leave out answer wording, single orders and single leads | Supplier terms are not agreed, and orders are private | Yes, once a supplier agrees in writing |
| 70 | A new report starts with the next full period | Nobody gets a surprise email about last week | Yes |
| 71 | A customer's own report address needs a TXT record as well as a CNAME | A CNAME alone does not prove who is asking | No |
| 72 | Industry comparison is off until a workspace joins, needs five workspaces and rounds to the nearest 5% | Pooled figures must not reveal one customer | Yes |
| 73 | A question's demand uses its exact wording first, then its main phrase, and is always Estimated | Few long questions have a figure of their own | Yes |
| 74 | Mentions are looked up weekly for the brand and its two most-named competitors, on the cheap queue | Costs about 2 cents a project each month | Yes |
| 75 | Forum rankings come from the Google check we already pay for. We read the title and preview only | No extra cost, and no scraping of the forums | Yes |
| 76 | We list places to advertise and never buy or change an advert | The spec forbids touching bids or budgets | No |
| 77 | A persona adds a line before the question and is tracked as a separate prompt | The plain prompt stays, so the two can be compared | Yes |
| 78 | A visit counts as an AI agent only with two signs, or when the browser says it is automated. Counts only | One sign alone catches people using a keyboard | Yes |
| 79 | A page for AI crawlers is made only by taking things out, never by rewriting. Checked daily and taken down if it no longer matches | That is what keeps it from being cloaking | No |
| 80 | Google's and Bing's crawlers never get the cleaner copy | They judge what people see | No |
| 81 | The assistant suggests one change at a time and a person approves it. An email to someone outside the team needs an approval step | Nothing should happen by surprise | Yes |
| 82 | The extension checks the page in the browser, sends nothing and asks for two permissions | Easier to trust and to get through store review | Yes |
| 83 | Single sign-on is marked blocked | The rules are tested, but no real company sign-in has been possible | n/a |
| 84 | The plugin, theme snippet, Worker and Looker files are downloaded from the app | Customers cannot be sent to a code repository | Yes |
| 85 | Error reports leave from the server only, with emails, keys and share links removed | The browser needs no third-party code, and reports hold no personal data | Yes |
| 86 | Daily jobs run in groups of 5 projects | One job for everyone would pass the 5-minute limit at a few hundred customers | Yes |
| 87 | Legal pages say "Draft" until `LEGAL_APPROVED_ON` is set | A draft must never look approved | Yes |
| 88 | Legal pages for the software live on the app, not WordPress | They change with the software, and the terms must match what checkout shows | Yes |
| 89 | The status page is written from live checks plus a note you type | No extra service to pay for. An outside monitor still watches the app itself | Yes |
| 90 | The database tests also pass as a user with Supabase's limited rights | A full administrator hides permission faults | n/a |
| 91 | The website's checker asks two assistants, drops the revenue estimate and asks for no email | The old figures could not be backed up, and people leave an email to see the full result | Yes |
| 92 | The WordPress branch starts from `claude/think-further-website-at6y5o` | It is the default branch. The `main` branch in the README does not exist. Confirm in WP Pusher | Yes |
| 93 | The free check asks for an email before any result. This replaces 91 | The owner's latest instruction. It overrides an earlier note to show the headline first | Yes |
| 94 | Whoever holds a free check's secret link sees all of it | There is no free account to unlock it with, and the link is only given to the person who asked | Yes |
| 95 | Every trial is a trial of Starter. Growth and Agency are paid from the first day | "It becomes Starter at $10" must be true for everyone | Yes |
| 96 | Moving up a plan during a trial ends the trial and takes payment | One plain rule, and no trial of a bigger plan by the back door | Yes, in Stripe setup |
| 97 | Cancelling is one click in the app, with a button to undo it | Faster than Stripe's page, and it cannot be hidden | Yes |
| 98 | Dollars show first, pounds are one click away | Prices were set in dollars | Yes |
| 99 | An empty marketing box later does not undo an earlier yes. Only the "stop" link does | Leaving a box empty is not an answer | Yes |
| 100 | Emails from people who never became customers are deleted after 12 months, or 24 with consent | Keep personal data no longer than it is useful. For the lawyer to confirm | Yes, in `config/leads.json` |
| 101 | The app sends no marketing itself. Any that is added must pass a consent check | Consent is enforced in code, not by memory | Yes |
| 102 | An address never goes in a link. Sign-up links carry a signed reference | Links end up in logs and browser history | Yes |
| 103 | Bright Data is built as a backup and switched off | See `PROVIDER_TERMS.md` | Yes |
| 104 | The four blocked features say "Coming soon" inside the app too | The trial promises every working feature, so the app must not offer one nobody has proven | Yes, `EARLY_FEATURES` |
| 105 | The brand name the customer typed is never replaced by what we read on their website. What we read becomes another name to look for | They know their own name, and a wrong swap would skew every number | Yes |
