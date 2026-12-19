/** In production Next.js hides error messages; a UserError's message travels in its digest instead. */
import { describe, expect, it } from "vitest";
import { UserError, isUserError, userMessageFromDigest } from "@/lib/errors";

describe("user-facing error messages survive production builds", () => {
  it("a UserError carries its message in the digest, and only it is shown", () => {
    const e = new UserError('Hours "8:00-5:00" close before they open. Use 17:00 & try again.');
    expect(isUserError(e)).toBe(true);
    expect(userMessageFromDigest(e.digest)).toBe('Hours "8:00-5:00" close before they open. Use 17:00 & try again.');
  });

  it("any other error stays hidden", () => {
    expect(userMessageFromDigest("2338491233")).toBeNull();
    expect(userMessageFromDigest(undefined)).toBeNull();
    expect(userMessageFromDigest("enqor-user:%E0%A4%A")).toBeNull(); // malformed: hidden, not a crash
  });
});
