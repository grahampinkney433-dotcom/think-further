# Load test

26 December 2026. 500 workspaces, each with a full Starter plan: 20 questions checked on 5 AI engines, with 28 days of history. Run again with `npm run load-test -- 500 27`.

**Result: passed.** One day's work for 500 customers takes 2.2 hours at a round every 5 minutes, and no round came near the 5-minute limit.

| Step | Result |
| --- | --- |
| Plan the day | 50,000 checks in 0.9 s |
| Send and collect | 26 rounds of up to 2,000 |
| Slowest round | 4.4 s to send, 15.4 s to collect and analyse (limit 300 s) |
| Stored | 50,000 finished, none lost: 110,339 mentions, 156,749 links |
| Judge one batch of 2,000 answers | 30.3 s, none failed |
| With 28 days of history | 1.4 million answers, 5.4 GB |
| Home page, 10 people at once | middle 132 ms, slowest 5% over 197 ms |
| Prompts | middle 115 ms, slowest 5% over 155 ms |
| Sources | middle 347 ms, slowest 5% over 436 ms |
| Answers | middle 68 ms, slowest 5% over 104 ms |
| Platform admin | 1.64 s |

## What it does not show

- The AI vendors were stand-ins that answered at once. Real answers take minutes, so real days will be longer.
- Everything ran on one machine. Supabase and Vercel will add network time to each page.
- 5.4 GB is one month for 500 customers. Plan database storage for up to 36 months of history, and watch it monthly.

## Found and fixed

- Two lookups had no index, and took longer with every row.
- Daily totals were rebuilt after every answer. They are now rebuilt once for every 1,000. 20,000 answers went from about 20 minutes to under one.
- Six daily jobs worked through all customers in one go, which would have passed the time limit. They now run in groups of 5 projects.
- Collecting and judging stop before the time limit and carry on in the next round.
