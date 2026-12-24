/**
 * The operator's own Gmail: sends one email, and looks for answers from companies they emailed. It asks
 * Google for sending and reading, never for changing or deleting mail. The permission is kept only in
 * the operator's browser, encrypted, and never in the database. So nothing on the server can send or
 * read by itself, on a timer or while they're away.
 */
import "server-only";
import { createHash } from "node:crypto";
import { env } from "@/lib/env";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/integrations/crypto";

export const GMAIL_COOKIE = "enqor_gmail";
export const STATE_COOKIE = "enqor_gmail_state";
export const SEND_SCOPE = "https://www.googleapis.com/auth/gmail.send";
export const READ_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

const id = () => process.env.GMAIL_CLIENT_ID ?? "";
const secret = () => process.env.GMAIL_CLIENT_SECRET ?? "";
/** The two values from Google are in Vercel, so the Connect button can work. */
export const gmailReady = () => !!id() && !!secret() && hasEncryptionKey();
export const returnUrl = () => `${env.baseUrl()}/crm/gmail/done`;
export const cookieOptions = (maxAge: number) => ({ httpOnly: true, secure: env.baseUrl().startsWith("https:"), sameSite: "lax" as const, path: "/crm", maxAge });

export function consentUrl(state: string): string {
  const q = new URLSearchParams({ client_id: id(), redirect_uri: returnUrl(), response_type: "code", scope: `openid email ${SEND_SCOPE} ${READ_SCOPE}`, access_type: "offline", prompt: "select_account consent", state });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

/** `reads` is false when they only allowed sending: then answers are marked by hand. */
export type Gmail = { email: string; refresh: string; reads: boolean };
/** Sealed for one operator: another account on the same computer can't use it. */
export const seal = (g: Gmail, operator: string) => encryptSecret(JSON.stringify({ ...g, operator }));
export function unseal(value: string | undefined, operator: string): Gmail | null {
  if (!value) return null;
  try {
    const v = JSON.parse(decryptSecret(value)) as Gmail & { operator: string };
    return v.operator === operator && v.email && v.refresh ? { email: v.email, refresh: v.refresh, reads: v.reads === true } : null;
  } catch {
    return null;
  }
}

const post = (url: string, body: Record<string, string>) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body), signal: AbortSignal.timeout(10_000), cache: "no-store" });

export type Connected = { ok: true; gmail: Gmail } | { ok: false; why: "refused" | "scope" | "personal" };
/** Google sent the operator back with a code: swap it for the permission. */
export async function finishConnect(code: string): Promise<Connected> {
  const res = await post(TOKEN_URL, { client_id: id(), client_secret: secret(), code, grant_type: "authorization_code", redirect_uri: returnUrl() });
  const t = (await res.json().catch(() => ({}))) as { refresh_token?: string; scope?: string; id_token?: string };
  if (!res.ok || !t.refresh_token || !t.id_token) return { ok: false, why: "refused" };
  // The box for sending can be left unticked on Google's page.
  if (!t.scope?.split(" ").includes(SEND_SCOPE)) return { ok: false, why: "scope" };
  // Straight from Google over https, so its contents can be read as they are.
  let email = "";
  try { email = String((JSON.parse(Buffer.from(t.id_token.split(".")[1], "base64url").toString("utf8")) as { email?: string }).email ?? "").toLowerCase(); } catch { /* handled below */ }
  // Sales emails go from a personal Gmail only, never from a work or school account.
  if (!/@(gmail|googlemail)\.com$/.test(email)) { await revoke(t.refresh_token); return { ok: false, why: "personal" }; }
  return { ok: true, gmail: { email, refresh: t.refresh_token, reads: t.scope.split(" ").includes(READ_SCOPE) } };
}
export async function revoke(refresh: string) {
  await post("https://oauth2.googleapis.com/revoke", { token: refresh }).catch(() => undefined);
}

