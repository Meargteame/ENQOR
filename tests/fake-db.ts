/**
 * In-memory stand-in for the subset of the Supabase query builder the workflow
 * engine uses. Lets the workflow tests run the real engine code end to end
 * without a database. Constraints mirror the SQL schema (unique keys, defaults).
 */
import { randomUUID } from "node:crypto";

export type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const DEFAULTS: Record<string, () => Row> = {
  organizations: () => ({ id: randomUUID(), automation_paused: false, settings: {}, timezone: "America/Chicago", public_key: randomUUID() }),
  memberships: () => ({ role: "staff", notify_sms: true, notify_email: true, on_call: false, in_rotation: true }),
  leads: () => ({
    id: randomUUID(), status: "new", automation: "active", source: "web_form", service_type: "other", urgency: "normal",
    sms_consent: false, customer_id: null, name: null, phone: null, email: null, address: null, message: null, assigned_to: null, assigned_at: null,
    handed_off_at: null, first_response_at: null, first_human_contact_at: null, last_inbound_at: null,
    quote_sent_at: null, quote_amount: null, booked_at: null, job_value: null, lost_reason: null,
  }),
  customers: () => ({ id: randomUUID(), name: null, phone: null, email: null, address: null, equipment: null, notes: null }),
  weekly_summaries: () => ({ id: randomUUID(), recipients: 0, stats: {} }),
  quotes: () => ({
    id: randomUUID(), title: "Quote", options: [], chosen_option: null, status: "draft", sent_at: null, expires_at: null,
    responded_at: null, decided_at: null, decline_reason: null, customer_id: null, created_by: null,
    link_token: randomUUID().replace(/-/g, ""), details: null, viewed_at: null, accepted_name: null,
  }),
  appointments: () => ({ id: randomUUID(), kind: "service", note: null, technician_id: null, customer_id: null, status: "scheduled", notify_customer: false, created_by: null }),
  tasks: () => ({
    id: randomUUID(), kind: "call_back", note: null, assigned_to: null, created_by: null, done_at: null, done_by: null, outcome: null,
    source: "manual", call_id: null, attempts: 0, last_attempt_at: null, last_outcome: null,
  }),
  lead_events: () => ({ actor: "system", data: {} }),
  messages: () => ({ id: randomUUID(), status: "queued", audience: "customer", automated: false, lead_id: null, provider_id: null }),
  calls: () => ({ id: randomUUID(), missed: false, simulated: false, recovered_at: null, lead_id: null, first_callback_at: null, callback_attempts: 0 }),
  opt_outs: () => ({ channel: "sms" }),
  jobs: () => ({ id: randomUUID(), status: "pending", attempts: 0, max_attempts: 4, last_error: null, locked_at: null, dedupe_key: null, result: null }),
  alerts: () => ({ resolved_at: null, severity: "error" }),
  sales_companies: () => ({ id: randomUUID() }),
  tracking_numbers: () => ({ id: randomUUID(), monthly_cost: null }),
  lead_origins: () => ({ number_id: null, utm_source: null, utm_medium: null, utm_campaign: null }),
  customer_imports: () => ({ id: randomUUID(), added: 0, updated: 0, rows: 0, done_at: null, undone_at: null }),
  winback_campaigns: () => ({ id: randomUUID(), status: "sending", pause_reason: null, ended_at: null }),
  winback_texts: () => ({ id: randomUUID(), status: "pending", reason: null, attempts: 0, claimed_at: null, sent_at: null, provider_id: null, answer: null }),
  maintenance_plans: () => ({ id: randomUUID(), price: null, billed: "year", visits_per_year: 2, last_visit_on: null, texts_ok_at: null, texts_ok_source: null, ended_at: null }),
  plan_reminders: () => ({ id: randomUUID(), status: "sending", reason: null, attempts: 1, sent_at: null, provider_id: null, consent: null, answer: null }),
  lead_mailboxes: () => ({ text_back: false }),
  lead_mails: () => ({ id: randomUUID(), outcome: "new", site: null, link: null, code: null, lead_id: null }),
  push_devices: () => ({ id: randomUUID(), label: "Device", last_ok_at: null }),
};

const UNIQUE: Record<string, string[][]> = {
  jobs: [["dedupe_key"]],
  weekly_summaries: [["org_id", "week"]],
  messages: [["provider_id"]],
  calls: [["call_sid"]],
  opt_outs: [["org_id", "phone", "channel"]],
  blocked_numbers: [["org_id", "phone"]],
  organizations: [["sms_number"], ["public_key"]],
  memberships: [["org_id", "user_id"]],
  sales_settings: [["id"]],
  push_devices: [["endpoint"]],
  tracking_numbers: [["phone"]],
  lead_origins: [["lead_id"]],
  lead_mailboxes: [["org_id"], ["token"]],
  lead_mails: [["org_id", "provider_id"]],
  winback_texts: [["campaign_id", "phone"], ["provider_id"]],
  plan_reminders: [["plan_id", "due_on"], ["provider_id"]],
};

