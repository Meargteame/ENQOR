import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Most tables have two foreign keys to leads and customers (the plain one and the same-business one),
 * so PostgREST refuses `leads(name)` as ambiguous (PGRST201). A joined lookup must name its key:
 * `leads!jobs_lead_id_fkey(name)`. The Activity page once showed zeros because of this.
 */
const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));

describe("joined lookups", () => {
  it("name the foreign key they follow", () => {
    const unnamed = files("src").flatMap((f) =>
      // winback_texts has a single key to customers, so it needs no name.
      readFileSync(f, "utf8")
        .split("\n")
        .filter((l) => /["'`][^"'`]*, ?(?:leads|customers)\([a-z_*]/.test(l) && !l.includes("winback_texts"))
        .map((l) => `${f}: ${l.trim()}`),
    );
    expect(unnamed).toEqual([]);
  });
});