const access = new Map<string, { token: string; until: number }>();
async function accessToken(refresh: string): Promise<string | null> {
  const key = createHash("sha256").update(refresh).digest("hex");
  const had = access.get(key);
  if (had && had.until > Date.now()) return had.token;
  const res = await post(TOKEN_URL, { client_id: id(), client_secret: secret(), refresh_token: refresh, grant_type: "refresh_token" });
  if (!res.ok) {
    if (res.status >= 500) throw new Error("google down");
    return null;
  }
  const t = (await res.json()) as { access_token: string; expires_in: number };
  access.set(key, { token: t.access_token, until: Date.now() + (t.expires_in - 120) * 1000 });
  return t.access_token;
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
/** Plain characters stay as they are; anything else is written the way mail headers need (RFC 2047), in short pieces. */
const header = (s: string) => {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const parts: string[] = [];
  let part = "";
  for (const ch of s) { if (Buffer.byteLength(part + ch) > 42) { parts.push(part); part = ""; } part += ch; }
  return [...parts, part].map((p) => `=?UTF-8?B?${b64(p)}?=`).join("\r\n ");
};
export type Outgoing = { to: string; subject: string; body: string; /** Set when it answers one of theirs, so it lands in the same conversation. */ answers?: { thread: string; ref: string | null } };
export function buildMessage(m: Outgoing & { from: string }): string {
  const ref = m.answers?.ref ?? "";
  if (/[\r\n]/.test(m.from + m.to + m.subject + ref)) throw new Error("line break in a header");
  return [
    `From: ${m.from}`,
    `To: ${m.to}`,
    `Subject: ${header(m.subject)}`,
    ...(m.answers ? (ref ? [`In-Reply-To: ${ref}`, `References: ${ref}`] : []) : [`List-Unsubscribe: <mailto:${m.from}?subject=no%20thanks>`]),
    "MIME-Version: 1.0",
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    b64(m.body.replace(/\r?\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n"),
  ].join("\r\n");
}

/** `no`: it certainly didn't go. `unsure`: Google didn't answer clearly, so it may have gone. */
export type Sent = { ok: true } | { ok: false; sure: "no" | "unsure"; why: "reconnect" | "limit" | "address" | "other" };
export async function sendOne(g: Gmail, m: Outgoing): Promise<Sent> {
  let token: string | null;
  try { token = await accessToken(g.refresh); } catch { return { ok: false, sure: "no", why: "other" }; }
  if (!token) return { ok: false, sure: "no", why: "reconnect" };
  const raw = Buffer.from(buildMessage({ from: g.email, ...m }), "utf8").toString("base64url");
  let res: Response;
  try {
    res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify({ raw, ...(m.answers ? { threadId: m.answers.thread } : {}) }), signal: AbortSignal.timeout(20_000), cache: "no-store",
    });
  } catch {
    return { ok: false, sure: "unsure", why: "other" };
  }
  if (res.ok) return { ok: true };
  if (res.status >= 500) return { ok: false, sure: "unsure", why: "other" };
  const text = await res.text().catch(() => "");
  if (res.status === 401) { access.clear(); return { ok: false, sure: "no", why: "reconnect" }; }
  if (res.status === 429 || /limit|quota/i.test(text)) return { ok: false, sure: "no", why: "limit" };
  return { ok: false, sure: "no", why: res.status === 400 && /recipient|\bto\b|address/i.test(text) ? "address" : "other" };
}

// ---------------------------------------------------------------------------
// Reading answers
// ---------------------------------------------------------------------------
type Part = { mimeType?: string; headers?: Array<{ name: string; value: string }>; body?: { data?: string }; parts?: Part[] };
export type Incoming = { id: string; thread: string; from: string; fromName: string; subject: string; at: string; ref: string | null; auto: boolean; bounce: boolean; text: string };

export class GmailReadError extends Error { constructor(public reconnect: boolean) { super("gmail"); } }
async function read<T>(g: Gmail, path: string): Promise<T> {
  const token = await accessToken(g.refresh).catch(() => undefined);
  if (!token) throw new GmailReadError(token === null);
  const res = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000), cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new GmailReadError(res?.status === 401 || res?.status === 403);
  return (await res.json()) as T;
}

const decoded = (p: Part) => Buffer.from(p.body?.data ?? "", "base64url").toString("utf8");
const flatten = (p: Part): Part[] => [p, ...(p.parts ?? []).flatMap(flatten)];
export function parseMessage(m: { id: string; threadId: string; internalDate?: string; payload?: Part }): Incoming {
  const head = (n: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === n)?.value ?? "";
  const parts = m.payload ? flatten(m.payload) : [];
  const plain = parts.filter((p) => p.mimeType === "text/plain" && p.body?.data).map(decoded).join("\n");
  const html = plain ? "" : parts.filter((p) => p.mimeType === "text/html" && p.body?.data).map(decoded).join("\n");
  const from = head("from");
  const address = (from.match(/<([^<>\s]+@[^<>\s]+)>/)?.[1] ?? from.match(/[^\s<>"]+@[^\s<>"]+/)?.[0] ?? "").toLowerCase();
  const ref = head("message-id").trim();
  return {
    id: m.id, thread: m.threadId, from: address, fromName: from.replace(/<[^>]*>/, "").replace(/"/g, "").trim(), subject: head("subject").replace(/[\r\n]+/g, " ").trim(),
    at: new Date(Number(m.internalDate) || Date.now()).toISOString(), ref: /^<[^<>\s]+>$/.test(ref) ? ref : null,
    auto: (!!head("auto-submitted") && !/^no$/i.test(head("auto-submitted"))) || !!head("x-autoreply") || /^(automatic reply|auto(matic)?[- ]?reply|out of (the )?office)/i.test(head("subject")),
    bounce: /^(mailer-daemon|postmaster)@/.test(address),
    text: plain || html.replace(/<(style|script|head)\b[\s\S]*?<\/\1>/gi, " ").replace(/<blockquote[\s\S]*$/i, " ").replace(/<(br|\/p|\/div|\/tr|\/li)\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/[ \t]+/g, " "),
  };
}

/** Messages that fit these searches, newest first. Only what's asked for is opened, never the rest of the mailbox. */
export async function findMessages(g: Gmail, searches: string[], seen: Set<string>, max = 60): Promise<Incoming[]> {
  const ids = new Set<string>();
  for (const q of searches) {
    const r = await read<{ messages?: Array<{ id: string }> }>(g, `messages?maxResults=50&q=${encodeURIComponent(q)}`);
    for (const m of r.messages ?? []) if (!seen.has(m.id)) ids.add(m.id);
  }
  const list = [...ids].slice(0, max), out: Incoming[] = [];
  for (let i = 0; i < list.length; i += 8) out.push(...(await Promise.all(list.slice(i, i + 8).map((id) => read<Parameters<typeof parseMessage>[0]>(g, `messages/${id}?format=full`)))).map(parseMessage));
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
