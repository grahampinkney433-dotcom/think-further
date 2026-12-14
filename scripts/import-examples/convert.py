"""Convert extracted SEOFOMO examples data into Alugence JSON files.

Usage: python3 -I convert.py <src_dir> <out_dir>
Reads DATA.json, SITES.json, ROUTES.json, pages/*.view.html, pages/*.html, hub_body.html.
Never executes source content.
"""
import json
import re
import sys
from pathlib import Path

from bs4 import BeautifulSoup, NavigableString, Tag

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])

SOURCE_BASE = "https://examples.seofomo.co"
CHECKED = "2026-12-13"

SECTOR_BRANDS = {
    "ecommerce": {"name": "Calder & Fell", "domain": "calderandfell.example",
                  "what": "an online shop selling the Fellside Hoodie"},
    "saas": {"name": "Cairnlight", "domain": "cairnlight.example",
             "what": "a software tool that tracks AI search visibility"},
    "publisher": {"name": "The Ashdown Review", "domain": "ashdownreview.example",
                  "what": "a magazine with tested, expert advice"},
}

# Ordered: longest / most specific first. Applied to labels, mock HTML and hub text.
REPLACEMENTS = [
    ("https://store.seofomo.co", "https://calderandfell.example"),
    ("store.seofomo.co", "calderandfell.example"),
    ("<b>SEOFOMO</b> Store", "<b>Calder</b> &amp; Fell"),
    ("SEOFOMO Store", "Calder & Fell"),
    ("SEOFOMO Blue", "Tarn Blue"),
    ("seofomo-blue", "tarn-blue"),
    ("Stop the FOMO", "Head for the hills"),
    ("<b>Ranky</b>Radar", "<b>Cairn</b>light"),
    ("RankyRadar", "Cairnlight"),
    ("rankyradar", "cairnlight"),
    ("The <b>Ranky</b> Review", "The <b>Ashdown</b> Review"),
    ("The Ranky Review", "The Ashdown Review"),
    ("Ranky Review", "Ashdown Review"),
    ("rankyreview", "ashdownreview"),
    ("Ranky Media", "Ashdown Media"),
    ("Ranky mascot", "fell-top logo"),
    ("Ranky hoodies", "Fellside hoodies"),
    ("ranky-hoodie", "fellside-hoodie"),
    ("RNK-", "FSD-"),
    ("Ranky", "Fellside"),
    ("ranky", "fellside"),
    ("for SEOs", "for SEOs"),
    ("SEOFOMO", "Calder & Fell"),
]

BADGES = {
    "Google requirement": "google-requirement",
    "Google guidance": "google-guidance",
    "Web standard": "web-standard",
    "Law or regulation": "law-regulation",
    "Practice": "practice",
    "Mixed evidence": "mixed-evidence",
}

PAGE_SLUGS = {}  # key -> url slug, from ROUTES


def rb(text):
    if text is None:
        return None
    for a, b in REPLACEMENTS:
        text = text.replace(a, b)
    return text


def pairs(lst):
    return [{"title": rb(t), "url": u} for t, u in lst]


# ---------------------------------------------------------------- mock HTML
LANDMARKS = {"header", "footer", "nav", "aside", "main", "article", "section", "form"}
HEADINGS = {"h1", "h2", "h3", "h4", "h5", "h6"}
KEEP_ATTRS = {"class", "id", "href", "src", "width", "height", "alt", "loading", "type", "value",
              "checked", "readonly", "colspan", "rowspan", "scope", "datetime", "open",
              "aria-hidden", "aria-current", "aria-invalid", "aria-describedby", "aria-pressed",
              "aria-disabled", "lang", "hreflang", "rel", "name", "for", "placeholder", "style",
              "data-autocomplete"}


