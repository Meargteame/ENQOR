/**
 * Win-back texts: one message to past customers who agreed to marketing texts, a few a day.
 *
 * Who can get one is worked out when the campaign starts, and checked again for each person just before
 * their text goes: consent on file, not opted out, not in touch in the last 30 days, no visit coming up.
 * If a text's fate is unknown it is never sent again: a missing offer beats a doubled one.
 */
import { assertFeature, hasFeature } from "@/lib/plan-gates";
import "server-only";
import { UserError } from "@/lib/errors";
import { ProviderError, sendSms } from "@/lib/integrations/sms";
import { captureError } from "@/lib/monitoring";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import type { Customer, Lead, Organization } from "@/lib/types";
import { DAY, MONTHS, PER_DAY, REST_DAYS, bodyProblem, isPlainNo, isPlainYes, isWrongNumber, mayTextNow, perMinute, sameDay, shouldPause, winbackText, type Campaign, type Stats, type WinbackText } from "@/lib/winback-rules";
import { loadOrg, logEvent, raiseAlert, settingsOf } from "./engine";
import { membersOf } from "./plans";
import { blockedNumbers } from "./spam-calls";
import { isTextableNumber } from "./rules";

const PAGE = 1000; // the most the database returns at once
const STUCK_MS = 10 * 60_000;
const notThereYet = (e: { code?: string } | null) => Boolean(e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "42703"));
const ago = (days: number, now = Date.now()) => new Date(now - days * DAY).toISOString();

