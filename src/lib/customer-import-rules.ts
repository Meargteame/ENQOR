/** Reading a customer list out of a spreadsheet file. Pure rules, used in the browser (preview) and on the server (checking). */
import { cleanName, isTextableNumber, normalizeEmail, normalizePhone } from "@/lib/workflows/rules";

export const MAX_ROWS = 20_000;
export const MAX_BYTES = 10 * 1024 * 1024;
/** How many customers go to the server at a time. */
export const CHUNK = 500;

export const FIELDS = [
  { key: "name", label: "Full name" },
  { key: "first", label: "First name" },
  { key: "last", label: "Last name" },
  { key: "company", label: "Company" },
  { key: "phone", label: "Phone" },
  { key: "phone2", label: "Other phone" },
  { key: "email", label: "Email" },
  { key: "address", label: "Street address" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "zip", label: "ZIP code" },
  { key: "equipment", label: "Equipment" },
  { key: "notes", label: "Notes" },
  { key: "lastService", label: "Last service date" },
  { key: "textOk", label: "Agreed to marketing texts (yes/no)" },
] as const;
export type FieldKey = (typeof FIELDS)[number]["key"];
/** Column number for each field the file has. */
export type Mapping = Partial<Record<FieldKey, number>>;

export type ImportRow = {
  name: string | null; phone: string | null; email: string | null; address: string | null;
  equipment: string | null; notes: string | null; lastService: string | null; textOk: boolean;
};

