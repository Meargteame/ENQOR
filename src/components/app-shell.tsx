"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NavLink } from "./nav-link";
import { Select } from "./select";
import { Wordmark } from "./ui";

type Org = { id: string; name: string };

function OrgSwitcher({ orgs, currentId, action }: { orgs: Org[]; currentId: string; action: (fd: FormData) => void | Promise<void> }) {
  const current = orgs.find((o) => o.id === currentId);
  const initials = (current?.name ?? "?")
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
  return (
    <div className="relative flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-[#f5f2ea]">
      <span className="grid h-7 w-7 flex-none place-items-center rounded-md bg-dusk text-[11px] text-ink" style={{ fontWeight: 600 }} aria-hidden>
        {initials}
      </span>
      {orgs.length < 2 ? (
        <span className="min-w-0 truncate text-[14px] text-ink" style={{ fontWeight: 500 }}>{current?.name}</span>
      ) : (
        <form action={action} className="min-w-0 flex-1">
          <label htmlFor="org-switch" className="sr-only">Business</label>
          <Select
            id="org-switch"
            name="org_id"
            size="bare"
            submitOnChange
            defaultValue={currentId}
            options={orgs.map((o) => ({ value: o.id, label: o.name }))}
          />
          <noscript><button className="btn-secondary btn-sm mt-2">Switch</button></noscript>
        </form>
      )}
    </div>
  );
}

function Search({ id }: { id: string }) {
  return (
    <form action="/leads" role="search">
      <label htmlFor={id} className="sr-only">Search leads</label>
      <div className="relative">
        <svg className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          <circle cx="7" cy="7" r="5" />
          <path d="m11 11 3.5 3.5" />
        </svg>
        <input
          id={id}
          name="q"
          type="search"
          placeholder="Search leads"
          className="block h-9 w-full rounded-lg border border-transparent bg-[#f3f0e8] pr-9 pl-8 text-[14px] text-ink transition-colors placeholder:text-faint hover:bg-[#efebe3] focus:border-control focus:bg-white focus:outline-none"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border border-line bg-white px-1.5 text-[11px] leading-5 text-faint">/</kbd>
      </div>
    </form>
  );
}

function Nav({ inbox, waiting, alerts, tasksDue, visitsToday, showReports = true, showSetup = false, onNavigate }: { inbox: number | null; waiting: number; alerts: number; tasksDue: number; visitsToday: number; showReports?: boolean; showSetup?: boolean; onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {showSetup ? <NavLink href="/setup" icon="activity" onNavigate={onNavigate}>Setup</NavLink> : null}
      <NavLink href="/leads" icon="leads" count={waiting} countTone="wait" onNavigate={onNavigate}>Leads</NavLink>
      {inbox !== null ? <NavLink href="/inbox" icon="inbox" count={inbox} countTone="wait" onNavigate={onNavigate}>Inbox</NavLink> : null}
      <NavLink href="/tasks" icon="tasks" count={tasksDue} countTone="wait" onNavigate={onNavigate}>Tasks</NavLink>
      <NavLink href="/schedule" icon="schedule" count={visitsToday} onNavigate={onNavigate}>Schedule</NavLink>
      <NavLink href="/quotes" icon="quotes" onNavigate={onNavigate}>Quotes</NavLink>
      <NavLink href="/customers" icon="customers" onNavigate={onNavigate}>Customers</NavLink>
      {showReports ? <NavLink href="/reports" icon="reports" onNavigate={onNavigate}>Reports</NavLink> : null}
      <NavLink href="/activity" icon="activity" count={alerts} countTone="alert" onNavigate={onNavigate}>Activity</NavLink>
      <NavLink href="/integrations" icon="integrations" onNavigate={onNavigate}>Integrations</NavLink>
      <NavLink href="/settings" icon="settings" onNavigate={onNavigate}>Settings</NavLink>
    </nav>
  );
}

/** Signing out also stops alerts on this device, so customer details don't keep showing on a shared one. */
function stopAlertsThenSubmit(e: React.FormEvent<HTMLFormElement>) {
  if (!("serviceWorker" in navigator)) return;
  e.preventDefault();
  const form = e.currentTarget;
  const stop = navigator.serviceWorker.getRegistration().then(async (r) => (await r?.pushManager?.getSubscription())?.unsubscribe());
  // Signing out must work even if the browser is slow to answer.
  Promise.race([stop, new Promise((done) => setTimeout(done, 2000))]).catch(() => {}).finally(() => form.submit());
}

