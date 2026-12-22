"""Build hub.json from the extracted hub markup. Usage: python3 -I convert_hub.py <src_dir> <out_file>"""
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])
s = BeautifulSoup((SRC / "hub_body.html").read_text(), "html.parser")


def txt(el):
    return re.sub(r"\s+", " ", el.get_text(" ", strip=True)).replace(" ,", ",").replace(" .", ".").strip()


def links(el):
    return [{"title": txt(a), "url": a["href"]} for a in el.find_all("a", href=True)]


# Comparison table: 14 rows
table = s.find("table")
intro_ps = [txt(p) for p in table.find_parent("div").find_previous_siblings("p")][::-1]
rows = []
for tr in table.find("tbody").find_all("tr") if table.find("tbody") else table.find_all("tr")[1:]:
    cells = tr.find_all(["th", "td"])
    if len(cells) < 4:
        continue
    rows.append({"area": txt(cells[0]), "seo": txt(cells[1]), "ai_search": txt(cells[2]), "sources": links(cells[3])})
note = txt(table.find_parent("div").find_next_sibling("p"))

# Badges
badge_ids = {"Google requirement": ("google-requirement", 3, "square"),
             "Google guidance": ("google-guidance", 2, "circle"),
             "Web standard": ("web-standard", 2, "diamond"),
             "Law or regulation": ("law-regulation", 2, "shield"),
             "Practice": ("practice", 1, "triangle"),
             "Mixed evidence": ("mixed-evidence", 0.5, "half")}
badges = []
for d in s.select(".badges > div"):
    label = txt(d.find("span"))
    desc = txt(d).replace(label, "", 1).strip()
    bid, w, shape = badge_ids[label]
    badges.append({"id": bid, "label": label, "description": desc, "weight": w, "shape": shape})

# How to use (adapted: our markers are not pink; checks point to the original checklists)
how = []
for li in s.select("ol.howto li"):
    t = txt(li.find("b"))
    body = txt(li).replace(t, "", 1).strip()
    how.append({"title": t, "body": body})
how[1]["title"] = "Select the numbered markers"
how[3]["body"] = "Follow the links to the matching checks in the original SEOFOMO Checklists, or run your own URL through the Alugence URL Assessor."

# FAQs (13), captured verbatim then adapted where they refer to SEOFOMO branding/newsletter.
faqs = []
for fq in s.select("details.fq"):
    q = txt(fq.find("summary"))
    a_el = fq.select_one(".fa")
    faqs.append({"q": q, "a": txt(a_el), "a_html": a_el.decode_contents(), "source_q": q})

for f in s.select(".fq"):
    pass

out = {
    "source": {"url": "https://examples.seofomo.co/", "title": "SEOFOMO Optimized Pages Examples",
               "author": "Aleyda Solis", "author_url": "https://www.aleydasolis.com/en/",
               "licence": "CC BY 4.0", "licence_url": "https://creativecommons.org/licenses/by/4.0/",
               "sources_checked": "2026-12-11", "reviewed": "2026-12-12", "extracted": "2026-12-14"},
    "hero_source": {
        "h1": txt(s.find("h1")),
        "intro": txt(s.find("h1").find_next("p").find_next("p")),
    },
    "what_youll_find_source": txt(s.find(string=re.compile("What you'll find here")).find_parent("h2").find_next("p")),
    "comparison": {"title": txt(table.find_previous("h2")), "intro": intro_ps[-4:], "rows": rows, "note": note},
    "how_to_use": how,
    "helps_note": txt(s.find(string=re.compile("Who each recommendation helps")).parent),
    "badges": badges,
    "faqs_source": faqs,
}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=4) + "\n")
print(len(rows), len(badges), len(how), len(faqs))