export class FakeDb {
  tables: Record<string, Row[]> = {};
  private seq = 0;

  rows(t: string) {
    return (this.tables[t] ??= []);
  }

  insertRow(t: string, input: Row): Row {
    const now = new Date().toISOString();
    const row: Row = { ...(DEFAULTS[t]?.() ?? {}), created_at: now, updated_at: now, ...input };
    if (t === "lead_events" || t === "alerts") row.id = ++this.seq;
    return row;
  }

  conflict(t: string, row: Row): Row | undefined {
    for (const cols of UNIQUE[t] ?? []) {
      if (cols.some((c) => row[c] === null || row[c] === undefined)) continue;
      const hit = this.rows(t).find((r) => cols.every((c) => r[c] === row[c]));
      if (hit) return hit;
    }
  }

  from(table: string) {
    return new Query(this, table);
  }

  async rpc(name: string, args: Row) {
    if (name === "acquire_contact_lock") {
      const key = `${args.p_org}:${args.p_contact}`;
      const now = Date.now();
      const hit = this.rows("contact_locks").find((r) => r.key === key);
      if (hit && hit.until > now) return { data: false, error: null };
      if (hit) hit.until = now + args.p_seconds * 1000;
      else this.rows("contact_locks").push({ key, until: now + args.p_seconds * 1000 });
      return { data: true, error: null };
    }
    if (name === "release_contact_lock") {
      const key = `${args.p_org}:${args.p_contact}`;
      this.tables.contact_locks = this.rows("contact_locks").filter((r) => r.key !== key);
      return { data: null, error: null };
    }
    if (name === "hit_rate_limit") {
      // Same fixed-window counting as the SQL function.
      const start = Math.floor(Date.now() / 1000 / args.p_window_seconds) * args.p_window_seconds;
      const key = `${args.p_bucket}@${start}`;
      const row = this.rows("rate_limits").find((r) => r.key === key) ?? this.rows("rate_limits")[this.rows("rate_limits").push({ key, hits: 0 }) - 1];
      row.hits += 1;
      return { data: row.hits <= args.p_limit, error: null };
    }
    if (name === "auth_user_id_by_email") {
      const hit = this.rows("auth_users").find((u) => u.email?.toLowerCase() === String(args.p_email).trim().toLowerCase());
      return { data: hit?.id ?? null, error: null };
    }
    if (name === "claim_webhook_deliveries") {
      const now = Date.now();
      const due = this.rows("webhook_deliveries")
        .filter((d) => d.status === "pending" && Date.parse(d.next_attempt_at) <= now)
        .slice(0, args.p_limit ?? 25);
      due.forEach((d) => Object.assign(d, { status: "sending", locked_at: new Date().toISOString(), attempts: d.attempts + 1 }));
      return { data: due.map((d) => ({ ...d })), error: null };
    }
    if (name !== "claim_jobs") throw new Error(`rpc ${name} not faked`);
    const now = Date.now();
    const due = this.rows("jobs")
      .filter((j) => j.status === "pending" && Date.parse(j.run_at) <= now)
      .sort((a, b) => a.run_at.localeCompare(b.run_at))
      .slice(0, args.p_limit ?? 25);
    due.forEach((j) => Object.assign(j, { status: "running", locked_at: new Date().toISOString(), attempts: j.attempts + 1 }));
    return { data: due.map((j) => ({ ...j })), error: null };
  }
}

type Filter = (r: Row) => boolean;