type Res = { data: unknown; error: { code?: string; message: string } | null };
async function pages<T>(what: string, page: (from: number, to: number) => PromiseLike<Res>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = (must(await page(from, from + PAGE - 1), what) ?? []) as T[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** This business's campaigns, newest first. Null before the owner has run the migration: the feature is hidden until then. */
export async function campaigns(orgId: string): Promise<Campaign[] | null> {
  const res = await adminDb().from("winback_campaigns").select("*").eq("org_id", orgId).order("created_at", { ascending: false }).limit(50);
  if (notThereYet(res.error)) return null;
  return (must(res, "the campaigns") ?? []) as Campaign[];
}

export async function campaignStats(orgId: string): Promise<Map<string, Stats>> {
  const rows = (must(await adminDb().rpc("winback_stats", { p_org: orgId }), "the results") ?? []) as Array<Stats & { campaign_id: string }>;
  return new Map(rows.map(({ campaign_id, ...s }) => [campaign_id, { ...s, value: Number(s.value) }]));
}

// ---------------------------------------------------------------------------
// Who can get one
// ---------------------------------------------------------------------------
type Person = Pick<Customer, "id" | "name" | "phone" | "last_service_on" | "marketing_ok_at" | "marketing_ok_source">;
export type Audience = { agreed: number; people: Array<Person & { phone: string; last: string | null }>; leftOut: Array<{ why: string; count: number }> };

/** Why each number or customer can't be texted now. `only` looks up a few people instead of everyone. */
async function blocks(orgId: string, only?: { customers: string[]; phones: string[] }) {
  const db = adminDb();
  const since = ago(REST_DAYS);
  const [stops, team, fresh, wrote, visits, past, booked, texted, members, spam] = await Promise.all([
    pages<{ phone: string }>("the opt-out list", (a, b) => {
      const q = db.from("opt_outs").select("phone").eq("org_id", orgId).eq("channel", "sms");
      return (only ? q.in("phone", only.phones) : q).order("phone").range(a, b);
    }),
    pages<{ phone: string | null }>("the team", (a, b) => db.from("memberships").select("phone").eq("org_id", orgId).order("user_id").range(a, b)),
    pages<Pick<Lead, "phone" | "customer_id">>("recent leads", (a, b) => {
      const q = db.from("leads").select("id, phone, customer_id").eq("org_id", orgId).gte("created_at", since);
      return q.order("id").range(a, b);
    }),
    pages<Pick<Lead, "phone" | "customer_id">>("recent leads", (a, b) => db.from("leads").select("id, phone, customer_id").eq("org_id", orgId).gte("last_inbound_at", since).order("id").range(a, b)),
    pages<{ customer_id: string | null }>("visits", (a, b) => db.from("appointments").select("id, customer_id").eq("org_id", orgId).in("status", ["scheduled", "completed"]).gte("starts_at", since).order("id").range(a, b)),
    pages<{ customer_id: string | null; starts_at: string }>("past visits", (a, b) => {
      const q = db.from("appointments").select("id, customer_id, starts_at").eq("org_id", orgId).eq("status", "completed");
      return (only ? q.in("customer_id", only.customers) : q).order("id").range(a, b);
    }),
    pages<{ customer_id: string | null; booked_at: string }>("booked jobs", (a, b) => {
      const q = db.from("leads").select("id, customer_id, booked_at").eq("org_id", orgId).eq("status", "booked").not("booked_at", "is", null);
      return (only ? q.in("customer_id", only.customers) : q).order("id").range(a, b);
    }),
    pages<{ phone: string }>("earlier campaigns", (a, b) => {
      const q = db.from("winback_texts").select("id, phone").eq("org_id", orgId).gte("sent_at", since);
      return (only ? q.in("phone", only.phones) : q).order("id").range(a, b);
    }),
    membersOf(orgId),
    blockedNumbers(orgId),
  ]);
  const set = (xs: Array<string | null>) => new Set(xs.filter((x): x is string => Boolean(x)));
  const stopped = set(stops.map((x) => x.phone));
  const staff = set(team.map((x) => x.phone));
  const blocked = set((spam ?? []).map((x) => x.phone));
  const recent = [...fresh, ...wrote];
  const busyPhones = set(recent.map((x) => x.phone));
  const busy = set([...recent, ...visits].map((x) => x.customer_id));
  const had = set(texted.map((x) => x.phone));
  const served = new Map<string, string>();
  for (const { customer_id: id, at } of [...past.map((x) => ({ ...x, at: x.starts_at })), ...booked.map((x) => ({ ...x, at: x.booked_at }))]) {
    if (id && at > (served.get(id) ?? "")) served.set(id, at);
  }
  return {
    lastServed: (c: Person) => [c.last_service_on, served.get(c.id)?.slice(0, 10)].filter((x): x is string => Boolean(x)).sort().pop() ?? null,
    why: (c: Person): string | null =>
      !c.phone || !isTextableNumber(c.phone)
        ? "no US or Canadian number"
        : stopped.has(c.phone)
          ? "asked not to be texted"
          : blocked.has(c.phone)
            ? "blocked by your team"
          : staff.has(c.phone)
            ? "on your team"
            : members.has(c.id)
              ? "on a maintenance plan, with its own reminders"
            : busy.has(c.id) || busyPhones.has(c.phone)
              ? "in touch or served in the last 30 days, or has a visit booked"
              : had.has(c.phone)
                ? "had a win-back text in the last 30 days"
                : null,
  };
}

export async function audience(orgId: string): Promise<Audience> {
  const [agreed, b] = await Promise.all([
    pages<Person>("customers", (from, to) =>
      adminDb().from("customers").select("id, name, phone, last_service_on, marketing_ok_at, marketing_ok_source").eq("org_id", orgId).not("marketing_ok_at", "is", null).order("id").range(from, to),
    ),
    blocks(orgId),
  ]);
  const people: Audience["people"] = [];
  const left = new Map<string, number>();
  const seen = new Set<string>();
  for (const c of agreed) {
    const why = b.why(c) ?? (seen.has(c.phone!) ? "same number as another customer" : null);
    if (why) left.set(why, (left.get(why) ?? 0) + 1);
    else {
      seen.add(c.phone!);
      people.push({ ...c, phone: c.phone!, last: b.lastServed(c) });
    }
  }
  return { agreed: agreed.length, people, leftOut: [...left].map(([why, count]) => ({ why, count })) };
}

/** People not served for this many months. Someone with no service date on file is only in "everyone". */
export function notServedFor(people: Audience["people"], months: number, now = new Date()): Audience["people"] {
  if (!months) return people;
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  const before = d.toISOString().slice(0, 10);
  return people.filter((p) => p.last && p.last <= before);
}

// ---------------------------------------------------------------------------
// Starting and stopping
// ---------------------------------------------------------------------------
export async function startCampaign(org: Organization, by: { id: string; name: string }, input: { name: string; body: string; months: number; perDay: number; registered: boolean }): Promise<{ id: string; total: number }> {
  assertFeature(org, "winback");
  const db = adminDb();
  const body = input.body.trim();
  const problem = bodyProblem(body);
  if (problem) throw new UserError(problem);
  if (!MONTHS.some((m) => m.months === input.months) || !(PER_DAY as readonly number[]).includes(input.perDay)) throw new UserError("Pick who to text and how many a day.");
  if (!settingsOf(org).texting.live) throw new UserError("Texting isn't approved for your number yet, so nothing would arrive. Switch it on in Settings → Calls once Twilio approves it.");
  if (!input.registered) throw new UserError("First check that your Twilio registration covers marketing texts, then tick the box.");
  const all = await campaigns(org.id);
  if (!all) throw new UserError("Win-back texts aren't switched on yet.");
  if (all.some((c) => c.status === "sending" || c.status === "paused")) throw new UserError("Another campaign is still open. Wait for it to finish, or stop it first.");
  const people = notServedFor((await audience(org.id)).people, input.months);
  if (!people.length) throw new UserError("Nobody can be texted with this choice.");

  // Paused until everyone is on it, so nothing goes out for a list that's half saved.
  const made = await db
    .from("winback_campaigns")
    .insert({ org_id: org.id, name: input.name.trim().slice(0, 60) || "Win-back", body, months: input.months, per_day: input.perDay, status: "paused", total: people.length, registered_by: by.name, created_by: by.id })
    .select("id")
    .single();
  if (made.error?.code === "23505") throw new UserError("Another campaign is still open. Wait for it to finish, or stop it first.");
  const { id } = must(made, "the campaign") as { id: string };
  try {
    for (let i = 0; i < people.length; i += 500) {
      const rows = people.slice(i, i + 500).map((p) => ({ org_id: org.id, campaign_id: id, customer_id: p.id, phone: p.phone, consent_at: p.marketing_ok_at, consent_source: p.marketing_ok_source ?? null }));
      const { error } = await db.from("winback_texts").insert(rows);
      if (error) throw new Error(`Could not save who to text: ${error.message}`);
    }
    must(await db.from("winback_campaigns").update({ status: "sending" }).eq("id", id), "the campaign");
  } catch (e) {
    await db.from("winback_campaigns").delete().eq("id", id);
    throw e;
  }
  return { id, total: people.length };
}

export async function setCampaign(orgId: string, id: string, to: "sending" | "paused" | "stopped"): Promise<Campaign | null> {
  const from = to === "sending" ? ["paused"] : to === "paused" ? ["sending"] : ["sending", "paused"];
  const rows = must(
    await adminDb()
      .from("winback_campaigns")
      .update({ status: to, pause_reason: null, ...(to === "stopped" ? { ended_at: new Date().toISOString() } : {}) })
      .eq("org_id", orgId)
      .eq("id", id)
      .in("status", from)
      .select("*"),
    "the campaign",
  ) as Campaign[] | null;
  if (rows?.[0] && to === "stopped") must(await adminDb().from("winback_texts").update({ status: "skipped", reason: "campaign stopped" }).eq("campaign_id", id).eq("status", "pending"), "the campaign");
  return rows?.[0] ?? null;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------
/** Sends what's due, a few per business. Called every minute; safe if two runs overlap. */
export async function sendWinbacks(until = Date.now() + 20_000): Promise<{ sent: number }> {
  const res = await adminDb().from("winback_campaigns").select("*").eq("status", "sending").order("created_at", { ascending: true }).limit(PAGE);
  if (notThereYet(res.error)) return { sent: 0 };
  let sent = 0;
  for (const c of (must(res, "the campaigns") ?? []) as Campaign[]) {
    if (Date.now() > until) break;
    // One business's trouble must not hold up the others.
    sent += await sendSome(c, until).catch(async (e) => {
      await captureError(e, { kind: "cron", route: "winback", orgId: c.org_id });
      return 0;
    });
  }
  return { sent };
}

const setText = async (id: string, patch: Partial<WinbackText>) => void must(await adminDb().from("winback_texts").update(patch).eq("id", id), "the text");

async function sendSome(c: Campaign, until: number): Promise<number> {
  const db = adminDb();
  const now = new Date();
  const stuck = must(
    await db.from("winback_texts").update({ status: "failed", reason: "We couldn't tell if this one was sent, so it wasn't tried again" }).eq("campaign_id", c.id).eq("status", "sending").lt("claimed_at", new Date(now.getTime() - STUCK_MS).toISOString()).select("id"),
    "the campaign",
  ) as unknown[] | null;
  if (stuck?.length) await captureError(new Error(`${stuck.length} win-back texts were left half sent`), { kind: "cron", route: "winback", orgId: c.org_id });

  const org = await loadOrg(c.org_id);
  const settings = settingsOf(org);
  if (org.automation_paused || !hasFeature(org, "winback") || !settings.texting.live || !mayTextNow(now, org.timezone, settings)) return 0;

  const last = must(await db.from("winback_texts").select("sent_at").eq("campaign_id", c.id).gte("sent_at", ago(1)).order("sent_at", { ascending: false }).limit(c.per_day), "today's texts") as Array<{ sent_at: string }> | null;
  const today = (last ?? []).filter((t) => sameDay(new Date(t.sent_at), now, org.timezone)).length;
  const room = Math.min(perMinute(c.per_day), c.per_day - today);
  if (room <= 0) return 0;

  let sent = 0;
  // People who can't be texted any more don't use up a place, but a run looks at a limited number of them.
  for (let looked = 0; sent < room && looked < 200 && Date.now() < until; ) {
    const next = (must(await db.from("winback_texts").select("*").eq("campaign_id", c.id).eq("status", "pending").order("id").limit(Math.max(room - sent, 20)), "who's next") ?? []) as WinbackText[];
    if (!next.length) {
      const open = must(await db.from("winback_texts").select("id").eq("campaign_id", c.id).eq("status", "sending").limit(1), "the campaign") as unknown[] | null;
      if (!open?.length) must(await db.from("winback_campaigns").update({ status: "done", ended_at: new Date().toISOString() }).eq("id", c.id).eq("status", "sending"), "the campaign");
      return sent;
    }
    looked += next.length;
    const ids = next.map((t) => t.customer_id);
    const [found, b] = await Promise.all([
      db.from("customers").select("id, name, phone, last_service_on, marketing_ok_at, marketing_ok_source").eq("org_id", c.org_id).in("id", ids),
      blocks(c.org_id, { customers: ids, phones: next.map((t) => t.phone) }),
    ]);
    const people = new Map(((must(found, "customers") ?? []) as Person[]).map((p) => [p.id, p]));
    for (const t of next) {
      if (sent >= room || Date.now() >= until) return sent;
      const p = people.get(t.customer_id);
      const why = !p?.marketing_ok_at ? "no longer agrees to marketing texts" : p.phone !== t.phone ? "their number changed" : b.why(p);
      if (why) {
        await setText(t.id, { status: "skipped", reason: why });
        continue;
      }
      // Someone may have pressed Pause or Stop a moment ago.
      const live = must(await db.from("winback_campaigns").select("status").eq("id", c.id).maybeSingle(), "the campaign") as { status: string } | null;
      if (live?.status !== "sending") return sent;
      const mine = must(await db.from("winback_texts").update({ status: "sending", claimed_at: new Date().toISOString(), attempts: t.attempts + 1 }).eq("id", t.id).eq("status", "pending").select("id"), "the text") as unknown[] | null;
      if (!mine?.length) continue; // another run has it
      const body = winbackText(c.body, org.name, p!.name);
      let res;
      try {
        res = await sendSms({ to: t.phone, from: org.sms_number, body, orgId: org.id });
      } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        if (e instanceof ProviderError && e.retryable && t.attempts < 4) {
          await setText(t.id, { status: "pending", reason });
          return sent; // Twilio is having trouble: leave it a minute
        }
        await setText(t.id, { status: "failed", reason });
        if (e instanceof ProviderError && e.retryable) await pause(c, reason);
        else if (!(e instanceof ProviderError)) throw e;
        else await checkHealth(c);
        return sent;
      }
      await setText(t.id, { status: "sent", sent_at: new Date().toISOString(), provider_id: res.providerId, reason: null });
      sent++;
      const { error } = await db.from("messages").insert({ org_id: org.id, lead_id: null, direction: "outbound", channel: "sms", audience: "customer", to_addr: t.phone, from_addr: org.sms_number, body, status: res.status, provider_id: res.providerId, automated: true });
      if (error) await captureError(new Error(`Win-back text sent but not in the message log: ${error.message}`), { kind: "cron", route: "winback", orgId: org.id });
    }
  }
  return sent;
}

async function pause(c: Pick<Campaign, "id" | "org_id" | "name">, reason: string) {
  const rows = must(await adminDb().from("winback_campaigns").update({ status: "paused", pause_reason: reason.slice(0, 300) }).eq("id", c.id).eq("status", "sending").select("id"), "the campaign") as unknown[] | null;
  // Only the run that paused it says so.
  if (rows?.length) await raiseAlert({ orgId: c.org_id, severity: "error", kind: "winback_paused", message: `Win-back texts "${c.name}" are paused because texts aren't getting through. Last reason: ${reason.slice(0, 200)}` });
}

/** Many texts bouncing hurts the number that missed-call texts go out from, so stop and tell someone. */
async function checkHealth(c: Pick<Campaign, "id" | "org_id" | "name">) {
  const recent = (must(await adminDb().from("winback_texts").select("status, reason").eq("campaign_id", c.id).in("status", ["sent", "failed"]).order("claimed_at", { ascending: false }).limit(20), "recent texts") ?? []) as Array<{ status: string; reason: string | null }>;
  if (shouldPause(recent)) await pause(c, recent.find((r) => r.status === "failed")?.reason ?? "texts failed");
}

/** A delivery report. True when the text was a win-back one: it's counted there, not raised as an alert per person. */
export async function winbackUndelivered(orgId: string, providerId: string, error: string | null): Promise<boolean> {
  const res = await adminDb().from("winback_texts").update({ status: "failed", reason: error ?? "Not delivered" }).eq("org_id", orgId).eq("provider_id", providerId).select("campaign_id");
  if (notThereYet(res.error)) return false;
  const row = (must(res, "the text") as Array<{ campaign_id: string }> | null)?.[0];
  if (!row) return false;
  const c = must(await adminDb().from("winback_campaigns").select("*").eq("id", row.campaign_id).maybeSingle(), "the campaign") as Campaign | null;
  if (c?.status === "sending") await checkHealth(c);
  return true;
}

// ---------------------------------------------------------------------------
// Answers
// ---------------------------------------------------------------------------
type LastText = Pick<WinbackText, "id" | "campaign_id" | "customer_id" | "sent_at"> & { name: string | null; address: string | null };

/** The win-back text this person got in the last 30 days, if any, and who we know them as. Never throws: an answer must always get through. */
export async function lastWinback(orgId: string, phone: string): Promise<LastText | null> {
  try {
    const res = await adminDb().from("winback_texts").select("id, campaign_id, customer_id, sent_at").eq("org_id", orgId).eq("phone", phone).gte("sent_at", ago(REST_DAYS)).order("sent_at", { ascending: false }).limit(1);
    if (notThereYet(res.error)) return null;
    const t = (must(res, "their win-back text") as LastText[] | null)?.[0];
    if (!t) return null;
    const c = must(await adminDb().from("customers").select("name, address").eq("id", t.customer_id).maybeSingle(), "their record") as Pick<Customer, "name" | "address"> | null;
    return { ...t, name: c?.name ?? null, address: c?.address ?? null };
  } catch (e) {
    await captureError(e, { kind: "server", route: "winback:reply", orgId });
    return null;
  }
}

async function answered(orgId: string, t: LastText, answer: "reply" | "no" | "stop") {
  const { error } = await adminDb().from("winback_texts").update({ answer, answered_at: new Date().toISOString() }).eq("id", t.id);
  if (error) await captureError(new Error(`Could not save an answer: ${error.message}`), { kind: "server", route: "winback:reply", orgId });
}

/** They opted out, or the number is someone else's: the yes to marketing texts is gone, whatever happens later. */
async function forgetConsent(orgId: string, phone: string) {
  const { error } = await adminDb().from("customers").update({ marketing_ok_at: null, marketing_ok_source: null }).eq("org_id", orgId).eq("phone", phone).not("marketing_ok_at", "is", null);
  if (error && !notThereYet(error) && error.code !== "PGRST204") await captureError(new Error(`Could not remove marketing consent: ${error.message}`), { kind: "server", route: "winback:reply", orgId });
}

export async function winbackStopped(orgId: string, phone: string) {
  await forgetConsent(orgId, phone);
  const t = await lastWinback(orgId, phone);
  if (t) await answered(orgId, t, "stop");
}

/** "No thanks" to a win-back text is an answer, not an enquiry: count it and leave everyone in peace. */
export async function winbackDeclined(orgId: string, phone: string, t: LastText | null, body: string): Promise<boolean> {
  if (!t || !isPlainNo(body)) return false;
  await answered(orgId, t, "no");
  if (isWrongNumber(body)) await forgetConsent(orgId, phone);
  return true;
}

/**
 * Their answer became a lead: show the team what it answers. Returns true for a bare "yes", which needs
 * a call, not "what do you need help with?".
 */
export async function winbackAnswered(lead: Lead, t: LastText | null, body: string): Promise<boolean> {
  if (!t) return false;
  try {
    await answered(lead.org_id, t, "reply");
    const c = must(await adminDb().from("winback_campaigns").select("name, body").eq("id", t.campaign_id).maybeSingle(), "the campaign") as Pick<Campaign, "name" | "body"> | null;
    const org = await loadOrg(lead.org_id);
    if (c) await logEvent(lead, "winback_answered", { campaign: t.campaign_id, name: c.name, text: winbackText(c.body, org.name, lead.name), sent_at: t.sent_at });
  } catch (e) {
    await captureError(e, { kind: "server", route: "winback:reply", orgId: lead.org_id });
  }
  return isPlainYes(body);
}

