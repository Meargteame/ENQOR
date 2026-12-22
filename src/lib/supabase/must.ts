/**
 * Unwraps a lookup, throwing when the database couldn't answer. Without it an error looks the same as
 * "no such row", and the job runner would skip a message for good ("lead deleted") over a brief outage.
 * A thrown lookup is retried like any other failure.
 */
export function must<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`Could not check ${what}: ${res.error.message}`);
  return res.data;
}
