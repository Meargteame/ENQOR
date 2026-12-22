/**
 * R-3: voicemail. After a missed call the caller may leave a message; Twilio records it (up to 2 min)
 * and transcribes it. Both land on the lead's timeline as one "voicemail" event, the team gets an
 * alert with the transcript, and an urgent-sounding voicemail flags the lead urgent.
 *
 * Flow (all webhooks signature-checked, see /api/twilio/voice/voicemail):
 *   1. missedCallTwiml   "Sorry we missed your call… or leave a message after the beep." + <Record>
 *   2. Record action     RecordingUrl + RecordingDuration → saveVoicemail (event + delayed staff alert)
 *   3. transcribeCallback TranscriptionText → saveTranscript (fills the event in; may flag urgent)
 *   4. staff alert       runs ~90 s after the recording so the transcript is usually there by then.
 * Nothing new in the database: the voicemail lives in lead_events.data.
 */
import "server-only";
import twilio from "twilio";
import { env } from "@/lib/env";
import { adminDb } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/must";
import { resolveSettings } from "@/lib/settings";
import type { Lead, Organization } from "@/lib/types";
import { isWithheldNumber, urgentReason } from "@/lib/workflows/rules";
import { enqueue, logEvent, startUrgentClock } from "@/lib/workflows/engine";

export const VOICEMAIL_MAX_SECONDS = 120;
/** Twilio only transcribes recordings longer than 2 s and shorter than 120 s. */
const transcribable = (seconds: number) => seconds > 2 && seconds < VOICEMAIL_MAX_SECONDS;
/** How long the team alert waits for the transcript. */
export const ALERT_DELAY_MS = 90_000;

export type VoicemailData = {
  call_sid: string;
  recording_sid: string | null;
  recording_url: string;
  seconds: number;
  transcript: string | null;
  transcript_status: "pending" | "completed" | "failed" | "unavailable";
};

const voicemailUrl = () => `${env.baseUrl()}/api/twilio/voice/voicemail`;

/** What a missed caller hears: the apology, then (if voicemail is on) a beep and up to 2 minutes to talk. */
export function missedCallTwiml(org: Pick<Organization, "settings">, say: string, invite = "Or leave a message after the beep."): string {
  const vr = new twilio.twiml.VoiceResponse();
  if (!resolveSettings(org.settings).calls.voicemail) {
    vr.say(say);
    vr.hangup();
    return vr.toString();
  }
  vr.say(`${say} ${invite}`);
  vr.record({
    action: voicemailUrl(),
    method: "POST",
    maxLength: VOICEMAIL_MAX_SECONDS,
    timeout: 5,
    playBeep: true,
    trim: "trim-silence",
    transcribe: true,
    transcribeCallback: voicemailUrl(),
  });
  vr.hangup();
  return vr.toString();
}

/**
 * The missed-call message for this caller. It only promises a text when one is really going out:
 * not before carriers approve texting, to a hidden or opted-out number, or when they were already
 * texted in the last two hours.
 */
export function missedCallReply(org: Pick<Organization, "name" | "settings">, c: { willText: boolean; from: string; opening?: "sorry" | "thanks" }): string {
  const opening = c.opening === "thanks" ? `Thanks for calling ${org.name}.` : "Sorry we missed your call.";
  const we = c.opening === "thanks" ? "We" : org.name;
  if (c.willText) return missedCallTwiml(org, c.opening === "thanks" ? `${opening} We'll text you right back.` : `${opening} ${we} will text you right away and call you back as soon as possible.`);
  if (isWithheldNumber(c.from)) {
    return missedCallTwiml(org, `${opening} Your number was hidden, so we can't see who to call back.`, "Please leave your name and number after the beep.");
  }
  return missedCallTwiml(org, `${opening} ${we} will call you back as soon as possible.`);
}

/** The lead a call was recorded against (set by recordMissedCall before the caller hears the beep). */
export async function leadForCall(orgId: string, callSid: string): Promise<Lead | null> {
  const { data: call } = await adminDb().from("calls").select("lead_id").eq("org_id", orgId).eq("call_sid", callSid).maybeSingle();
  const leadId = (call as { lead_id: string | null } | null)?.lead_id;
  if (!leadId) return null;
  const { data: lead } = await adminDb().from("leads").select("*").eq("id", leadId).eq("org_id", orgId).maybeSingle();
  return (lead as Lead) ?? null;
}

