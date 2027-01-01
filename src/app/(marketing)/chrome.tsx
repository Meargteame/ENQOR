"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Mark } from "@/components/ui";

const NAV = [
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/trust", label: "Trust" },
];

/** Reveals every [data-reveal] element once as it scrolls into view. */
export function Motion() {
  const pathname = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("lp-js");
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not(.in)"));
    if (!("IntersectionObserver" in window)) {
      els.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.05 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [pathname]);
  return null;
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  return (
    <header className="bar">
      <div className="wrap bar-in">
        <Link href="/" className="brand" aria-label="ENQOR home">
          <Mark size={28} />
          <span>ENQOR</span>
        </Link>
        <nav aria-label="Main" className="bar-links">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={pathname.startsWith(n.href) ? "page" : undefined}>
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="bar-act">
          <Link href="/login" className="sq-btn sq-btn-soft bar-login">
            Log in
          </Link>
          <Link href="/get-started" className="sq-btn sq-btn-dark">
            Get started
          </Link>
          <button
            type="button"
            className="sq-btn sq-btn-soft bar-menu"
            aria-expanded={open}
            aria-controls="site-sheet"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
      </div>
      <nav id="site-sheet" className="sheet" data-open={open} aria-label="Mobile">
        <Link href="/">Home</Link>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href}>
            {n.label}
          </Link>
        ))}
        <Link href="/login">Log in</Link>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="foot">
      <div className="wrap foot-in">
        <div className="foot-brand">
          <Link href="/" className="brand">
            <Mark size={28} />
            <span>ENQOR</span>
          </Link>
          <p className="faint">Missed calls, answered. Lead follow-up for heating and cooling companies.</p>
        </div>
        <nav className="foot-col" aria-label="Product">
          <h3>Product</h3>
          <Link href="/">Overview</Link>
          <Link href="/features">Features</Link>
          <Link href="/pricing">Pricing</Link>
        </nav>
        <nav className="foot-col" aria-label="Features">
          <h3>Features</h3>
          <Link href="/features#capture">Missed-call text-back</Link>
          <Link href="/features#respond">Urgent sorting</Link>
          <Link href="/features#follow-up">Follow-ups</Link>
          <Link href="/features#measure">Reports</Link>
        </nav>
        <nav className="foot-col" aria-label="Trust">
          <h3>Trust</h3>
          <Link href="/trust#consent">Consent and STOP</Link>
          <Link href="/trust#quiet">Quiet hours</Link>
          <Link href="/trust#data">Your data</Link>
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms of Service</Link>
          <Link href="/refunds">Refunds and cancellation</Link>
          <Link href="/sms-terms">SMS Terms</Link>
        </nav>
        <nav className="foot-col" aria-label="Account">
          <h3>Account</h3>
          <Link href="/login">Log in</Link>
          <Link href="/get-started">Get started</Link>
        </nav>
      </div>
      <div className="wrap foot-base">
        <span className="faint">© 2026 ENQOR</span>
        <span className="faint">Built for heating and cooling companies in the US.</span>
      </div>
      <div className="foot-word" aria-hidden>
        <div className="wrap">
          <span>ENQOR</span>
        </div>
      </div>
    </footer>
  );
}
