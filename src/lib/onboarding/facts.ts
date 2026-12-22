import "server-only";
import { adminDb } from "@/lib/supabase/admin";
import { resolveSettings } from "@/lib/settings";
import type { Organization } from "@/lib/types";
import { firstPaymentConfirmed, paymentLink } from "./payment";
import { phoneRoute } from "./provision";
import { loadSetup, type SetupState } from "./store";
import type { SetupFacts } from "./view";

export async function setupFacts(org: Organization): Promise<{ facts: SetupFacts; setup: SetupState | null }> {
  const [paid, setup, { data: calls }] = await Promise.all([
    firstPaymentConfirmed(org.id),
    loadSetup(org.id),
    adminDb().from("calls").select("id").eq("org_id", org.id).eq("missed", true).eq("simulated", false).limit(1),
  ]);
  return {
    setup,
    facts: {
      paid,
      payLink: paymentLink(),
      form: setup ? { carrier: setup.form.carrier } : null,
      formOpen: setup?.formOpen ?? false,
      step: setup?.step ?? null,
      number: org.sms_number,
      call: phoneRoute() !== "managed",
      callSeen: Boolean(calls?.length),
      textingLive: Boolean(org.sms_number) && resolveSettings(org.settings).texting.live,
    },
  };
}