def convert_view(key, html, short_labels):
    soup = BeautifulSoup(html, "html.parser")
    view = soup.find("section", class_="view")

    # Pins -> placeholder tokens; remember short labels.
    for pin in view.select("button.pin"):
        n = int(pin["data-n"])
        span = pin.find("span")
        short_labels[n] = rb(span.get_text(strip=True)) if span else ""
        pin.replace_with(NavigableString("{{pin:%d}}" % n))

    url_bar = view.select_one(".bbar .url")
    url_text = url_bar.select_one(".utext").get_text(strip=True)
    url_pins = re.findall(r"\{\{pin:(\d+)\}\}", url_bar.get_text())

    store = view.select_one(".store")
    for img in store.find_all("img"):
        src = img.get("src", "")
        if "ranky-print" in src:
            img.decompose()
            continue
        img["src"] = "{{ph}}"
    for el in store.find_all(True):
        # data-go links -> internal example routes; other links become inert text
        if el.name == "a":
            go = el.get("data-go")
            href = el.get("href", "")
            if go:
                el["href"] = "{{go:%s}}" % go
            elif href.startswith("#") and len(href) > 1 and href not in ("#x", "#c"):
                el["href"] = "#xm-" + href[1:]
            else:
                el.name = "span"
                el["class"] = (el.get("class") or []) + ["a"]
                el.attrs.pop("href", None)
        elif el.name == "button":
            el.name = "span"
            el["class"] = (el.get("class") or []) + ["btn-like"]
        elif el.name in HEADINGS:
            el["class"] = (el.get("class") or []) + ["hd", "hd-" + el.name]
            el.name = "p" if el.parent and el.parent.name != "summary" else "span"
        elif el.name in LANDMARKS:
            el["class"] = (el.get("class") or []) + ["lm-" + el.name]
            el.name = "div"
        elif el.name in ("input", "select", "textarea"):
            el["tabindex"] = "-1"
            el["disabled"] = ""
        # attributes
        for attr in list(el.attrs):
            if attr in ("tabindex", "disabled"):
                continue
            if attr not in KEEP_ATTRS:
                del el.attrs[attr]
        if "style" in el.attrs:
            m = re.match(r"^\s*--c:\s*(#[0-9a-fA-F]{3,8})\s*;?\s*$", el["style"])
            if m:
                el["style"] = "--c:%s" % m.group(1)
            else:
                del el.attrs["style"]
        if "class" in el.attrs:
            cls = el["class"] if isinstance(el["class"], list) else el["class"].split()
            el["class"] = ["xm-" + c for c in cls]
        if "id" in el.attrs:
            el["id"] = "xm-" + el["id"]
        if "aria-describedby" in el.attrs:
            el["aria-describedby"] = " ".join("xm-" + x for x in el["aria-describedby"].split())
        if el.name == "label" and "for" in el.attrs:
            el["for"] = "xm-" + el["for"]

    blocks = []
    used = {}
    for child in store.children:
        if isinstance(child, NavigableString):
            if child.strip():
                raise SystemExit("stray text in %s: %r" % (key, child[:60]))
            continue
        classes = child.get("class") or []
        base = classes[0][3:] if classes else child.name
        if "xm-pagelevel" in classes:
            bid = "page-wide"
            btype = "page-wide"
        else:
            bid = re.sub(r"[^a-z0-9]+", "-", base.lower()).strip("-") or "block"
            btype = bid
        used[bid] = used.get(bid, 0) + 1
        if used[bid] > 1:
            bid = "%s-%d" % (bid, used[bid])
        inner = str(child)
        inner = rb(inner)
        pins = [int(x) for x in re.findall(r"\{\{pin:(\d+)\}\}", inner)]
        if btype == "page-wide":
            html_out = ""
        else:
            html_out = inner
        blocks.append({"id": bid, "type": btype, "pins": pins, "html": html_out})

    # Example markup panels (visible code, never live JSON-LD)
    markup = []
    for b in blocks:
        for m in re.finditer(r'<summary>(.*?)</summary>\s*<pre><code[^>]*>(.*?)</code></pre>', b["html"], re.S):
            label = BeautifulSoup(m.group(1), "html.parser").get_text(" ", strip=True)
            code = BeautifulSoup(m.group(2), "html.parser").get_text()
            markup.append({"label": label, "lang": "json" if code.strip().startswith("{") else "html", "code": code, "block": b["id"]})

    url_block = {"id": "url-bar", "type": "url-bar", "pins": [int(x) for x in url_pins],
                 "html": "", "url": rb(url_text)}
    return [url_block] + blocks, rb(url_text), markup


