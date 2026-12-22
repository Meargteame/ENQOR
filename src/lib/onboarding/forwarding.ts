/**
 * How each phone company forwards the calls a business doesn't answer. Only the client's own phone
 * company is shown to them. Codes were read on the carriers' own support pages on 2026-12-22:
 * Verizon *71 / *73, T-Mobile **61*, **62* and **67*. AT&T's page gives phone settings, not codes, and
 * no code was found on an official page for office lines, so those get words instead of a guess.
 */
export type CarrierId = "verizon" | "tmobile" | "att" | "office" | "other";

export type ForwardingGuide = {
  id: CarrierId;
  label: string;
  /** What to dial, in order. Empty when it's done in settings. */
  dial: string[];
  steps: string[];
  off: string;
};

const tenDigits = (n: string) => n.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
const pretty = (n: string) => tenDigits(n).replace(/^(\d{3})(\d{3})(\d{4})$/, "($1) $2-$3");

export const CARRIERS: Array<{ value: CarrierId; label: string }> = [
  { value: "verizon", label: "Verizon mobile" },
  { value: "tmobile", label: "T-Mobile" },
  { value: "att", label: "AT&T mobile" },
  { value: "office", label: "Office phones or internet phone (Comcast, Spectrum, RingCentral…)" },
  { value: "other", label: "Something else, or I'm not sure" },
];
export const isCarrier = (v: unknown): v is CarrierId => CARRIERS.some((c) => c.value === v);

export function forwardingFor(id: CarrierId, enqorNumber: string): ForwardingGuide {
  const d = tenDigits(enqorNumber);
  const label = CARRIERS.find((c) => c.value === id)!.label;
  switch (id) {
    case "verizon":
      return { id, label, dial: [`*71${d}`], steps: ["On your business phone, dial this and press call.", "Wait for the beep or message, then hang up."], off: "To turn it off, dial *73." };
    case "tmobile":
      return {
        id,
        label,
        dial: [`**61*1${d}#`, `**67*1${d}#`, `**62*1${d}#`],
        steps: ["On your business phone, dial each of these and press call. They cover no answer, busy and switched off."],
        off: "To turn it off, dial ##004#.",
      };
    case "att":
      return {
        id,
        label,
        dial: [],
        steps: [
          "On your business phone, open the phone or call settings and find Call forwarding.",
          `Set “when unanswered”, “when busy” and “when unreachable” to ${pretty(d)}.`,
          "If your phone only offers “forward all calls”, stop there and tell us. We'll help you with AT&T.",
        ],
        off: "To turn it off, clear the number in the same place.",
      };
    case "office":
      return {
        id,
        label,
        dial: [],
        steps: [`In your phone system's settings, set “forward when busy or not answered” to ${pretty(d)}.`, "If you can't find it, tell us which system you have and we'll do it with you."],
        off: "To turn it off, clear the number in the same place.",
      };
    default:
      return {
        id,
        label,
        dial: [],
        steps: [`Ask your phone company for “conditional call forwarding, busy and no answer” to ${pretty(d)}.`, "Not sure who that is? Tell us and we'll find out with you."],
        off: "To turn it off, ask them to remove it.",
      };
  }
}
