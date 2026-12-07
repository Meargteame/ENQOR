import Link from "next/link";
import { Mark } from "@/components/ui";

function DarkWordmark() {
  return (
    <Link href="/" aria-label="ENQOR home" className="flex items-center gap-2.5 text-white">
      <Mark />
      <span className="text-[15px] tracking-[0.18em]" style={{ fontWeight: 600 }}>ENQOR</span>
    </Link>
  );
}

/**
 * D.6 sign-in frame (owner chose "centred"): a dark ground with the halftone mark drawn large and
 * quiet behind one centred column. The mark fades out in the middle so the form always reads first.
 */
export function FrameCentred({ children }: { children: React.ReactNode }) {
  const fade = "radial-gradient(closest-side, transparent 38%, #000 78%)";
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-ink px-5 sm:px-10">
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 text-white opacity-[0.06]"
        style={{ WebkitMaskImage: fade, maskImage: fade }}
      >
        <span className="block w-[min(980px,170vw)] [&>svg]:h-auto [&>svg]:w-full">
          <Mark size={980} />
        </span>
      </span>
      <header className="relative flex h-16 items-center justify-center sm:h-20"><DarkWordmark /></header>
      <main className="relative flex flex-1 items-center justify-center py-10">
        <div className="w-full max-w-[520px] text-center [&_form]:text-left">{children}</div>
      </main>
      <footer className="relative flex h-16 items-center justify-center text-center text-[13px] text-white/40">
        Missed-call text-back and lead follow-up for HVAC companies.
      </footer>
    </div>
  );
}