export function AppShell(props: {
  children: React.ReactNode;
  banners: React.ReactNode;
  orgs: Org[];
  currentOrgId: string;
  email: string;
  role: string;
  /** Hidden for staff when the business keeps Reports to owners and admins. */
  showReports?: boolean;
  /** A paid client whose texting isn't live yet. */
  showSetup?: boolean;
  /** Conversations waiting for a person; null hides the inbox. */
  inbox: number | null;
  waiting: number;
  oldestWaitingAt: string | null;
  oldestWaitingId: string | null;
  alerts: number;
  /** Follow-ups due today or overdue for this person (or unowned). */
  tasksDue: number;
  /** My visits today. */
  visitsToday: number;
  switchOrg: (fd: FormData) => void | Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => setOpen(false), [pathname]);

  // "/" focuses search, like most tools.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
      const input = document.getElementById("side-search") as HTMLInputElement | null;
      if (input && input.offsetParent) {
        e.preventDefault();
        input.focus();
      } else if (window.innerWidth < 1024) {
        e.preventDefault();
        router.push("/leads");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  const account = (
    <div className="flex items-center gap-2.5 rounded-lg px-2 py-2">
      <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-dusk text-[12px] text-ink uppercase" aria-hidden style={{ fontWeight: 600 }}>
        {props.email.slice(0, 1) || "?"}
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <div className="truncate text-[13px] text-ink" title={props.email} style={{ fontWeight: 500 }}>{props.email}</div>
        <div className="mt-0.5 text-[12px] text-faint capitalize">{props.role}</div>
      </div>
      <form action="/auth/signout" method="post" onSubmit={stopAlertsThenSubmit}>
        <button
          className="grid h-8 w-8 place-items-center rounded-lg text-faint transition-colors hover:bg-[#efebe3] hover:text-ink"
          aria-label="Sign out"
          title="Sign out"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11 13.5 8l-3-3M13.5 8H6" />
          </svg>
        </button>
      </form>
    </div>
  );

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[248px_1fr]">
      {/* Sidebar (desktop): white, light, no boxed cards */}
      <aside className="sticky top-0 hidden h-screen flex-col overflow-y-auto no-scrollbar border-r border-line bg-white px-3 pt-5 pb-3 lg:flex">
        <Link href="/leads" className="flex h-8 items-center px-2.5">
          <Wordmark />
        </Link>
        <div className="mt-6">
          <OrgSwitcher orgs={props.orgs} currentId={props.currentOrgId} action={props.switchOrg} />
        </div>
        <div className="mt-3 px-0.5">
          <Search id="side-search" />
        </div>
        <div className="mt-6 mb-1.5 px-2.5 text-[12px] text-faint">Workspace</div>
        <Nav inbox={props.inbox} waiting={props.waiting} alerts={props.alerts} tasksDue={props.tasksDue} visitsToday={props.visitsToday} showReports={props.showReports} showSetup={props.showSetup} />
        <div className="mt-auto border-t border-line pt-3">{account}</div>
      </aside>

      <div className="min-w-0">
        {/* Phone / tablet bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-white px-4 lg:hidden">
          <Link href="/leads" aria-label="ENQOR home">
            <Wordmark />
          </Link>
          {props.waiting ? (
            <Link href="/leads?status=new" className="ml-auto flex items-center gap-1.5 text-[13px] text-ink" style={{ fontWeight: 500 }}>
              <span className="h-2 w-2 rounded-full bg-wait" aria-hidden />
              <span className="num">{props.waiting}</span> waiting
            </Link>
          ) : null}
          <button
            type="button"
            className={`btn-secondary btn-sm ${props.waiting ? "" : "ml-auto"}`}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </header>

        {open ? (
          <div id="mobile-menu" className="fixed inset-x-0 top-14 bottom-0 z-30 flex flex-col gap-4 overflow-y-auto bg-white px-3 py-4 lg:hidden">
            <OrgSwitcher orgs={props.orgs} currentId={props.currentOrgId} action={props.switchOrg} />
            <Search id="mobile-search" />
            <Nav inbox={props.inbox} waiting={props.waiting} alerts={props.alerts} tasksDue={props.tasksDue} visitsToday={props.visitsToday} showReports={props.showReports} showSetup={props.showSetup} onNavigate={() => setOpen(false)} />
            <div className="mt-auto border-t border-line pt-3">{account}</div>
          </div>
        ) : null}

        {props.banners}
        <main className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{props.children}</main>
      </div>
    </div>
  );
}
