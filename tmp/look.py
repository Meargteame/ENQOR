import duckdb, time, urllib.request, re
x = urllib.request.urlopen("https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/").read().decode()
rel = sorted(re.findall(r"<Prefix>release/(\d{4}-\d\d-\d\d\.\d+)/</Prefix>", x)); print("RELEASES", rel)
db = duckdb.connect(); db.execute("INSTALL httpfs; LOAD httpfs; SET s3_region='us-west-2';")
src = f"s3://overturemaps-us-west-2/release/{rel[-1]}/theme=places/type=place/*"
print("COLS", [r[0] + ":" + r[1][:90] for r in db.execute(f"DESCRIBE SELECT * FROM read_parquet('{src}', hive_partitioning=false)").fetchall()])
t = time.time()
db.execute(f"""CREATE TABLE p AS SELECT taxonomy.primary c, basic_category b, addresses[1].country k, addresses[1].region r, len(coalesce(phones,[]))>0 ph, len(coalesce(emails,[]))>0 em, brand.names.primary br, names.primary n
 FROM read_parquet('{src}', hive_partitioning=false) WHERE bbox.xmin BETWEEN -180 AND -50 AND bbox.ymin BETWEEN 18 AND 84 AND addresses[1].country IN ('US','CA') AND coalesce(operating_status,'open')='open' AND coalesce(confidence,0.5)>=0.4""")
print("SECONDS", time.time() - t)
print("CA regions", db.execute("SELECT r,count(*) FROM p WHERE k='CA' GROUP BY 1 ORDER BY 2 DESC LIMIT 20").fetchall())
for c, b, n, ph, em, br in db.execute("SELECT c, mode(b), count(*) n, avg(ph::int), avg(em::int), avg((br IS NOT NULL)::int) FROM p GROUP BY 1 HAVING n>=400 ORDER BY n DESC").fetchall():
    print(f"CAT|{c}|{b}|{n}|{ph:.2f}|{em:.2f}|{br:.2f}")