export async function findVoicemail(leadId: string, callSid: string): Promise<{ id: number; data: VoicemailData } | null> {
  const data = must(await adminDb().from("lead_events").select("id, data").eq("lead_id", leadId).eq("type", "voicemail"), "the voicemail");
  const row = ((data ?? []) as Array<{ id: number; data: VoicemailData }>).find((e) => e.data?.call_sid === callSid);
  return row ?? null;
}

/** Twilio's recording URL, checked to be a recording in Twilio's API before we ever fetch it. */
export function safeRecordingUrl(raw: string | undefined): string | null {
  try {
    const u = new URL(raw ?? "");
    if (u.protocol !== "https:" || u.hostname !== "api.twilio.com") return null;
    if (!/^\/2010-04-01\/Accounts\/AC[0-9a-fA-F]{32}\/Recordings\/RE[0-9a-fA-F]{32}$/.test(u.pathname)) return null;
    return `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

/** Step 2: the recording finished (or the caller hung up during it). Retries are no-ops. */
export async function saveVoicemail(
  org: Organization,
  p: { CallSid?: string; RecordingUrl?: string; RecordingSid?: string; RecordingDuration?: string },
): Promise<"saved" | "empty" | "duplicate" | "no-lead"> {
  const seconds = Math.max(0, Math.round(Number(p.RecordingDuration ?? 0)) || 0);
  const url = safeRecordingUrl(p.RecordingUrl);
  if (!p.CallSid || !url || seconds < 1) return "empty";
  const lead = await leadForCall(org.id, p.CallSid);
  if (!lead) {
    console.error("voicemail for a call with no lead", p.CallSid);
    return "no-lead";
  }
  if (await findVoicemail(lead.id, p.CallSid)) return "duplicate";
  const data: VoicemailData = {
    call_sid: p.CallSid,
    recording_sid: p.RecordingSid ?? url.split("/").pop() ?? null,
    recording_url: url,
    seconds,
    transcript: null,
    transcript_status: transcribable(seconds) ? "pending" : "unavailable",
  };
  await logEvent(lead, "voicemail", data, "customer");
  await enqueue({
    orgId: org.id,
    leadId: lead.id,
    kind: "staff_notify",
    payload: { reason: "voicemail", callSid: p.CallSid },
    runAt: new Date(Date.now() + (data.transcript_status === "pending" ? ALERT_DELAY_MS : 0)),
    dedupeKey: `notify:voicemail:${p.CallSid}`,
  });
  return "saved";
}

/** Step 3: Twilio's transcription arrived. An urgent-sounding message flags the lead urgent. */
export async function saveTranscript(
  org: Organization,
  p: { CallSid?: string; TranscriptionText?: string; TranscriptionStatus?: string },
): Promise<"saved" | "no-voicemail"> {
  if (!p.CallSid) return "no-voicemail";
  const lead = await leadForCall(org.id, p.CallSid);
  const vm = lead ? await findVoicemail(lead.id, p.CallSid) : null;
  if (!lead || !vm) return "no-voicemail";
  const ok = p.TranscriptionStatus === "completed" && Boolean(p.TranscriptionText?.trim());
  const transcript = ok ? p.TranscriptionText!.trim().slice(0, 2000) : null;
  await adminDb()
    .from("lead_events")
    .update({ data: { ...vm.data, transcript, transcript_status: ok ? "completed" : "failed" } })
    .eq("id", vm.id);
  const word = transcript && lead.urgency !== "emergency" ? urgentReason(transcript, resolveSettings(org.settings).emergencyKeywords) : null;
  if (word) {
    await adminDb().from("leads").update({ urgency: "emergency" }).eq("id", lead.id);
    await startUrgentClock(lead, { word, channel: "voicemail" });
  }
  return "saved";
}

/** For the team alert: the transcript (quoted) or why there isn't one. */
export function transcriptLine(vm: VoicemailData | null): string {
  if (vm?.transcript) return `“${vm.transcript.length > 160 ? `${vm.transcript.slice(0, 157)}...` : vm.transcript}”`;
  return vm?.transcript_status === "pending" ? "(transcript not ready yet)" : "(no transcript)";
}
