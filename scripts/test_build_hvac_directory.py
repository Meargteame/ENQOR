"""python3 scripts/test_build_hvac_directory.py  (needs duckdb). Builds a list from made-up places and checks what is kept."""
import gzip, importlib.util, json, os, tempfile
import duckdb

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("b", os.path.join(here, "build-hvac-directory.py"))
b = importlib.util.module_from_spec(spec); spec.loader.exec_module(b)

P = "{'id':'%s','names':{'primary':'%s'},'addresses':[{'freeform':'1 Home Rd','locality':'%s','region':'%s','postcode':'%s','country':'%s'}],'bbox':{'xmin':%s,'xmax':%s,'ymin':%s,'ymax':%s},'phones':%s,'websites':%s,'emails':%s,'socials':%s,'operating_status':%s,'confidence':%s,'taxonomy':{'primary':%s},'basic_category':%s}"
def place(id, name, city="Phoenix", region="AZ", zip="85001", country="US", lat=33.45, lon=-112.07, phones="['+16025550100']", websites="[]", emails="[]", socials="[]", status="'open'", conf=0.9, cat="'hvac_service'", basic="NULL"):
    return P % (id, name, city, region, zip, country, lon, lon, lat, lat, phones, websites, emails, socials, status, conf, cat, basic)

rows = [
    place("a", "Desert Air HVAC", websites="['http://www.desertair.com/?utm=1']", emails="['mike@webdesigner.io','info@desertair.com']", socials="['https://www.facebook.com/desertair']"),
    place("dup", "Desert Air", conf=0.5),  # same phone as "a"
    place("b", "Smith Heating & Cooling", city="PHOENIX", phones="['602-555-0101']", emails="['joe.smith.1971@gmail.com']", cat="'contractor'"),
    place("c", "Valley Cooling", city="Mesa", phones="['602-555-0102']", emails="['valleycooling@gmail.com']"),
    place("closed", "Old Air", phones="['602-555-0103']", status="'permanently_closed'"),
    place("nocontact", "Ghost HVAC", phones="NULL", websites="NULL"),
    place("supply", "HVAC Supply Warehouse", phones="['602-555-0104']"),
    place("pizza", "Pizza Oven", phones="['602-555-0105']", cat="'pizza_restaurant'"),
    place("parts", "City HVAC", phones="['602-555-0108']", cat="'hvac_supplier'"),
    *[place(f"chain{i}", "Big Chain HVAC", city=f"Town {i}", phones=f"['602-555-{2000 + i}']") for i in range(25)],
    place("mx", "Clima HVAC", country="MX", phones="['602-555-0106']"),
    place("tx", "Lone Star Air Conditioning", city="St. Hedwig", region="US-TX", lat=29.4, lon=-98.2, phones="['210-555-0107']", cat="NULL"),
]
with tempfile.TemporaryDirectory() as t:
    db = duckdb.connect()
    db.execute(f"COPY (SELECT unnest(p) FROM (VALUES {','.join(f'({r})' for r in rows)}) v(p)) TO '{t}/p.parquet' (FORMAT parquet)")
    out = f"{t}/out"
    b.build(db.execute(b.query(f"{t}/*.parquet")).fetchall(), out, "2026-12-16.0")
    read = lambda f: json.load(gzip.open(f"{out}/{f}.json.gz"))
    az = {r[0]: r for r in read("AZ")}
    assert set(az) == {"a", "b", "c"}, set(az)
    assert az["a"][6:10] == ["(602) 555-0100", "http://www.desertair.com/", "info@desertair.com", "https://www.facebook.com/desertair"], az["a"]
    assert az["b"][2] == "Phoenix" and az["b"][8] == "", az["b"]  # personal-looking mailbox left out
    assert az["c"][8] == "valleycooling@gmail.com"
    assert [r[0] for r in read("TX")] == ["tx"]
    idx = read("index")
    assert idx["total"] == 4 and "saint hedwig|TX" in idx["cities"] and idx["cities"]["phoenix|AZ"][2] == 2, idx
    assert "Home Rd" not in json.dumps([read("AZ"), read("TX")])
print("ok")