/** Text of the file. Excel's older "CSV" isn't UTF-8, which would turn "José" into "Jos�". */
export function decodeFile(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** An .xlsx, .xls or PDF renamed or picked by mistake. */
export const isSpreadsheetBinary = (b: Uint8Array) => (b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf) || (b[0] === 0x25 && b[1] === 0x50);

export function parseTable(raw: string): string[][] {
  const text = raw.replace(/^\ufeff/, "");
  const first = text.slice(0, 20_000).split(/\r?\n/).find((l) => l.trim()) ?? "";
  const sep = ["\t", ";", ","].map((s) => ({ s, n: first.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; } // a stray quote inside a cell (12" duct) is just text
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n") endRow();
    else if (ch === "\r") { if (text[i + 1] !== "\n") endRow(); }
    else cell += ch;
  }
  endRow();
  return rows;
}

const GUESS: Array<[FieldKey, RegExp]> = [
  ["textOk", /^(?:sms|text|texting|marketing(?: sms| text)?)[ -]?(?:opt[ -]?in|consent|ok|allowed|permission)(?:ed)?$|^(?:ok|agreed|consent) to (?:text|sms|marketing texts?)$/],
  ["first", /^(?:customer |contact |client )?(?:first|given)(?: ?name)?$/],
  ["last", /^(?:customer |contact |client )?(?:last ?name|last|surname|family name)$/],
  ["name", /^(?:(?:customer|client|contact|full|display|homeowner|account)(?:'s)? ?name|name|customer|client|homeowner)$/],
  ["company", /^(?:company|business|organi[sz]ation)(?: ?name)?$/],
  ["phone", /^(?:mobile|cell|cellular)(?: ?(?:phone|number|phone number|#))?$/],
  ["phone", /^(?:(?:customer|contact|primary|main|preferred) )?(?:phone|telephone|tel)(?: ?(?:number|no\.?|#|1))?$/],
  ["phone2", /^(?:(?:home|work|office|other|alternate|alt|secondary|day|evening|main|primary) ?)?(?:phone|telephone|number)(?: ?(?:number|no\.?|#|\d))?$/],
  ["email", /^(?:(?:customer|contact|primary|main) )?e-?mails?(?: ?address(?:es)?| ?1)?$/],
  ["address", /^(?:(?:service|street|home|customer|billing|property|mailing|primary) )?(?:address|street)(?: ?(?:line )?1| ?street)?$|^(?:service|billing|property) street(?: ?1)?$/],
  ["city", /^(?:(?:service|billing|home|property|address) )?(?:city|town)$/],
  ["state", /^(?:(?:service|billing|home|property|address) )?(?:state|province|state\/province)$/],
  ["zip", /^(?:(?:service|billing|home|property|address) )?(?:zip|zip ?code|postal ?code|zip\/postal code|postcode)$/],
  ["equipment", /^(?:equipment|system|unit|units|equipment (?:type|details|notes))$/],
  ["lastService", /^(?:last (?:service|job|visit|appointment|invoice)(?: ?(?:date|on))?|date of last (?:service|job|visit)|last serviced(?: on)?)$/],
  ["notes", /^(?:customer |client )?(?:notes?|comments?)$/],
];

/** Which column is which, from the header row. The person can change every answer. */
export function guessColumns(header: string[]): Mapping {
  const names = header.map((h) => h.toLowerCase().replace(/[_*:]+/g, " ").replace(/\s+/g, " ").trim());
  const out: Mapping = {};
  const used = new Set<number>();
  for (const [key, re] of GUESS) {
    if (out[key] !== undefined) continue;
    const i = names.findIndex((n, at) => !used.has(at) && re.test(n));
    if (i >= 0) { out[key] = i; used.add(i); }
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** US dates, ISO dates, "Mar 3, 2025" and Excel's day numbers. Future or nonsense dates are left out. */
export function readDate(raw: string, today = new Date()): string | null {
  const s = raw.trim();
  let y = 0, m = 0, d = 0;
  let hit = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[T\s])/);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:$|\s)/))) {
    [m, d, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
    if (y < 100) y += 2000;
  } else if ((hit = s.match(/^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/i))) {
    m = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(hit[1]!.toLowerCase()) + 1;
    [d, y] = [Number(hit[2]), Number(hit[3])];
  } else if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const t = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86_400_000);
    [y, m, d] = [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
  } else return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (y < 1980 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || t.getTime() > today.getTime() + 86_400_000) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

const YES = /^(?:y|yes|true|1|x|✓|opted[ -]?in|subscribed|agreed|ok)$/i;
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim().slice(0, max) : "") || null;
const phoneOf = (v: string | null) => { const p = normalizePhone(v); return isTextableNumber(p) ? p : null; };

/** The same checks for a row whether it was just read from a file or sent to the server. Null: nobody in it. */
export function cleanRow(r: { [K in keyof ImportRow]?: unknown }): ImportRow | null {
  const row: ImportRow = {
    name: cleanName(text(r.name, 200)), phone: phoneOf(text(r.phone, 60)), email: normalizeEmail(text(r.email, 200)), address: text(r.address, 300)?.replace(/\s+/g, " ") ?? null,
    equipment: text(r.equipment, 1000), notes: text(r.notes, 2000), lastService: readDate(text(r.lastService, 40) ?? ""), textOk: r.textOk === true,
  };
  // Without a phone or email, only a name with an address says who it is.
  return row.phone || row.email || (row.name && row.address) ? row : null;
}

const keysOf = (r: ImportRow) => [r.phone && `p:${r.phone}`, r.email && `e:${r.email}`, !r.phone && !r.email && `n:${nameKey(r)}`].filter(Boolean) as string[];
export const nameKey = (r: { name: string | null; address: string | null }) => `${r.name ?? ""}|${r.address ?? ""}`.toLowerCase().replace(/[^a-z0-9|]+/g, " ").trim();

export type Read = { rows: ImportRow[]; skipped: number; repeats: number; noContact: number; badPhones: number };

/** Every customer in the file once: two lines with the same phone or email are one household. */
export function readRows(table: string[][], map: Mapping): Read {
  const out: Read = { rows: [], skipped: 0, repeats: 0, noContact: 0, badPhones: 0 };
  const seen = new Map<string, ImportRow>();
  for (const line of table) {
    const at = (k: FieldKey) => (map[k] === undefined ? "" : (line[map[k]!] ?? "").trim());
    const phones = [at("phone"), at("phone2")].filter((raw) => /\d/.test(raw)).map((raw) => ({ raw, ok: phoneOf(raw) }));
    const phone = phones.find((p) => p.ok)?.ok ?? null;
    if (!phone && phones.length) out.badPhones++;
    const other = phones.filter((p) => !p.ok || p.ok !== phone).map((p) => `Other phone: ${p.raw}`);
    const street = at("address");
    // Some exports put the whole address in one column and the city in another as well.
    const rest = [at("city"), [at("state"), at("zip")].filter(Boolean).join(" ")].filter((x) => x && !street.toLowerCase().includes(x.toLowerCase()));
    const row = cleanRow({
      name: at("name") || [at("first"), at("last")].filter(Boolean).join(" ") || at("company"),
      phone,
      email: at("email").split(/[;,\s]+/)[0],
      address: [street, ...rest].filter(Boolean).join(", "),
      equipment: at("equipment"),
      notes: [at("notes"), ...other].filter(Boolean).join("\n"),
      lastService: at("lastService"),
      textOk: YES.test(at("textOk")),
    });
    if (!row) { out.skipped++; continue; }
    const same = keysOf(row).map((k) => seen.get(k)).find(Boolean);
    if (same) {
      Object.assign(same, fill(same, row));
      same.textOk ||= row.textOk && same.phone === row.phone;
      out.repeats++;
    } else {
      out.rows.push(row);
      if (!row.phone && !row.email) out.noContact++;
    }
    for (const k of keysOf(row)) if (!seen.has(k)) seen.set(k, same ?? row);
  }
  return out;
}

type Details = Omit<ImportRow, "textOk">;
/** What a row adds to a customer: only details that are missing, and a later service date. Nothing is overwritten. */
export function fill(have: Details, row: Details): Partial<Details> {
  const add: Partial<Details> = {};
  for (const k of ["name", "phone", "email", "address", "equipment", "notes"] as const) if (!have[k] && row[k]) add[k] = row[k];
  if (row.lastService && (!have.lastService || row.lastService > have.lastService)) add.lastService = row.lastService;
  return add;
}
