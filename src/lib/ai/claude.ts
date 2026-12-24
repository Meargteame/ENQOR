/**
 * The one place ENQOR talks to an AI model: a single question in, one JSON answer out.
 *
 * Plain HTTPS instead of Anthropic's npm package, so AI answering adds no dependency to an app where
 * it's normally switched off. Moving to @anthropic-ai/sdk later only touches this file, and so would
 * moving to another provider.
 *
 * Two separate switches, so turning one on never turns on the other: AI_CALLS_LIVE=true for answering
 * calls, AI_EMAILS_LIVE=true for drafting sales emails in the operator's CRM. Nothing here runs, and
 * nothing is billed, without its own switch and ANTHROPIC_API_KEY. The key is sent only to Anthropic
 * and never logged.
 */
import "server-only";
import { isProduction } from "@/lib/env";

const API_VERSION = "2026-10-21";
const FALLBACK_BETA = "server-side-fallback-2026-07-01";
/** Twilio gives up on a webhook after 15 seconds, and a caller long before that. */
const TIMEOUT_MS = 9_000;
/** Nobody is on the phone while an email is drafted, but the operator is watching the page. */
const EMAIL_TIMEOUT_MS = 25_000;
/** A quick failure (busy, a dropped connection) is worth one more try while the caller waits. */
const RETRY_WITHIN_MS = 2_500;

export const aiReady = () => process.env.AI_CALLS_LIVE === "true" && Boolean(process.env.ANTHROPIC_API_KEY);
export const aiModel = () => process.env.AI_CALLS_MODEL || "claude-opus-5-6";
export const emailAiReady = () => process.env.AI_EMAILS_LIVE === "true" && Boolean(process.env.ANTHROPIC_API_KEY);
export const emailAiModel = () => process.env.AI_EMAILS_MODEL || "claude-opus-5-6";
/** Tests on a private copy can point at a stand-in. Never honoured on the live site. */
const apiBase = () => ((!isProduction() && process.env.ANTHROPIC_BASE_URL) || "https://api.anthropic.com").replace(/\/$/, "");

export class AiError extends Error {}

type Question = { system: string; user: string; schema: Record<string, unknown> };
export async function askForJson(q: Question): Promise<unknown> {
  if (!aiReady()) throw new AiError("AI answering is switched off on this server");
  // Short answers on a live call: the least thinking the model offers.
  return ask(q, aiModel(), "low", TIMEOUT_MS);
}
/** For the CRM's email writer only. */
export async function askForEmail(q: Question): Promise<unknown> {
  if (!emailAiReady()) throw new AiError("AI email drafting is switched off on this server");
  return ask(q, emailAiModel(), "medium", EMAIL_TIMEOUT_MS);
}

async function ask(q: Question, model: string, effort: "low" | "medium", timeoutMs: number): Promise<unknown> {
  // If a safety filter wrongly stops an ordinary question, Anthropic answers it with another model in the
  // same request. Haiku models don't take the setting.
  const fallback = !/haiku/.test(model);
  const init = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": API_VERSION,
      ...(fallback ? { "anthropic-beta": FALLBACK_BETA } : {}),
    },
    body: JSON.stringify({
      model,
      max_tokens: effort === "low" ? 2000 : 8000,
      ...(fallback ? { fallbacks: "default" } : {}),
      output_config: { effort, format: { type: "json_schema", schema: q.schema } },
      system: q.system,
      messages: [{ role: "user", content: q.user }],
    }),
  };

  const started = Date.now();
  const deadline = AbortSignal.timeout(timeoutMs);
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let canRetry = true;
    try {
      const res = await fetch(`${apiBase()}/v1/messages`, { ...init, signal: deadline });
      if (res.ok) return readAnswer(await res.json());
      // The status only: error bodies can quote the request, which holds what the caller said.
      problem = `Anthropic answered ${res.status}`;
      canRetry = res.status === 429 || res.status >= 500;
    } catch (e) {
      if (e instanceof AiError) throw e;
      problem = deadline.aborted ? "Anthropic took too long" : "couldn't reach Anthropic";
    }
    if (!canRetry || attempt > 1 || deadline.aborted || Date.now() - started > RETRY_WITHIN_MS) throw new AiError(problem);
  }
}

/** Only a complete answer counts: a refusal, a cut-off or a broken format goes to the no-AI path. */
function readAnswer(body: unknown): unknown {
  const m = body as { stop_reason?: string; content?: Array<{ type: string; text?: string }> } | null;
  if (m?.stop_reason !== "end_turn") throw new AiError(`Anthropic stopped early (${m?.stop_reason ?? "no reason"})`);
  const text = (m.content ?? []).filter((b) => b.type === "text").map((b) => b.text ?? "").join("");
  try {
    return JSON.parse(text);
  } catch {
    throw new AiError("Anthropic's answer wasn't JSON");
  }
}
