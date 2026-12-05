"use client";
import { useFormStatus } from "react-dom";

/** Submit button that disables itself while its form's server action runs (prevents double sends). */
export function SubmitButton({
  children,
  pending,
  className = "btn-primary",
  formAction,
  confirm: confirmText,
}: {
  children: React.ReactNode;
  pending?: React.ReactNode;
  className?: string;
  formAction?: (fd: FormData) => void | Promise<void>;
  confirm?: string;
}) {
  const status = useFormStatus();
  const busy = status.pending && (!formAction || status.action === formAction);
  return (
    <button
      type="submit"
      formAction={formAction}
      disabled={status.pending}
      aria-busy={busy}
      className={className}
      onClick={(e) => {
        if (confirmText && !window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {busy ? (pending ?? "Saving…") : children}
    </button>
  );
}
