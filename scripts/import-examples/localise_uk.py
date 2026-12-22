"""Localise the imported examples to the UK (run after convert.py, before validating).

Usage: python3 -I localise_uk.py data/examples

The original examples are set in Spain: euro prices, Spanish addresses and labels
that cite EU and Spanish consumer law. Alugence is a UK business, so this step:

1. Moves the fictional brands to the UK: pounds, UK addresses, UK time, no Bizum,
   20% VAT. Applied to the mock pages and label text, never to source/check links.
2. Rewrites the six ecommerce labels that cite EU or Spanish consumer law, using
   the Consumer Contracts Regulations 2013 and the Consumer Rights Act 2015 (both
   checked on legislation.gov.uk and GOV.UK on 22 December 2026). Each rewritten
   label carries an "adapted" note that the page shows next to it.

It is idempotent: running it twice gives the same result.
"""
import json
import os
import sys

ROOT = sys.argv[1]

LEG = "https://www.legislation.gov.uk"
SRC = {
    "ccr13": {"title": "UK: Consumer Contracts Regulations 2013, regulation 13 (information before a distance contract)",
              "url": LEG + "/uksi/2013/3134/regulation/13"},
    "ccr14": {"title": "UK: Consumer Contracts Regulations 2013, regulation 14 (\"order with obligation to pay\")",
              "url": LEG + "/uksi/2013/3134/regulation/14"},
    "ccrs2": {"title": "UK: Consumer Contracts Regulations 2013, Schedule 2 (information for distance contracts)",
              "url": LEG + "/uksi/2013/3134/schedule/2"},
    "ccr29": {"title": "UK: Consumer Contracts Regulations 2013, regulations 29 and 30 (right to cancel, 14 days)",
              "url": LEG + "/uksi/2013/3134/regulation/29"},
    "ccr34": {"title": "UK: Consumer Contracts Regulations 2013, regulation 34 (refund within 14 days)",
              "url": LEG + "/uksi/2013/3134/regulation/34"},
    "cra22": {"title": "UK: Consumer Rights Act 2015, section 22 (30-day short-term right to reject)",
              "url": LEG + "/ukpga/2015/15/section/22"},
    "cra23": {"title": "UK: Consumer Rights Act 2015, section 23 (repair or replacement)",
              "url": LEG + "/ukpga/2015/15/section/23"},
    "cra24": {"title": "UK: Consumer Rights Act 2015, section 24 (price reduction or final right to reject)",
              "url": LEG + "/ukpga/2015/15/section/24"},
    "gov_sell": {"title": "GOV.UK: Online and distance selling for businesses",
                 "url": "https://www.gov.uk/online-and-distance-selling-for-businesses"},
    "gov_refund": {"title": "GOV.UK: Accepting returns and giving refunds",
                   "url": "https://www.gov.uk/accepting-returns-and-giving-refunds"},
    "g_merchant": {"title": "Google: Merchant listing structured data",
                   "url": "https://developers.google.com/search/docs/appearance/structured-data/merchant-listing"},
    "g_return": {"title": "Google: Merchant return policy structured data",
                 "url": "https://developers.google.com/search/docs/appearance/structured-data/return-policy"},
    "wcag": {"title": "W3C: WCAG 2.2", "url": "https://www.w3.org/TR/WCAG22/"},
}
NOTE = "Adapted for UK law by Alugence. The original cites EU and Spanish consumer law."

# Ordered literal replacements. Longer, specific strings first; the euro sign last.
COMMON_LATE = [("Prices in EUR", "Prices in GBP"), ("prices in EUR", "prices in GBP"),
               ('"priceCurrency": "EUR"', '"priceCurrency": "GBP"'), ("€", "£")]

