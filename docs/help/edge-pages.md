# Pages for AI crawlers

Some pages are hard for software to read. The words are buried under menus, scripts and pop-ups. We can make a cleaner copy of the same page and serve it to AI crawlers. People always see your normal page.

Fix the problems on your Site page first. A page that is already quick and clear gains little from this.

## The rules it follows

- We only take things out. We never write or change a word.
- A copy is blocked if it holds a word or a price that people cannot see, or if less than 92% of the wording matches.
- Each live copy is checked against its page every day. If they no longer match, we make it again or take it down.
- Google's and Bing's search crawlers are left out, so they see what people see.
- You can take a copy down at any time.

## Set it up on Cloudflare

Your website needs to use Cloudflare.

1. On the Site page, open “Pages for AI crawlers”. Make a preview, compare the two sides and put it live.
2. Press “Make a key” and copy it.
3. In Cloudflare, create a Worker and paste in [our code](/api/downloads/alugence-worker.js).
4. Add two settings to the Worker: `ALUGENCE_API`, the address shown on the page, and `ALUGENCE_KEY`, your key. Save the key as a secret.
5. Add a route for your website, such as `www.example.com/*`.
6. Open the page again after an hour. It should say “Connected”.

If our service is slow or down, the Worker serves your normal page.

## Turn it off

Press “Switch everything off”. Every crawler gets your normal page from its next visit. You can then remove the route in Cloudflare.
