import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encryption for per-business secrets we must be able to read back (webhook signing secrets,
 * provider credentials, R.3). AES-256-GCM.
 *
 * Keys (32 bytes, base64):
 *   INTEGRATIONS_ENCRYPTION_KEY           encrypts everything new
 *   INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS  optional; still decrypts values saved under the old key
 *
 * Stored format: "v2:<kid>:" + base64url(iv[12] | tag[16] | ciphertext), where kid is the first
 * 8 hex chars of sha256(key), so we know which key to use and when a value needs re-encrypting.
 * Older "v1:" values (no kid) are tried against the current key, then the previous one.
 *
 * Rotate: set the new key as INTEGRATIONS_ENCRYPTION_KEY and the old one as ..._PREVIOUS, deploy,
 * run reencryptAll() (credentials.ts), then remove ..._PREVIOUS.
 *
 * Generate a key with:  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 */

type Key = { kid: string; key: Buffer };

function parseKey(name: string, required: boolean): Key | null {
  const raw = process.env[name];
  if (!raw) {
    if (required) throw new Error(`Missing environment variable ${name}`);
    return null;
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error(`${name} must be 32 bytes, base64-encoded`);
  return { kid: createHash("sha256").update(key).digest("hex").slice(0, 8), key };
}

const current = () => parseKey("INTEGRATIONS_ENCRYPTION_KEY", true)!;
const previous = () => parseKey("INTEGRATIONS_ENCRYPTION_KEY_PREVIOUS", false);

export function hasEncryptionKey(): boolean {
  try {
    current();
    return true;
  } catch {
    return false;
  }
}

export function currentKeyId(): string {
  return current().kid;
}

export function encryptSecret(plain: string): string {
  const { kid, key } = current();
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v2:${kid}:` + Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
}

function open(key: Buffer, payload: string): string {
  const buf = Buffer.from(payload, "base64url");
  const d = createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString("utf8");
}

export function decryptSecret(stored: string): string {
  const keys = [current(), previous()].filter(Boolean) as Key[];
  if (stored.startsWith("v2:")) {
    const [, kid, payload] = stored.split(":");
    const k = keys.find((x) => x.kid === kid);
    if (!k) throw new Error("Secret was encrypted with a key this server doesn't have");
    return open(k.key, payload);
  }
  if (stored.startsWith("v1:")) {
    for (const k of keys) {
      try {
        return open(k.key, stored.slice(3));
      } catch {
        /* try the next key */
      }
    }
    throw new Error("Couldn't decrypt secret with any configured key");
  }
  throw new Error("Unknown secret format");
}

/** True when a stored value isn't under the current key (or uses the old format). */
export function needsReencrypt(stored: string): boolean {
  return !stored.startsWith(`v2:${current().kid}:`);
}