class Query implements PromiseLike<{ data: any; error: any; count?: number }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  private filters: Filter[] = [];
  private op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
  private payload: Row | Row[] | null = null;
  private opts: Row = {};
  private returning = false;
  private orderBy: Array<{ col: string; asc: boolean }> = [];
  private span: [number, number] | null = null;
  private max: number | null = null;
  private mode: "many" | "single" | "maybe" = "many";
  private countHead = false;

  constructor(private db: FakeDb, private table: string) {}

  select(_cols?: string, opts?: { count?: string; head?: boolean }) {
    if (this.op !== "select") this.returning = true;
    if (opts?.head) this.countHead = true;
    return this;
  }
  insert(p: Row | Row[]) { this.op = "insert"; this.payload = p; return this; }
  update(p: Row) { this.op = "update"; this.payload = p; return this; }
  upsert(p: Row, opts: Row = {}) { this.op = "upsert"; this.payload = p; this.opts = opts; return this; }
  delete() { this.op = "delete"; return this; }

  // Also reads into JSON columns: "payload->lead->>id".
  eq(c: string, v: unknown) { const path = c.split(/->>?/); this.filters.push((r) => path.reduce<any>((x, k) => x?.[k], r) === v || (c.includes("->>") && String(path.reduce<any>((x, k) => x?.[k], r)) === v)); return this; } // eslint-disable-line @typescript-eslint/no-explicit-any
  neq(c: string, v: unknown) { this.filters.push((r) => r[c] !== v); return this; }
  in(c: string, vs: unknown[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  is(c: string, v: null) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gte(c: string, v: string) { this.filters.push((r) => r[c] >= v); return this; }
  lte(c: string, v: string) { this.filters.push((r) => r[c] != null && r[c] <= v); return this; }
  lt(c: string, v: string) { this.filters.push((r) => r[c] != null && r[c] < v); return this; }
  not(c: string, op: string, v: string | null) {
    if (op === "is" && v === null) {
      this.filters.push((r) => (r[c] ?? null) !== null);
      return this;
    }
    if (op !== "in" || v === null) throw new Error("not() only fakes 'in' and 'is null'");
    const vs = v.replace(/[()]/g, "").split(",");
    this.filters.push((r) => !vs.includes(r[c]));
    return this;
  }
  or(expr: string) {
    // Split on commas outside double quotes and unquote values, as PostgREST does.
    const parts = (expr.match(/(?:[^,"]|"(?:[^"\\]|\\.)*")+/g) ?? []).map((p) => {
      const [col, op, ...rest] = p.split(".");
      if (op !== "eq") throw new Error("or() only fakes eq");
      let val = rest.join(".");
      if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1).replace(/\\(.)/g, "$1");
      return { col, val };
    });
    this.filters.push((r) => parts.some((p) => r[p.col] === p.val));
    return this;
  }
  order(col: string, o?: { ascending?: boolean }) { this.orderBy.push({ col, asc: o?.ascending ?? true }); return this; }
  range(from: number, to: number) { this.span = [from, to]; return this; }
  limit(n: number) { this.max = n; return this; }
  single() { this.mode = "single"; return this; }
  maybeSingle() { this.mode = "maybe"; return this; }

  private match() {
    return this.db.rows(this.table).filter((r) => this.filters.every((f) => f(r)));
  }

  private exec(): { data: any; error: any; count?: number } { // eslint-disable-line @typescript-eslint/no-explicit-any
    let out: Row[] = [];
    const t = this.table;
    if (this.op === "select") {
      out = this.match();
    } else if (this.op === "insert") {
      const list = Array.isArray(this.payload) ? this.payload : [this.payload!];
      for (const p of list) {
        const row = this.db.insertRow(t, p);
        if (this.db.conflict(t, row)) return { data: null, error: { code: "23505", message: "duplicate key" } };
        this.db.rows(t).push(row);
        out.push(row);
      }
    } else if (this.op === "upsert") {
      const row = this.db.insertRow(t, this.payload as Row);
      const hit = this.db.conflict(t, row);
      if (hit) {
        if (!this.opts.ignoreDuplicates) {
          Object.assign(hit, this.payload, { updated_at: new Date().toISOString() });
          out = [hit];
        }
      } else {
        this.db.rows(t).push(row);
        out = [row];
      }
    } else if (this.op === "update") {
      out = this.match();
      out.forEach((r) => Object.assign(r, this.payload, { updated_at: new Date().toISOString() }));
    } else if (this.op === "delete") {
      const hit = new Set(this.match());
      this.db.tables[t] = this.db.rows(t).filter((r) => !hit.has(r));
      if (t === "leads") {
        for (const child of ["lead_events", "messages", "jobs"]) {
          this.db.tables[child] = this.db.rows(child).filter((r) => ![...hit].some((l) => l.id === r.lead_id));
        }
      }
      out = [...hit];
    }

    if (this.op !== "select" && !this.returning) return { data: null, error: null };
    for (const { col, asc } of [...this.orderBy].reverse()) out = [...out].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1));
    if (this.span) out = out.slice(this.span[0], this.span[1] + 1);
    // Supabase never returns more than this, whatever the limit says.
    if (this.table.startsWith("sales_")) out = out.slice(0, 1000);
    if (this.max !== null) out = out.slice(0, this.max);
    if (this.countHead) return { data: null, error: null, count: out.length };
    const copy = out.map((r) => ({ ...r }));
    if (this.mode === "single") return copy.length === 1 ? { data: copy[0], error: null } : { data: null, error: { message: "not single" } };
    if (this.mode === "maybe") return { data: copy[0] ?? null, error: null };
    return { data: copy, error: null };
  }

  then<A, B>(ok?: ((v: { data: any; error: any; count?: number }) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) { // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      return Promise.resolve(this.exec()).then(ok, bad);
    } catch (e) {
      return Promise.reject(e).then(ok, bad);
    }
  }
}
