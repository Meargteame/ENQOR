#!/usr/bin/env python3
"""
Builds the company lists behind /crm/find from Overture Maps Places (open data, see data/hvac/README.md).

  pip install duckdb
  python3 scripts/build-company-list.py --release 2026-12-16.0                        heating and cooling, to data/hvac
  python3 scripts/build-company-list.py --kind plumbers --place TX --file list.json.gz  any other list, to one file

The second form is what "Add a list" in the CRM starts (.github/workflows/company-list.yml). Kinds are in
src/lib/sales/kinds.json; --kind word --word "dog groomer" looks for any other type of business.

Keeps US companies that are open and have a phone or a website. Never keeps a street address (small
firms are often run from home), or a personal-looking email.
"""
import argparse, gzip, json, os, re, statistics, sys, urllib.request
from collections import Counter
from datetime import date

SOURCE = "s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*"
STATES = set("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split())
CATEGORY = r"hvac|air_condition|(^|_)heating|furnace"
# A maker's shop, a car garage or a parts counter can have "HVAC" in its name too.
OTHER_TRADE = r"supplier|supply|store|shopping|automotive|rental|wholesal|manufactur"
# Sears, Trane, United Rentals…: the same name or website this many times is a national chain, not a local owner.
CHAIN = 20
NAME = r"\bhvac\b|heating.*(cooling|\bair\b|\ba/?c\b)|(cooling|\bair\b|\ba/?c\b).*heating|air condition|\ba/?c repair\b|heating (and|&|\+) (ventilat|refrig)|furnace (repair|service)"
# Shops and schools for the trade, not companies that answer homeowners' calls.
NOT_A_CONTRACTOR = re.compile(r"\b(supply|supplies|wholesale|distribut\w*|parts|school|institute|academy|college|union|manufactur\w*|association)\b", re.I)
FREEMAIL = re.compile(r"@(gmail|googlemail|yahoo|ymail|outlook|hotmail|live|msn|aol|icloud|me|mac|comcast|att|sbcglobal|bellsouth|verizon|cox|charter|earthlink|proton|protonmail)\.", re.I)
TRADE = re.compile(r"hvac|heat|cool|air|refrig|mechanic|furnace|comfort|climate|service|office|info|plumb|temp", re.I)
JUNK_MAIL = re.compile(r"^(no-?reply|donotreply|privacy|abuse|webmaster|postmaster|example|user|name|email|test)@|@(example|domain|sentry|wix)", re.I)


KINDS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "lib", "sales", "kinds.json")
# Biggest list the app takes. More than this is a whole industry, not a list to work through.
MAX_LIST = 100_000


def city_key(s):
    s = re.sub(r"[^a-z0-9]+", " ", re.sub(r"[.'’]", "", s.lower())).strip()
    return re.sub(r"^mt ", "mount ", re.sub(r"^ft ", "fort ", re.sub(r"^st ", "saint ", s)))


def phone(values):
    for v in values or []:
        d = re.sub(r"\D", "", v or "")
        d = d[1:] if len(d) == 11 and d[0] == "1" else d
        if re.fullmatch(r"[2-9]\d{2}[2-9]\d{6}", d):
            return f"({d[:3]}) {d[3:6]}-{d[6:]}"
    return ""


def email(values, name, website, trade=TRADE):
    """Their own domain, or a free mailbox that names the business. joe.smith@gmail.com is left out."""
    host = re.sub(r"^https?://(www\.)?", "", website or "").split("/")[0].lower()
    words = [w for w in re.findall(r"[a-z]{4,}", name.lower())]
    good = []
    for v in values or []:
        e = (v or "").strip().lower()
        if not re.fullmatch(r"[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}", e) or JUNK_MAIL.search(e):
            continue
        local, domain = e.split("@")
        if host and (domain == host or host.endswith("." + domain)):
            good.append((0, e))
        elif FREEMAIL.search(e):
            # One word of the name isn't enough: it's often the owner's surname.
            if trade.search(local) or sum(w in local for w in words) >= 2:
                good.append((2, e))
        elif trade.search(domain) or any(w in domain for w in words):
            good.append((1, e))
    return min(good)[1] if good else ""


def website(values):
    for v in values or []:
        v = (v or "").strip()
        if re.match(r"https?://[^/\s]+\.[a-z]{2,}", v, re.I) and not re.search(r"://([\w-]+\.)*(facebook|instagram|yelp|google|linkedin|angi|homeadvisor|yellowpages|mapquest|nextdoor)\.", v, re.I):
            return re.sub(r"[?#].*$", "", v)[:200]
    return ""


def social(values, host):
    for v in values or []:
        m = re.match(rf"https?://(?:www\.|m\.)?{host}\.com/([\w.\-/%]+)", v or "", re.I)
        if m:
            return f"https://www.{host}.com/{m.group(1)}"
    return ""


