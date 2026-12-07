/**
 * An error meant for the person using the app ("Pick a day", "Only owners and admins can do this").
 * Error monitoring ignores these: they're answers, not bugs.
 */
export class UserError extends Error {
  readonly expected = true;
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

export const isUserError = (e: unknown): boolean =>
  e instanceof UserError || (typeof e === "object" && e !== null && (e as { expected?: unknown }).expected === true);
