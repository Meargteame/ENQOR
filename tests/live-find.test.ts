/**
 * Off by default: LIVE_FIND=1 npx vitest run tests/live-find.test.ts
 * Searches real cities with the real list, then reads a sample of the companies' own websites, and
 * prints what share has each way to be reached. Contacts nobody.
 */
import { appendFileSync } from "node:fs";
import { expect, it } from "vitest";
import { searchPlaces, type PlaceResult } from "@/lib/sales/places";
import { readWebsite } from "@/lib/sales/website";

const CITIES = ["Phoenix, AZ", "Austin, TX", "Tampa, FL", "Columbus, OH", "Boise, ID"];
const SAMPLE = 40;
const AT_ONCE = 10;

it.skipIf(!process.env.LIVE_FIND)("finds companies that can be reached in real cities", async () => {
  const lines = ["| City | Companies | Phone | Website | Email | Contact form | Any email or form | Photo | WhatsApp | Websites read |", "|---|---|---|---|---|---|---|---|---|---|"];
  const missed: Record<string, number> = {};
  for (const city of CITIES) {
    const all: PlaceResult[] = [];
    let page: string | undefined;
    do { const r = await searchPlaces(city, page); expect(r.error).toBeUndefined(); all.push(...r.results); page = r.next ?? undefined; } while (page);
    // Every nth company, so the sample isn't only the easy ones at the top.
    const step = Math.max(1, Math.floor(all.length / SAMPLE));
    const sample = all.filter((_, i) => i % step === 0).slice(0, SAMPLE);
    const read: Array<{ p: PlaceResult; s: Awaited<ReturnType<typeof readWebsite>> }> = [];
    for (let i = 0; i < sample.length; i += AT_ONCE) read.push(...(await Promise.all(sample.slice(i, i + AT_ONCE).map(async (p) => ({ p, s: await readWebsite(p.website) })))));
    for (const r of read) if (r.s.why) missed[r.s.why] = (missed[r.s.why] ?? 0) + 1;
    const share = (f: (r: (typeof read)[number]) => unknown) => `${Math.round((100 * read.filter(f).length) / Math.max(1, read.length))}%`;
    const email = (r: (typeof read)[number]) => r.s.email ?? r.p.email;
    lines.push(`| ${city} | ${all.length} | ${share((r) => r.p.phone ?? r.s.phone)} | ${share((r) => r.p.website)} | ${share(email)} | ${share((r) => r.s.form)} | ${share((r) => email(r) ?? r.s.form)} | ${share((r) => r.s.photo)} | ${share((r) => r.s.whatsapp)} | ${read.filter((r) => r.s.ok).length} of ${read.filter((r) => r.p.website).length} |`);
  }
  lines.push("", `Websites not read: ${Object.entries(missed).map(([k, n]) => `${k} ${n}`).join(", ") || "none"}.`);
  const text = `Shares are of ${SAMPLE} companies per city.\n\n${lines.join("\n")}\n`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}, 600_000);