def row(r, trade=TRADE, contractors=True):
    """(id, name, city, region, zip, lat, lon, phones, websites, emails, socials) -> (state, directory row) or None"""
    pid, name, city, region, zipc, lat, lon, phones, sites, emails, socials = r
    state = (region or "").upper().removeprefix("US-")
    name = re.sub(r"\s+", " ", name or "").strip()
    if state not in STATES or not name or lat is None or (contractors and NOT_A_CONTRACTOR.search(name)):
        return None
    tel, site = phone(phones), website(sites)
    if not tel and not site:
        return None
    city = re.sub(r"\s+", " ", city or "").strip()
    city = city.title() if city.isupper() or city.islower() else city
    return state, [pid, name[:120], city[:60], (zipc or "")[:5], round(lat, 3), round(lon, 3), tel, site, email(emails, name, site, trade), social(socials, "facebook"), social(socials, "instagram")]


HVAC_ONLY = f"""(regexp_matches(coalesce(taxonomy.primary, ''), '{CATEGORY}') OR regexp_matches(coalesce(basic_category, ''), '{CATEGORY}')
           OR regexp_matches(lower(names.primary), '{NAME}'))
      AND NOT regexp_matches(coalesce(taxonomy.primary, ''), '{OTHER_TRADE}')"""


def kind_only(k):
    """The part of the query that picks one kind of business. Everything in it comes from kinds.json."""
    cats = ", ".join(f"'{c}'" for c in k["categories"])
    is_cat = f"coalesce(taxonomy.primary, '') IN ({cats})"
    if not k["name"]:
        return is_cat
    # Named for the trade but filed as something vague counts; a shop or a supplier doesn't.
    return f"({is_cat} OR (regexp_matches(lower(names.primary), '{k['name']}') AND NOT regexp_matches(coalesce(taxonomy.primary, ''), '{OTHER_TRADE}')))"


def word_stems(word):
    """'Dog groomers' -> ['dog', 'groom'], so "Paws Dog Grooming" counts too."""
    w = re.sub(r"\s+", " ", word.strip().lower())
    if not re.fullmatch(r"[a-z][a-z &-]{2,39}", w):
        sys.exit("--word takes 3 to 40 letters")
    stems = [p for p in re.split(r"[^a-z]+", w) if p and p not in ("and", "the", "of")]
    stems = [re.sub(r"(?<=[a-z]{4})(ers?|ings?)$", "", re.sub(r"(?<=[^su])s$", "", p) if len(p) > 4 else p) for p in stems]
    return stems or sys.exit("--word needs a word")


def word_only(word):
    """A business type that isn't in kinds.json: every word has to start a word in the name, or in Overture's category."""
    in_all = lambda text: " AND ".join(f"regexp_matches({text}, '(^|[^a-z]){w}')" for w in word_stems(word))
    return f"""(({in_all("lower(names.primary)")}) OR ({in_all("coalesce(taxonomy.primary, '') || '_' || coalesce(basic_category, '')")}))"""


def query(source, only=HVAC_ONLY):
    return f"""
    SELECT id, names.primary, addresses[1].locality, addresses[1].region, addresses[1].postcode,
           (bbox.ymin + bbox.ymax) / 2, (bbox.xmin + bbox.xmax) / 2, phones, websites, emails, socials
    FROM read_parquet('{source}', hive_partitioning = false)
    WHERE bbox.xmin BETWEEN -180 AND -66 AND bbox.ymin BETWEEN 18 AND 72
      AND addresses[1].country = 'US'
      AND coalesce(operating_status, 'open') = 'open' AND coalesce(confidence, 0.5) >= 0.4
      AND {only}
    ORDER BY confidence DESC NULLS LAST, id"""


def host(url):
    return re.sub(r"^https?://(www\.)?", "", url).split("/")[0].lower()


def without_chains(states):
    every = [d for i in states.values() for d in i]
    names = Counter(city_key(d[1]) for d in every)
    hosts = Counter(host(d[7]) for d in every if d[7])
    keep = lambda d: names[city_key(d[1])] < CHAIN and hosts[host(d[7])] < CHAIN
    return {st: kept for st, i in states.items() if (kept := [d for d in i if keep(d)])}


def write(path, data):
    with open(path, "wb") as f, gzip.GzipFile(fileobj=f, mode="wb", mtime=0, compresslevel=9) as z:
        z.write(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode())


def pick(rows, trade=TRADE, contractors=True):
    """Rows from the query -> {state: [directory row]}, without copies and national chains."""
    states, seen = {}, set()
    for r in rows:
        kept = row(r, trade, contractors)
        if not kept:
            continue
        st, d = kept
        # The surest record comes first, so later copies of the same phone, or name and city, are dropped.
        keys = {k for k in (d[6] and (d[6],), (re.sub(r"[^a-z0-9]", "", d[1].lower()), city_key(d[2]), st)) if k}
        if keys & seen:
            continue
        seen |= keys
        states.setdefault(st, []).append(d)
    states = without_chains(states)
    for items in states.values():
        items.sort(key=lambda d: (d[2], d[1], d[0]))
    return states


