# Alugence edge pages: Cloudflare Worker

Gives AI crawlers a cleaner copy of a page you have approved: the same words, without menus, scripts and pop-ups. People always see your normal page.

## Set it up

1. In Alugence, open **Site**, then **Pages for AI crawlers**. Make a preview of a page and press **Put live**. Make a key.
2. In Cloudflare, go to **Workers & Pages**, create a Worker, and paste in `worker.js`.
3. In the Worker's settings, add a secret called `ALUGENCE_KEY` (your key) and a text variable called `ALUGENCE_API` with the address shown in Alugence.
4. Add a route for your site, such as `www.yourshop.co.uk/*`.
5. Test it: `curl -A "GPTBot" -I https://www.yourshop.co.uk/your-page` should show an `x-alugence-version` header. Without `-A "GPTBot"` it should not.

## What keeps it honest

- The copy is made only by taking things out of your page. Nothing is written or changed.
- A check blocks any copy that has a word or a figure people cannot see on the page, or that leaves out a price.
- Every live copy is compared with its page once a day. If the page has changed, a new copy is made. If that fails the check, the copy comes down.
- Google and Bing's search crawlers are not in the list, so they see exactly what people see.

## Turn it off

Press **Switch off** in Alugence (it takes up to five minutes), or remove the route in Cloudflare (at once).
