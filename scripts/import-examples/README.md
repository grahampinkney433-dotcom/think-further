# Re-importing the source examples

The JSON in `data/examples/` was generated from SEOFOMO Optimized Pages Examples
(https://examples.seofomo.co/, by Aleyda Solis, CC BY 4.0) on 14 December 2026.

The source site embeds its data as a JSON literal (`const DATA=…`, `SITES`, `ROUTES`)
and server-renders each mock page. The import never executes source scripts:
it parses the literals with a JSON decoder and the mock markup with BeautifulSoup.

1. Download `/` and every page route into a scratch folder (`hub.html`, `pages/{key}.html`).
2. Save the JSON literals as `DATA.json`, `SITES.json`, `ROUTES.json`, each page's
   `<section class="view">` as `pages/{key}.view.html`, and the hub body (scripts stripped) as `hub_body.html`.
3. `python3 -I convert.py <scratch> data/examples` — 24 page files + `index.json`
   (rebranding map, mock sanitising, pin → `{{pin:N}}` tokens, landmarks/headings neutralised).
4. `python3 -I convert_hub.py <scratch> <scratch>/hub_raw.json`, then
   `python3 -I finalize_hub.py <scratch>/hub_raw.json data/examples/hub.json`.
5. `python3 -I localise_uk.py data/examples` — UK localisation (pounds, UK addresses, and the six
   ecommerce legal labels rewritten for UK law; each carries an `adapted` note).
6. `php scripts/validate-examples.php`.

Re-importing overwrites `assessable` / `check_id`; re-apply them with
`php scripts/map-checks.php` afterwards.
