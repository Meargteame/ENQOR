/** Importing past customers from a file: reading it, and never overwriting or doubling anyone. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDb } from "./fake-db";

let db: FakeDb;
vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => db }));

import { CHUNK, decodeFile, guessColumns, isSpreadsheetBinary, parseTable, readDate, readRows, type ImportRow } from "@/lib/customer-import-rules";
import { finishImport, importChunk, startImport } from "@/lib/customer-import";
import { captureEnquiry, loadOrg } from "@/lib/workflows/engine";

const read = (csv: string) => { const [h, ...lines] = parseTable(csv); return readRows(lines, guessColumns(h!)); };

describe("reading the file", () => {
  it("handles quotes, line breaks inside cells, other separators and stray quotes", () => {
    expect(parseTable('\ufeffName,Notes\r\n"Whitfield, Dana","Gate ""A""\nring twice"\r\n\r\nBob,12" duct\n')).toEqual([["Name", "Notes"], ["Whitfield, Dana", 'Gate "A"\nring twice'], ["Bob", '12" duct']]);
    expect(parseTable("Name;Phone\nDana;1")).toEqual([["Name", "Phone"], ["Dana", "1"]]);
    expect(parseTable("Name\tCity, State\nDana\tColumbus, OH")[1]).toEqual(["Dana", "Columbus, OH"]);
  });
  it("reads older Excel files, and spots a real Excel file", () => {
    expect(decodeFile(new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]))).toBe("José");
    expect(decodeFile(new TextEncoder().encode("José"))).toBe("José");
    expect(isSpreadsheetBinary(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(true);
    expect(isSpreadsheetBinary(new TextEncoder().encode("Name"))).toBe(false);
  });
  it("matches the usual column names, preferring the mobile number", () => {
    expect(guessColumns(["First Name", "Last Name", "Home Phone", "Mobile Number", "Email", "Service Street", "City", "State", "Zip", "Last Service Date", "SMS Opt In", "Tags"]))
      .toEqual({ first: 0, last: 1, phone2: 2, phone: 3, email: 4, address: 5, city: 6, state: 7, zip: 8, lastService: 9, textOk: 10 });
    expect(guessColumns(["Display Name", "Main Phone #1", "E-mails", "Service Street 1"])).toMatchObject({ name: 0, email: 2, address: 3 });
  });
  it("reads dates, and leaves out nonsense and the future", () => {
    const now = new Date("2026-12-28T12:00:00Z");
    expect(["3/9/2025", "03-09-25", "2025-03-09 14:00", "Mar 9, 2025", "45725"].map((d) => readDate(d, now))).toEqual(Array(5).fill("2025-03-09"));
    expect(["", "soon", "13/45/2025", "2/30/2025", "1/1/2031"].map((d) => readDate(d, now))).toEqual(Array(5).fill(null));
  });
  it("puts a customer together, once", () => {
    const r = read([
      "First Name,Last Name,Mobile,Home Phone,Email,Address,City,State,Zip,Notes,SMS consent",
      "Dana,Whitfield,(614) 555-0172,614-555-0100,Dana@Example.com,418 Oak St,Columbus,OH,43215,Gate code 4411,Yes",
      'Dana,W,6145550172,,,"418 Oak St, Columbus, OH 43215",Columbus,OH,43215,,no',
      "Marcus,Bell,n/a,555-0171,,77 Elm Ave,Dublin,OH,43017,,",
      "Nobody,Here,,,,,,,,,",
    ].join("\n"));
    expect(r).toMatchObject({ skipped: 1, repeats: 1, badPhones: 1, noContact: 1 });
    expect(r.rows).toEqual([
      { name: "Dana Whitfield", phone: "+16145550172", email: "dana@example.com", address: "418 Oak St, Columbus, OH 43215", equipment: null, notes: "Gate code 4411\nOther phone: 614-555-0100", lastService: null, textOk: true },
      { name: "Marcus Bell", phone: null, email: null, address: "77 Elm Ave, Dublin, OH 43017", equipment: null, notes: "Other phone: 555-0171", lastService: null, textOk: false },
    ]);
  });
  it("reads 20,000 rows quickly", () => {
    const t = Date.now();
    const csv = "Name,Phone,Email\n" + Array.from({ length: 20_000 }, (_, i) => `Customer ${i},614${String(2_000_000 + i)},c${i}@example.com`).join("\n");
    expect(read(csv).rows).toHaveLength(20_000);
    expect(Date.now() - t).toBeLessThan(5000);
  });
});

describe("saving", () => {
  const row = (o: Partial<ImportRow>): ImportRow => ({ name: null, phone: null, email: null, address: null, equipment: null, notes: null, lastService: null, textOk: false, ...o });
  const dana = row({ name: "Dana Whitfield", phone: "+16145550172", email: "dana@example.com", equipment: "Carrier 2014", lastService: "2025-03-09", textOk: true });
  const customers = () => db.rows("customers");
  const start = (n = 1) => startImport("org-1", "owner", "customers.csv", n);
  beforeEach(() => {
    db = new FakeDb();
    db.rows("organizations").push(db.insertRow("organizations", { id: "org-1", name: "Rivera", public_key: "pk_test_123" }), db.insertRow("organizations", { id: "org-2", name: "Other", public_key: "pk_other_123" }));
  });

  it("adds customers, and the same file again changes nothing", async () => {
    const rows = [dana, row({ name: "Marcus Bell", address: "77 Elm Ave" })];
    expect(await importChunk("org-1", await start(2), rows, null)).toEqual({ added: 2, updated: 0 });
    expect(customers()[0]).toMatchObject({ org_id: "org-1", name: "Dana Whitfield", last_service_on: "2025-03-09", marketing_ok_at: null });
    const again = await start(2);
    expect(await importChunk("org-1", again, rows, null)).toEqual({ added: 0, updated: 0 });
    expect(customers()).toHaveLength(2);
    expect(await finishImport("org-1", again)).toMatchObject({ added: 0, updated: 0 });
    await expect(importChunk("org-1", again, rows, null)).rejects.toThrow(/finished/);
  });
  it("fills what's missing on someone already here and overwrites nothing", async () => {
    customers().push(db.insertRow("customers", { id: "c1", org_id: "org-1", name: "Dana W.", phone: "+16145550172", notes: "Dog", last_service_on: "2026-01-01" }));
    expect(await importChunk("org-1", await start(), [{ ...dana, notes: "Other" }], "Sam")).toEqual({ added: 0, updated: 1 });
    expect(customers()).toMatchObject([{ name: "Dana W.", email: "dana@example.com", equipment: "Carrier 2014", notes: "Dog", last_service_on: "2026-01-01" }]);
  });
  it("records marketing consent only when it's confirmed, and only for the number it was given with", async () => {
    customers().push(db.insertRow("customers", { id: "c1", org_id: "org-1", email: "dana@example.com", phone: "+16145550999" }));
    await importChunk("org-1", await start(), [dana, row({ name: "Lena", phone: "+16145550174", textOk: true })], "Sam Rivera");
    expect(customers()[0]!.marketing_ok_at).toBeUndefined();
    expect(customers()[1]).toMatchObject({ marketing_ok_source: "customers.csv: marked as agreed to marketing texts, confirmed by Sam Rivera" });
  });
  it("checks everything again on the server and keeps businesses apart", async () => {
    customers().push(db.insertRow("customers", { id: "c2", org_id: "org-2", phone: "+16145550172" }));
    const id = await start();
    await expect(importChunk("org-2", id, [dana], null)).rejects.toThrow(/finished/);
    await expect(importChunk("org-1", id, Array(CHUNK + 1).fill(dana), null)).rejects.toThrow(/too many/);
    expect(await importChunk("org-1", id, [null, "x", { phone: "+447700900123" }, { name: "https://evil.example Bob", phone: "6145550175", org_id: "org-2" }, dana], null)).toEqual({ added: 2, updated: 0 });
    expect(customers().filter((c) => c.org_id === "org-2")).toHaveLength(1);
    expect(customers().map((c) => c.name)).toContain("Bob");
    await expect(startImport("org-1", "owner", "x", 20_001)).rejects.toThrow(/20,000/);
  });
  it("contacts nobody, and a later enquiry lands on the imported record", async () => {
    await importChunk("org-1", await start(), [dana], "Sam");
    expect([...db.rows("jobs"), ...db.rows("messages"), ...db.rows("leads")]).toEqual([]);
    const { lead } = await captureEnquiry(await loadOrg("org-1"), { phone: "(614) 555-0172", message: "Tune-up", source: "web_form" });
    expect(lead.customer_id).toBe(customers()[0]!.id);
    expect(customers()).toHaveLength(1);
  });
});
