"""Compose data/examples/hub.json from hub_raw.json plus Alugence adaptations.

Usage: python3 -I finalize_hub.py <hub_raw.json> <out_file>
Source text is kept verbatim except where it names SEOFOMO branding, the newsletter,
or "pink" labels; every adapted string is listed in "adaptations".
"""
import json
import sys

raw = json.load(open(sys.argv[1]))
src = raw["source"]
faq_src = raw["faqs_source"]

ATTR = ("Adapted from SEOFOMO Optimized Pages Examples by Aleyda Solis, licensed CC BY 4.0. "
        "Changes made: redesigned, rebranded, URL assessor added.")


def faq(i, q=None, a_html=None):
    f = faq_src[i]
    return {"q": q or f["q"], "a_html": a_html or f["a_html"], "adapted": bool(q or a_html), "source_q": f["q"]}


AS = '<a href="https://www.aleydasolis.com/en/">Aleyda Solis</a>'
ORIG = '<a href="https://examples.seofomo.co/">SEOFOMO Optimized Pages Examples</a>'
LIC = '<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'

faqs = [
    faq(0, "What are these optimised page examples?",
        "Annotated example pages showing what well-optimized pages look like for SEO, AI search and AI agents. "
        "Each element is labeled with why it matters, how to do it, the official sources behind it and the checks to audit it. "
        "This library is Alugence's redesigned adaptation of " + ORIG + " by " + AS + "."),
    faq(1, "Who's behind these examples?",
        "The original examples were created by " + AS + ", SEO &amp; AI Search Consultant and founder of the SEO and AI search consultancy "
        '<a href="https://www.orainti.com/">Orainti</a>, and published by ORAINTI, S.L. This adaptation (new design, new fictional brands and the URL Assessor) '
        "is by Alugence. Neither is affiliated with or endorsed by Google, Microsoft, OpenAI, Perplexity or any other platform mentioned, "
        "and Alugence's adaptation isn't endorsed by the original author."),
    faq(2, None,
        "No. Calder &amp; Fell, Cairnlight, The Ashdown Review and every price, review, quote and statistic in them are made up to show the format. "
        "Use them as a pattern, not as data."),
    faq(3, None,
        "Yes. They're free to explore and share. The original is licensed under "
        '<a href="https://creativecommons.org/licenses/by/4.0/">Creative Commons Attribution 4.0 (CC BY 4.0)</a>, and so is this adaptation of its content: '
        "you can reuse and adapt it, including for client work, as long as you credit "
        "\"SEOFOMO Optimized Pages Examples by Aleyda Solis\" with a link, and say what you changed."),
    faq(4), faq(5), faq(6), faq(7), faq(8), faq(9),
    faq(10, "How do the examples relate to the SEOFOMO Checklists and the URL Assessor?",
        'The examples show the result; the original <a href="https://checklists.seofomo.co/">SEOFOMO Checklists</a> help you assess and fix your own pages, '
        "and each label links to the matching checks, mostly in the Agentic Findability &amp; Experience Checklist and the AI Search Optimization Checklist. "
        'Alugence\'s <a href="{{assess}}">URL Assessor</a> runs the machine-checkable recommendations against your own URL.'),
    faq(11, None,
        'Please <a href="{{contact}}">get in touch with Alugence</a> about anything in this adaptation. '
        "Corrections and ideas for new sectors or page types are very welcome. For the original examples, contact their author via "
        '<a href="https://hub.seofomo.co/contact/">SEOFOMO</a>.'),
    faq(12, None,
        'Read the <a href="{{insights}}">Alugence insights</a> on AI search, or <a href="{{cta}}">book an AI search audit</a> '
        "to have your own pages reviewed against these recommendations."),
]

hub = {
    "source": src,
    "attribution": {
        "text": ATTR,
        "source_url": "https://examples.seofomo.co/",
        "source_title": "SEOFOMO Optimized Pages Examples",
        "author": "Aleyda Solis",
        "author_url": "https://www.aleydasolis.com/en/",
        "licence_url": "https://creativecommons.org/licenses/by/4.0/",
    },
    "hero": {
        "eyebrow": "Optimised page examples",
        "h1": raw["hero_source"]["h1"],
        "intro": ("Annotated example pages that follow SEO and AI search best practices together, and work for AI agents too. "
                  "Select any numbered marker to see why the element matters, how to do it, where SEO and AI search differ, "
                  "which checks verify it and the official sources behind it."),
    },
    "what_youll_find": {
        "intro": raw["what_youll_find_source"],
        "cards": [
            {"title": "24 annotated pages", "body": "From home to checkout, pricing to case studies, news to how-tos."},
            {"title": "Every element labelled", "body": "Select a marker to see what it is and where it sits on the page."},
            {"title": "SEO, AI search and AI agents",
             "body": "Each label shows which channel it helps: SEO, AI search, AI agents or a mix, how they differ, and why when it's only one."},
            {"title": "Official sources",
             "body": "Links to Google, Bing, OpenAI, Perplexity, W3C and regulator documents, plus the checks to audit your own pages."},
        ],
    },
    "sectors_intro": "Each sector is a complete fictional site. Pick any page to explore it, or start the guided tour from the first page.",
    "comparison": raw["comparison"],
    "how_to_use": raw["how_to_use"],
    "helps": [
        {"id": "SEO", "text": "rankings and rich results in Google and Bing"},
        {"id": "AI search", "text": "being found, cited and described correctly in AI answers"},
        {"id": "AI agents", "text": "completing tasks on your pages"},
    ],
    "helps_note": ("Most help SEO and AI search together; when one helps only some of them, the label says why and links the source."),
    "badges": raw["badges"],
    "faqs": faqs,
    "disclaimer": {
        "fictional": ("Fictional example: brands, prices, reviews and quotes are made up. The stores, products, companies, people, prices, "
                      "reviews and statistics shown are fictional. These are illustrative reference pages for information only: not legal, "
                      "security, accessibility-compliance or financial advice, and they don't guarantee visibility, citation, ranking or traffic."),
        "independence": ("These examples are independent and aren't affiliated with or endorsed by Google, Microsoft, OpenAI, Perplexity, "
                         "the W3C or any other company or organization named. Product and company names are trademarks of their respective owners."),
        "legal": "Not legal advice. This covers EU, UK and US consumer rules as of December 2026. Check the rules for your market with a lawyer.",
        "demo": "The checkout example is a demo that doesn't submit orders or collect payment details.",
        "dates": "Sources were checked on 11 December 2026 (comparison table: 13 December 2026) and the recommendations were last reviewed on 12 December 2026.",
    },
    "adaptations": [
        "Hero intro and how-to step 2: 'pink numbered label' changed to 'numbered marker'.",
        "How-to step 4: adds the Alugence URL Assessor.",
        "FAQs 1, 2, 3, 4, 11, 12, 13: SEOFOMO branding, newsletter and contact references replaced with Alugence equivalents; fictional brand names updated.",
        "SEOFOMO newsletter block, footer and social links removed; replaced by the Alugence CTA and footer.",
        "Fictional brands renamed: SEOFOMO Store -> Calder & Fell, RankyRadar -> Cairnlight, The Ranky Review -> The Ashdown Review.",
        "Original images (including the Ranky mascot) are not reused; mock images are neutral placeholders with the original alt text adapted.",
    ],
}
json.dump(hub, open(sys.argv[2], "w"), ensure_ascii=False, indent=4)
open(sys.argv[2], "a").write("\n")
print("faqs", len(faqs))
