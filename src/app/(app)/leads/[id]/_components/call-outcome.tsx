import { SubmitButton } from "@/components/submit-button";
import { fmtDuration } from "@/components/ui";

/** Shown after you tap Call: one tap to log how it went (moves the call-back along). */
export function CallOutcomePrompt({
  name,
  calledAt,
  now,
  tries,
  action,
}: {
  name: string;
  calledAt: string;
  now: number;
  tries: number;
  action: (fd: FormData) => void | Promise<void>;
}) {
  const ago = Math.max(0, now - +new Date(calledAt));
  const pill = (outcome: string, label: string, primary = false) => (
    <form action={action}>
      <input type="hidden" name="outcome" value={outcome} />
      <SubmitButton className={primary ? "btn-primary btn-sm" : "btn-secondary btn-sm"} pending="Saving…">
        {label}
      </SubmitButton>
    </form>
  );
  return (
    <section
      aria-label="How did the call go?"
      className="flex flex-col gap-3 rounded-[18px] bg-[#e9f2fd] px-5 py-3.5 shadow-[0_0_0_1px_rgb(18_70_204/0.18)] sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-center gap-3">
        <span aria-hidden className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-white text-data shadow-[0_0_0_1px_rgb(18_70_204/0.15)]">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M3.5 1.5h3l1.5 4-2 1.25a8.5 8.5 0 0 0 3.25 3.25L10.5 8l4 1.5v3a1.5 1.5 0 0 1-1.5 1.5A12 12 0 0 1 2 3a1.5 1.5 0 0 1 1.5-1.5Z" />
          </svg>
        </span>
        <p className="text-[14px] text-ink">
          <span style={{ fontWeight: 500 }}>You called {name}</span>
          <span className="text-muted">
            {" "}
            {ago < 60_000 ? "just now" : `${fmtDuration(ago)} ago`}
            {tries ? ` · try ${tries + 1}` : ""}. How did it go?
          </span>
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {pill("reached", "Reached them", true)}
        {pill("voicemail", "Left voicemail")}
        {pill("no_answer", "No answer")}
      </div>
    </section>
  );
}