def make_index(states, release):
    cities = {}
    for st, items in states.items():
        for d in items:
            if d[2]:
                cities.setdefault(f"{city_key(d[2])}|{st}", []).append((d[4], d[5]))
    return {
        "release": release, "built": date.today().isoformat(), "total": sum(map(len, states.values())),
        "states": {st: {"count": len(i), "box": [min(d[4] for d in i), min(d[5] for d in i), max(d[4] for d in i), max(d[5] for d in i)]} for st, i in sorted(states.items())},
        "cities": {k: [round(statistics.median(p[0] for p in v), 3), round(statistics.median(p[1] for p in v), 3), len(v)] for k, v in sorted(cities.items())},
    }


def build(rows, out, release):
    states = pick(rows)
    os.makedirs(out, exist_ok=True)
    for f in os.listdir(out):
        if f.endswith(".json.gz"):
            os.remove(os.path.join(out, f))
    for st, items in states.items():
        write(os.path.join(out, f"{st}.json.gz"), items)
    index = make_index(states, release)
    write(os.path.join(out, "index.json.gz"), index)
    return states, index


def build_list(db, source, release, kind, word, place, path):
    """One list for the CRM, in one file. A list that can't be used is still written, with the reason, so the app can say why."""
    if kind == "word":
        k = {"words": "|".join(word_stems(word)), "trade": False}
        only = word_only(word)
    else:
        k = next((k for k in json.load(open(KINDS)) if k["key"] == kind), None)
        if not k:
            sys.exit(f"No kind called {kind}")
        only = kind_only(k)
    if place != "US" and place not in STATES:
        sys.exit("--place is US or a state, like TX")
    trade = re.compile(rf"{k['words']}|service|office|info", re.I)
    raw = db.execute(query(source, only).replace("SELECT id,", "SELECT taxonomy.primary, id,", 1)).fetchall()
    category = {r[1]: r[0] or "" for r in raw}
    # Chains are counted across the whole country, so a state's list leaves the same ones out.
    states = pick((r[1:] for r in raw), trade, k["trade"])
    if place != "US":
        states = {st: i for st, i in states.items() if st == place}
    total = sum(map(len, states.values()))
    why = "none" if not total else "too_many" if total > MAX_LIST else None
    made_of = Counter(category[d[0]] for i in states.values() for d in i).most_common(6)
    write(path, {"why": why, "total": total, "made_of": made_of, "index": None if why else make_index(states, release), "states": {} if why else states})
    print(f"{total} companies{f' ({why})' if why else ''}. Mostly: {made_of}")
    return states


def latest_release():
    with urllib.request.urlopen("https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/", timeout=30) as r:
        found = re.findall(r"<Prefix>release/(\d{4}-\d{2}-\d{2}\.\d+)/</Prefix>", r.read().decode())
    return max(found) if found else sys.exit("Couldn't see Overture's releases")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--release", default="latest", help="see https://docs.overturemaps.org/release-calendar/")
    ap.add_argument("--kind", default="hvac", help="a key from kinds.json, or word")
    ap.add_argument("--word", default="", help="with --kind word")
    ap.add_argument("--place", default="US", help="US, or a state like TX")
    ap.add_argument("--file", help="where to put a list other than heating and cooling")
    ap.add_argument("--source", help="read other parquet files instead (tests)")
    ap.add_argument("--out", default="data/hvac")
    a = ap.parse_args()
    if a.release == "latest":
        a.release = latest_release()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", a.release):
        sys.exit("--release looks like 2026-12-16.0")
    import duckdb
    db = duckdb.connect()
    if not a.source:
        db.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
    if a.kind != "hvac":
        build_list(db, a.source or SOURCE.format(release=a.release), a.release, a.kind, a.word, a.place, a.file or "list.json.gz")
        return
    states, index = build(db.execute(query(a.source or SOURCE.format(release=a.release))).fetchall(), a.out, a.release)
    n = index["total"] or 1
    every = [d for i in states.values() for d in i]
    share = lambda k: f"{sum(1 for d in every if d[k]) * 100 // n}%"
    print(f"{index['total']} companies in {len(states)} states. Phone {share(6)}, website {share(7)}, email {share(8)}, Facebook {share(9)}.")
    source = a.source or SOURCE.format(release=a.release)
    for cat, k in db.execute(f"SELECT taxonomy.primary, count(*) FROM ({query(source).replace('SELECT id,', 'SELECT taxonomy, id,', 1)}) GROUP BY 1 ORDER BY 2 DESC LIMIT 15").fetchall():
        print(f"  {k:>7} {cat}")
    if index["total"] < 1000 and not a.source:
        sys.exit("Far fewer than expected: check the release and the category names before using this.")


if __name__ == "__main__":
    main()