ECOMMERCE = [
    # Company, addresses, people
    ("Calder & Fell S.L. (fictional)", "Calder & Fell Ltd (fictional)"),
    ("C/ Example 1, 28000 Madrid, Spain", "1 Example Street, Kendal, United Kingdom"),
    ("C/ Example 1, 28010 Madrid", "1 Example Street, Kendal"),
    ("designed in Madrid and made in Portugal", "designed in Kendal and made in Portugal"),
    ("2023, Madrid", "2023, Kendal"),
    ("Delivery to 28010 Madrid:", "Delivery to LA9, Kendal:"),
    ("Marta G. · Madrid ·", "Marta G. · Leeds ·"),
    # Delivery promises
    ("1–3 days in Spain, 2–5 in the EU", "1–3 days in the UK, 3–6 to Ireland and Europe"),
    ("Across the EU, plus the UK, Switzerland and Norway. Free delivery in Spain over €60.",
     "Across the UK, plus Ireland, the EU, Switzerland and Norway. Free UK delivery over £60."),
    ("Delivery in Spain €3.90, free over €60", "UK delivery £3.90, free over £60"),
    # Checkout
    ('value="28010"', 'value="LA9 4AA"'),
    ('value="Calle Ejemplo"', 'value="Example Road"'),
    ("Apple Pay, Google Pay or Bizum.", "Apple Pay or Google Pay."),
    ("+34 900 000 000 (fictional), Mon–Fri 9:00–18:00 CET", "0800 000 0000 (fictional), Mon–Fri 9:00–18:00 UK time"),
    ('VAT (21%, included) <b id="xm-co-vat">€10.92</b>', 'VAT (20%, included) <b id="xm-co-vat">£10.48</b>'),
    # Delivery and returns page
    ("by post or at a pickup point in Spain, Portugal, France and Germany.", "by post or at a pickup point anywhere in the UK."),
    ("Returning from outside Spain, Portugal, France or Germany?", "Returning from outside the UK?"),
    ('<tr><td>Spain</td><td>1–3 days · €3.90</td><td>Next day · €6.90</td><td>€60</td></tr>'
     '<tr><td>Portugal, France</td><td>2–4 days · €4.90</td><td>1–2 days · €9.90</td><td>€80</td></tr>'
     '<tr><td>Germany</td><td>3–5 days · €5.90</td><td>2 days · €11.90</td><td>€80</td></tr>'
     '<tr><td>Rest of the EU</td><td>4–7 days · €7.90</td><td>Not available</td><td>€100</td></tr>',
     '<tr><td>UK mainland</td><td>1–3 days · £3.90</td><td>Next day · £6.90</td><td>£60</td></tr>'
     '<tr><td>Highlands, islands and Northern Ireland</td><td>2–4 days · £4.90</td><td>1–2 days · £9.90</td><td>£80</td></tr>'
     '<tr><td>Ireland</td><td>3–5 days · £5.90</td><td>2 days · £11.90</td><td>£80</td></tr>'
     '<tr><td>Rest of Europe</td><td>4–7 days · £7.90</td><td>Not available</td><td>£100</td></tr>'),
    ("orders placed before 14:00 CET Monday to Friday", "orders placed before 14:00 UK time Monday to Friday"),
    ("Live chat Mon–Fri 9:00–18:00 CET", "Live chat Mon–Fri 9:00–18:00 UK time"),
    ('<b>14-day right of withdrawal:</b> you can cancel an online purchase within 14 days of delivery without giving a reason.',
     '<b>14-day right to cancel:</b> you can cancel an online purchase within 14 days of delivery without giving a reason, '
     'then you have 14 more days to send it back. We refund you, including standard delivery, within 14 days of getting it back.'),
    ("<b>Faulty or not as described:</b> the law gives you rights for 3 years from delivery. See below.",
     "<b>Faulty or not as described:</b> the law gives you 30 days to reject it for a full refund, then a right to a repair or replacement. See below."),
    ("<b>Faulty or not as described:</b> tell us within 3 years of delivery. You can ask for a free repair or replacement; "
     "if that isn't possible or doesn't fix the problem, you can ask for a price reduction or a refund.",
     "<b>Faulty or not as described:</b> within 30 days of delivery you can reject it for a full refund. After that you can ask "
     "for a free repair or replacement; if that isn't possible or doesn't fix the problem, you can ask for a price reduction or a refund. "
     "Faults that show up within 6 months are presumed to have been there at delivery, and you can claim for up to 6 years (5 in Scotland)."),
    ('<p class="xm-q">Do you ship outside the EU?</p><p class="xm-a">To the UK, Switzerland and Norway,',
     '<p class="xm-q">Do you ship outside the UK?</p><p class="xm-a">To Ireland, the EU, Switzerland and Norway,'),
    # Label text
    ("This example uses Spanish law; check the rules for each market you sell in.",
     "This example uses UK law; check the rules for each market you sell in."),
]

