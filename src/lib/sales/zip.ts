/**
 * The first file in a zip, for the finished lists GitHub hands over. Reads the zip's own table of
 * contents, so it works whether or not sizes are repeated in front of the file. Not a general unzipper.
 */
import { inflateRawSync } from "node:zlib";

export function firstFile(zip: Buffer, max: number): Buffer | null {
  let end = zip.length - 22;
  while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return null;
  const dir = zip.readUInt32LE(end + 16);
  if (dir + 46 > zip.length || zip.readUInt32LE(dir) !== 0x02014b50) return null;
  const method = zip.readUInt16LE(dir + 10), size = zip.readUInt32LE(dir + 20), at = zip.readUInt32LE(dir + 42);
  if (at + 30 > zip.length || zip.readUInt32LE(at) !== 0x04034b50) return null;
  const from = at + 30 + zip.readUInt16LE(at + 26) + zip.readUInt16LE(at + 28);
  const body = zip.subarray(from, from + size);
  if (body.length !== size || size > max) return null;
  if (method === 0) return body;
  if (method !== 8) return null;
  try { return inflateRawSync(body, { maxOutputLength: max }); } catch { return null; }
}
