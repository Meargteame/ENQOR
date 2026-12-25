import type { CarrierId } from "./forwarding";
import type { Step } from "./store";

/** What the setup page shows, worked out from real state. No server imports, so it can be tested alone. */
export type Mark = "done" | "now" | "later";
export type SetupLine = { title: string; detail: string; mark: Mark };
export type SetupView =
  | { screen: "pay"; link: string | null }
  | { screen: "form"; correcting: boolean }
  | { screen: "progress"; lines: SetupLine[]; number: string | null; carrier: CarrierId; showForwarding: boolean; allDone: boolean };

export type SetupFacts = {
  paid: boolean;
  payLink: string | null;
  form: { carrier: CarrierId } | null;
  formOpen: boolean;
  step: Step | null;
  number: string | null;
  /** Their phone account is opened with them on a call, in their own name. */
  call: boolean;
  /** A forwarded call has reached ENQOR. */
  callSeen: boolean;
  textingLive: boolean;
};

export function setupView(f: SetupFacts): SetupView {
  if (!f.paid) return { screen: "pay", link: f.payLink };
  if (!f.form || f.formOpen) return { screen: "form", correcting: Boolean(f.form) };
  const registered = f.step === "campaign_wait" || f.step === "done" || f.textingLive;
  const lines: SetupLine[] = [
    { title: "Your details", detail: "We have everything we need.", mark: "done" },
    {
      title: "Your ENQOR number",
      detail: f.number ? "Ready. Texts to your customers come from it." : f.call ? "Next: one video call with us, about 20 minutes, to open your phone account in your company's name. We'll email you to pick a time." : "We're getting it ready. You don't need to do anything. We'll email you when it's here.",
      mark: f.number ? "done" : "now",
    },
    {
      title: "Forwarding on your business phone",
      detail: f.callSeen ? "Working. We've had a call from it." : f.number ? "Your part: turn it on below. It takes about a minute." : "Your part, once the number is ready. It takes about a minute.",
      mark: f.callSeen ? "done" : f.number ? "now" : "later",
    },
    {
      title: "Carriers approve your texting",
      detail: f.textingLive
        ? "Approved. Missed callers now get a text from your business."
        : registered
          ? "Sent. US carriers usually take one to three weeks. Until then we catch missed calls and voicemails, and email your team."
          : "We're sending your registration. US carriers usually take one to three weeks after that.",
      mark: f.textingLive ? "done" : f.number ? "now" : "later",
    },
  ];
  return { screen: "progress", lines, number: f.number, carrier: f.form.carrier, showForwarding: Boolean(f.number) && !f.callSeen, allDone: lines.every((l) => l.mark === "done") };
}