PUBLISHER = [
    ("Ashdown Media S.L. (fictional)", "Ashdown Media Ltd (fictional)"),
    ("C/ Example 2, 08000 Barcelona", "2 Example Lane, Manchester"),
    ("Textile engineer · Barcelona", "Textile engineer · Manchester"),
    ("our wash lab in Barcelona", "our wash lab in Manchester"),
    ("Published 10 Dec 2026, 09:14 CET · Updated 10 Dec 2026, 16:40 CET",
     "Published 10 Dec 2026, 09:14 GMT · Updated 10 Dec 2026, 16:40 GMT"),
    ("Update 16:40 CET:", "Update 16:40 GMT:"),
    ("Update 12:05 CET:", "Update 12:05 GMT:"),
    ("consumer affairs reporter, Madrid", "consumer affairs reporter, London"),
    ("Reporting by Jon Arrieta in Madrid", "Reporting by Jon Arrieta in London"),
    ("rain jackets sold in Spain and Portugal", "rain jackets sold in the UK and Ireland"),
    (">Spain, Portugal<", ">UK, Ireland<"),
    ("Under EU consumer law a recall", "Under UK consumer law a recall"),
    ("Clothing recalls in the EU are", "Clothing recalls in the UK and EU are"),
]

SAAS = [("UK and EU data hosting", "EU data hosting"), ("EU data hosting", "UK and EU data hosting")]

SKIP_KEYS = {"sources", "checks", "source", "url"}


def replace_all(text, pairs):
    for old, new in pairs:
        text = text.replace(old, new)
    return text


def walk(obj, pairs, key=None):
    if key in SKIP_KEYS:
        return obj
    if isinstance(obj, dict):
        return {k: walk(v, pairs, k) for k, v in obj.items()}
    if isinstance(obj, list):
        return [walk(v, pairs, key) for v in obj]
    if isinstance(obj, str):
        return replace_all(obj, pairs)
    return obj


def s(*keys):
    return [dict(SRC[k]) for k in keys]


