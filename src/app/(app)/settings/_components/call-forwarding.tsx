import { fmtPhone } from "@/components/ui";

/**
 * R-2: how a business keeps its existing number. Its phone company forwards calls it doesn't answer
 * (or can't, because the line is busy) to the ENQOR number, and ENQOR texts the caller back.
 * Codes are the common US ones; carriers change them, so the guide says to check with the carrier.
 */
export function forwardingCodes(enqorNumber: string) {
  const digits = enqorNumber.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return [
    { carrier: "Verizon (mobile)", on: `*71${digits}`, off: "*73" },
    { carrier: "AT&T, T-Mobile and most other mobiles", on: `**004*${digits}#`, off: "##004#" },
  ];
}

export function CallForwardingGuide({ enqorNumber, mode }: { enqorNumber: string | null; mode: "ring_office" | "forwarded" }) {
  if (!enqorNumber) {
    return (
      <p className="text-[13px] text-muted">
        Connect your Twilio number first (Integrations → Twilio). This guide then shows the exact codes to dial.
      </p>
    );
  }
  const codes = forwardingCodes(enqorNumber);
  return (
    <div className="space-y-4 text-[13px] leading-relaxed text-ink">
      {mode === "forwarded" ? null : (
        <p className="rounded-md border border-line bg-raised px-3 py-2 text-muted">
          Choose <b className="text-ink">&ldquo;My number forwards missed calls to ENQOR&rdquo;</b> above and save before you set up forwarding,
          otherwise ENQOR rings your office again for each forwarded call.
        </p>
      )}
      <div>
        <p className="font-medium text-ink">1. Forward the calls you don&apos;t answer to {fmtPhone(enqorNumber)}</p>
        <p className="mt-1">Dial the code from the business phone, then press call. Use the &ldquo;no answer / busy&rdquo; kind of forwarding, not &ldquo;forward all calls&rdquo;, so you still answer calls yourself.</p>
        <table className="mt-2 w-full max-w-[520px] border-collapse text-left">
          <thead>
            <tr className="text-[12px] text-muted">
              <th className="py-1 pr-4 font-normal">Phone company</th>
              <th className="py-1 pr-4 font-normal">Turn on</th>
              <th className="py-1 font-normal">Turn off</th>
            </tr>
          </thead>
          <tbody>
            {codes.map((c) => (
              <tr key={c.carrier} className="border-t border-line">
                <td className="py-1.5 pr-4">{c.carrier}</td>
                <td className="py-1.5 pr-4 font-mono text-ink">{c.on}</td>
                <td className="py-1.5 font-mono">{c.off}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-muted">
          Office landline or internet phone system (RingCentral, Comcast, Spectrum, Google Voice, 8x8…): in its settings, set &ldquo;forward when
          busy or not answered&rdquo; to {fmtPhone(enqorNumber)}. Codes differ between phone companies; if one doesn&apos;t work, ask yours for
          &ldquo;conditional call forwarding&rdquo;.
        </p>
      </div>
      <div>
        <p className="font-medium text-ink">2. Test it</p>
        <p className="mt-1">Call your business number from another phone and don&apos;t answer. You should get a text from {fmtPhone(enqorNumber)} within a minute, and the call shows up in Leads.</p>
      </div>
      <div>
        <p className="font-medium text-ink">Good to know</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>Customers keep calling your usual number. The text-back comes from {fmtPhone(enqorNumber)} and starts with your business name.</li>
          <li>Want texts to come from your own number too? You can move (port) the number into your Twilio account. Twilio handles the transfer; it usually takes 1–3 weeks and the number keeps working meanwhile.</li>
        </ul>
      </div>
    </div>
  );
}
