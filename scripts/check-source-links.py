"""Check every source and checklist link in data/examples and write docs/source-link-report.md.

Usage: python3 -I scripts/check-source-links.py data/examples docs/source-link-report.md

Each unique URL is requested once (HEAD, then GET if HEAD isn't allowed), following
redirects. A link is reported if it fails, redirects to a different page, or
couldn't be reached from the checking machine.
"""
import collections, concurrent.futures, datetime, glob, json, os, sys, urllib.error, urllib.parse, urllib.request

root, out = sys.argv[1], sys.argv[2]
UA = "Mozilla/5.0 (compatible; AlugenceLinkCheck/1.0)"
uses = collections.defaultdict(list)
for f in sorted(glob.glob(os.path.join(root, "**", "*.json"), recursive=True)):
    rel = os.path.relpath(f, root)
    data = json.load(open(f))
    def walk(o, where):
        if isinstance(o, dict):
            if "url" in o and "title" in o and isinstance(o["url"], str) and o["url"].startswith("http"):
                uses[o["url"]].append((rel, where, o["title"]))
            for k, v in o.items():
                walk(v, where if k not in ("labels",) else where)
        elif isinstance(o, list):
            for v in o:
                walk(v, where)
    for lab in data.get("labels", []):
        walk(lab, "label %d" % lab["number"])
    rest = {k: v for k, v in data.items() if k not in ("labels", "source")}
    walk(rest, "page")

def fetch(url):
    for method in ("HEAD", "GET"):
        req = urllib.request.Request(url, method=method, headers={"User-Agent": UA, "Accept": "text/html,*/*"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.status, r.geturl(), ""
        except urllib.error.HTTPError as e:
            if method == "HEAD" and e.code in (403, 405, 400, 404, 501):
                continue
            return e.code, e.geturl() if hasattr(e, "geturl") else url, ""
        except Exception as e:
            msg = str(getattr(e, "reason", e))
            if method == "HEAD":
                continue
            return 0, url, msg
    return 0, url, "no response"

def norm(u):
    p = urllib.parse.urlsplit(u)
    return (p.netloc.lower().replace("www.", ""), p.path.rstrip("/"), p.query)

results = {}
with concurrent.futures.ThreadPoolExecutor(8) as ex:
    for url, res in zip(uses, ex.map(fetch, uses)):
        results[url] = res

blocked, broken, moved, ok = [], [], [], []
for url, (status, final, err) in sorted(results.items()):
    if status == 0:
        (blocked if ("403" in err or "Forbidden" in err or "Tunnel" in err or "allowlist" in err) else broken).append((url, status, final, err))
    elif status >= 400:
        broken.append((url, status, final, err))
    elif norm(final) != norm(url) and urllib.parse.urlsplit(url).fragment == "":
        moved.append((url, status, final, err))
    else:
        ok.append(url)

today = datetime.date.today().isoformat()
L = ["# Source link report", "",
     "Checked %s against the original's last check date (13 December 2026). %d unique links in `data/examples` "
     "(sources, evidence and checklist links)." % (today, len(results)), "",
     "| Result | Links |", "|---|---|",
     "| OK | %d |" % len(ok), "| Redirected to a different URL | %d |" % len(moved),
     "| Broken (4xx/5xx or no response) | %d |" % len(broken), "| Not reachable from the checking environment | %d |" % len(blocked), ""]
def table(title, rows, note):
    if not rows:
        L.extend(["## " + title, "", "None.", ""]); return
    L.extend(["## " + title, "", note, "", "| Link | Status | Ends at | Used on |", "|---|---|---|---|"])
    for url, status, final, err in rows:
        where = "; ".join(sorted({"%s (%s)" % (u[0], u[1]) for u in uses[url]}))[:300]
        L.append("| %s | %s | %s | %s |" % (url, status or err or "–", final if final != url else "", where))
    L.append("")
table("Broken", broken, "These need a replacement source. Some sites refuse automated requests (403) even though the page works in a browser: check those by hand.")
table("Redirected", moved, "The link still works but now lands on a different URL. Consider updating to the final URL.")
table("Not checked", blocked, "The checking environment's network couldn't reach these hosts, so they weren't verified.")
open(out, "w").write("\n".join(L) + "\n")
print(len(results), "links:", len(ok), "ok,", len(moved), "moved,", len(broken), "broken,", len(blocked), "unreachable")