LABELS = {
    ("ecommerce", "checkout-page", 4): {
        "sources": s("ccrs2", "g_merchant"),
    },
    ("ecommerce", "checkout-page", 6): {
        "why": "UK consumer law requires the total price, including taxes and delivery costs, to be given before the order is placed.",
        "evidence": [
            {"badge": "law-regulation",
             "text": "UK: give the total price including taxes, and any delivery costs, before the consumer is bound by the order (Consumer Contracts Regulations 2013, regulation 13 and Schedule 2).",
             "sources": s("ccr13", "ccrs2", "gov_sell")},
            {"badge": "practice",
             "text": "Rechecking price and stock just before payment avoids surprises for people and agents.",
             "sources": []},
        ],
        "sources": s("ccr13", "ccrs2", "gov_sell"),
    },
    ("ecommerce", "checkout-page", 7): {
        "evidence": [
            {"badge": "law-regulation",
             "text": "UK: give the main terms before the order, including how and when the customer can cancel (Consumer Contracts Regulations 2013, Schedule 2).",
             "sources": s("ccrs2", "gov_sell")},
            {"badge": "google-guidance",
             "text": "Use the same return policy in Merchant Center and markup.",
             "sources": s("g_return")},
        ],
        "sources": s("ccrs2", "gov_sell", "g_return"),
    },
    ("ecommerce", "checkout-page", 8): {
        "why": "An unambiguous final button reduces mistakes and makes approval explicit. In the UK, the order button must make clear that placing the order means an obligation to pay.",
        "evidence": [
            {"badge": "law-regulation",
             "text": "UK: label the order button \"order with obligation to pay\" or with similarly clear wording, such as \"Pay now\" (Consumer Contracts Regulations 2013, regulation 14).",
             "sources": s("ccr14", "gov_sell")},
            {"badge": "web-standard",
             "text": "A single, clearly labelled button is easier to use with assistive technology.",
             "sources": s("wcag")},
            {"badge": "practice",
             "text": "Stating the amount on the button reduces mistakes.",
             "sources": []},
        ],
        "sources": s("ccr14", "gov_sell", "wcag"),
    },
    ("ecommerce", "delivery-and-returns", 6): {
        "how": "Show the 14-day right to cancel and the rights for faulty goods separately from your voluntary policy, and say which conditions (like \"unworn with tags\") apply only to your own policy. This example uses UK law; check the rules for each market you sell in.",
        "evidence": [
            {"badge": "law-regulation",
             "text": "UK: online shoppers can cancel within 14 days of delivery without giving a reason, then have 14 more days to send the goods back; refund them within 14 days of getting the goods back, including standard delivery (Consumer Contracts Regulations 2013, regulations 29 to 34). Your voluntary policy can add to this, not reduce it.",
             "sources": s("ccr29", "ccr34", "gov_refund")},
            {"badge": "practice",
             "text": "Showing legal rights and your own policy separately avoids mixing up their conditions.",
             "sources": []},
        ],
        "sources": s("ccr29", "ccr34", "gov_refund"),
    },
    ("ecommerce", "delivery-and-returns", 7): {
        "why": "Answers common post-purchase questions, and UK law gives customers 30 days to reject faulty goods for a full refund, then a right to a repair or replacement.",
        "how": "Explain the legal remedies for faulty goods (a full refund within 30 days, then repair or replacement, then a price reduction or a final right to reject) separately from exchanges under your own policy. Don't promise an automatic refund for every fault, and don't state a shorter period than the law.",
        "evidence": [
            {"badge": "law-regulation",
             "text": "UK: a 30-day short-term right to reject, then repair or replacement, then a price reduction or final right to reject (Consumer Rights Act 2015, sections 22 to 24). Faults that show up within 6 months are presumed to have been there at delivery, and customers can claim for up to 6 years (5 in Scotland).",
             "sources": s("cra22", "cra23", "cra24", "gov_refund")},
            {"badge": "practice",
             "text": "Exchanges for a different size are your own policy, so describe them separately.",
             "sources": []},
        ],
        "sources": s("cra22", "cra23", "cra24", "gov_refund"),
    },
}

SECTOR_PAIRS = {"ecommerce": ECOMMERCE, "publisher": PUBLISHER, "saas": SAAS}

done = 0
for sector, pairs in SECTOR_PAIRS.items():
    folder = os.path.join(ROOT, sector)
    for name in sorted(os.listdir(folder)):
        if not name.endswith(".json"):
            continue
        path = os.path.join(folder, name)
        page = json.load(open(path))
        page = walk(page, pairs + COMMON_LATE)
        slug = name[:-5]
        for label in page["labels"]:
            patch = LABELS.get((sector, slug, label["number"]))
            if patch:
                label.update(patch)
                label["adapted"] = NOTE
                done += 1
        with open(path, "w") as fh:
            json.dump(page, fh, ensure_ascii=False, indent=1)
            fh.write("\n")

# Record the change in the hub's list of adaptations.
hub_path = os.path.join(ROOT, "hub.json")
hub = json.load(open(hub_path))
line = ("Localised to the UK: prices in pounds, UK addresses and times; the six ecommerce labels that cited EU "
        "or Spanish consumer law now cite the Consumer Contracts Regulations 2013 and the Consumer Rights Act 2015.")
if line not in hub["adaptations"]:
    hub["adaptations"].append(line)
with open(hub_path, "w") as fh:
    json.dump(hub, fh, ensure_ascii=False, indent=1)
    fh.write("\n")
print("labels adapted", done)