def anchor_for(n, blocks):
    for b in blocks:
        if n in b["pins"]:
            return b["id"]
    return None


# ---------------------------------------------------------------- pages
DATA = json.loads((SRC / "DATA.json").read_text())
SITES = json.loads((SRC / "SITES.json").read_text())
ROUTES = json.loads((SRC / "ROUTES.json").read_text())

order = 0
index = {"sectors": []}
for site in SITES:
    sid = site["id"]
    sector_entry = {"id": sid, "name": site["name"], "brand": SECTOR_BRANDS[sid]["name"],
                    "domain": SECTOR_BRANDS[sid]["domain"], "what": SECTOR_BRANDS[sid]["what"],
                    "source_brand": site["brand"], "pages": []}
    for p in site["pages"]:
        key = sid + "-" + p["id"]
        order += 1
        route = ROUTES[key]  # e.g. /ecommerce/product-page/
        slug = route.strip("/").split("/")[-1]
        raw = (SRC / "pages" / (key + ".html")).read_text()
        view = (SRC / "pages" / (key + ".view.html")).read_text()
        title_m = re.search(r"<title>(.*?)</title>", raw, re.S)
        desc_m = re.search(r'<meta name="description" content="([^"]*)"', raw)
        short = {}
        blocks, mock_url, markup = convert_view(key, view, short)
        labels = []
        for a in DATA[key]:
            n = a["n"]
            anchor = anchor_for(n, blocks)
            seo_vs_ai = None
            if a.get("diff"):
                seo_vs_ai = {"kind": "differ", "title": "SEO vs AI search",
                             "seo": rb(a["diff"]["seo"]), "ai": rb(a["diff"]["ai"]),
                             "sources": pairs(a["diff"].get("src", []))}
            scope = None
            if a.get("sc"):
                scope = {"title": rb(a["sc"]["title"]), "text": rb(a["sc"]["text"]),
                         "sources": pairs(a["sc"].get("src", []))}
            labels.append({
                "id": "%s-%02d" % (key, n),
                "number": n,
                "element": rb(a["t"]),
                "short": short.get(n, ""),
                "anchor": anchor,
                "why": rb(a["why"]),
                "how": rb(a["how"]),
                "helps": a.get("tags", []),
                "seo_vs_ai": seo_vs_ai,
                "scope": scope,
                "evidence": [{"badge": BADGES[e["b"]], "text": rb(e["t"]), "sources": pairs(e.get("src", []))}
                             for e in a.get("ev", [])],
                "try_it": rb(a.get("tr") or "") or None,
                "checks": pairs(a.get("links", [])),
                "badge": BADGES[a["basis"]],
                "legal": a["basis"] == "Law or regulation" or any(e["b"] == "Law or regulation" for e in a.get("ev", [])),
                "sources": pairs(a.get("src", [])),
                "assessable": False,
                "check_id": None,
            })
        doc = {
            "key": key,
            "sector": sid,
            "slug": slug,
            "order": order,
            "page_type": p["id"],
            "title": p["name"],
            "summary": rb(p["d"]),
            "label_count": len(labels),
            "source": {"url": SOURCE_BASE + route, "title": (title_m.group(1).strip() if title_m else ""),
                       "description": (desc_m.group(1) if desc_m else ""), "checked": CHECKED},
            "brand": SECTOR_BRANDS[sid],
            "mock": {"url": mock_url, "blocks": blocks},
            "example_markup": markup,
            "labels": labels,
        }
        out = OUT / sid / (slug + ".json")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n")
        sector_entry["pages"].append({"key": key, "slug": slug, "page_type": p["id"], "title": p["name"],
                                      "summary": rb(p["d"]), "labels": len(labels)})
    index["sectors"].append(sector_entry)

(OUT / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n")
print("pages", order)
