/**
 * Off by default: LIVE_LIST_RUN=<run id> GITHUB_LISTS_TOKEN=<key> npx vitest run tests/live-lists.test.ts
 * Fetches a finished list from GitHub the way the app does, to check the real download and its format.
 */
import { expect, it, vi } from "vitest";
import { fetchMade } from "@/lib/sales/lists";

vi.mock("@/lib/supabase/admin", () => ({ adminDb: () => { throw new Error("not used here"); } }));

it.skipIf(!process.env.LIVE_LIST_RUN)("reads a real finished list from GitHub", async () => {
  const made = await fetchMade({ id: Number(process.env.LIVE_LIST_RUN) });
  const rows = Object.values(made.states).flat();
  console.log(`${rows.length} of ${made.total} companies read, release ${made.index?.release}, states ${Object.keys(made.states)}, mostly ${made.made_of[0]}`);
  expect(rows.length).toBe(made.total);
  expect(rows.length).toBeGreaterThan(1000);
}, 60_000);
