"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { Wordmark } from "@/components/ui";

function Search({ id }: { id: string }) {
  return (
    <form action="/crm/companies" role="search">
      <label htmlFor={id} className="sr-only">Search companies</label>
      <div className="relative">
        <svg className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden>
          <circle cx="7" cy="7" r="5" />
          <path d="m11 11 3.5 3.5" />
        </svg>
        <input
          id={id}
          name="q"
          type="search"
          placeholder="Search companies"
          className="block h-9 w-full rounded-lg border border-transparent bg-[#f3f0e8] pr-9 pl-8 text-[14px] text-ink transition-colors placeholder:text-faint hover:bg-[#efebe3] focus:border-control focus:bg-white focus:outline-none"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 rounded-md border border-line bg-white px-1.5 text-[11px] leading-5 text-faint">/</kbd>
      </div>
    </form>
  );
}

function Nav({ due, tasksOpen, pilots, onNavigate }: { due: number; tasksOpen: number; pilots: number; onNavigate?: () => void }) {
  return (
    <>
      <nav className="flex flex-col gap-0.5" aria-label="Sales">
        <NavLink href="/crm" exact icon="reports" onNavigate={onNavigate}>Dashboard</NavLink>
        <NavLink href="/crm/today" icon="schedule" count={due} countTone="wait" onNavigate={onNavigate}>Today</NavLink>
        <NavLink href="/crm/pipeline" icon="pipeline" onNavigate={onNavigate}>Pipeline</NavLink>
        <NavLink href="/crm/companies" icon="customers" onNavigate={onNavigate}>Companies</NavLink>
        <NavLink href="/crm/customers" icon="quotes" count={pilots} onNavigate={onNavigate}>Customers</NavLink>
        <NavLink href="/crm/find" icon="find" onNavigate={onNavigate}>Find companies</NavLink>
      </nav>
      <div className="mt-6 mb-1.5 px-2.5 text-[12px] text-faint">You</div>
      <nav className="flex flex-col gap-0.5" aria-label="You">
        <NavLink href="/crm/tasks" icon="tasks" count={tasksOpen} onNavigate={onNavigate}>My tasks</NavLink>
        <NavLink href="/crm/templates" icon="mail" onNavigate={onNavigate}>Templates</NavLink>
        <NavLink href="/crm/settings" icon="settings" onNavigate={onNavigate}>Settings</NavLink>
        <NavLink href="/ops" icon="activity" onNavigate={onNavigate}>Operator console</NavLink>
      </nav>
    </>
  );
}

export function CrmShell(props: { children: React.ReactNode; email: string; due: number; tasksOpen: number; pilots: number }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();
  useEffect(() => setOpen(false), [pathname]);

  // "/" focuses search, like the main app.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || /INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) return;
      const input = document.getElementById("crm-side-search") as HTMLInputElement | null;
      if (input && input.offsetParent) {
        e.preventDefault();
        input.focus();
      } else if (window.innerWidth < 1024) {
        e.preventDefault();
        router.push("/crm/companies");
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
        <div className="mt-0.5 text-[12px] text-faint">Founder</div>
      </div>
      <form action="/auth/signout" method="post">
        <button className="grid h-8 w-8 place-items-center rounded-lg text-faint transition-colors hover:bg-[#efebe3] hover:text-ink" aria-label="Sign out" title="Sign out">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11 13.5 8l-3-3M13.5 8H6" />
          </svg>
        </button>
      </form>
    </div>
  );

  const workspace = (
    <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5">
      <span className="grid h-7 w-7 flex-none place-items-center rounded-md bg-dusk text-[11px] text-ink" style={{ fontWeight: 600 }} aria-hidden>$</span>
      <span className="min-w-0 truncate text-[14px] text-ink" style={{ fontWeight: 500 }}>Sales CRM</span>
      <span className="ml-auto rounded-full bg-warning-bg px-2 py-0.5 text-[11px] text-warning" style={{ fontWeight: 600 }}>Private</span>
    </div>
  );

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[248px_1fr]">
      <aside className="sticky top-0 hidden h-screen flex-col overflow-y-auto no-scrollbar border-r border-line bg-white px-3 pt-5 pb-3 lg:flex">
        <Link href="/crm" className="flex h-8 items-center px-2.5">
          <Wordmark />
        </Link>
        <div className="mt-6">{workspace}</div>
        <div className="mt-3 px-0.5">
          <Search id="crm-side-search" />
        </div>
        <div className="mt-6 mb-1.5 px-2.5 text-[12px] text-faint">Sales</div>
        <Nav due={props.due} tasksOpen={props.tasksOpen} pilots={props.pilots} />
        <div className="mt-auto border-t border-line pt-3">{account}</div>
      </aside>

      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-white px-4 lg:hidden">
          <Link href="/crm" aria-label="CRM home">
            <Wordmark />
          </Link>
          {props.due ? (
            <Link href="/crm/today" className="ml-auto flex items-center gap-1.5 text-[13px] text-ink" style={{ fontWeight: 500 }}>
              <span className="h-2 w-2 rounded-full bg-wait" aria-hidden />
              <span className="num">{props.due}</span> due
            </Link>
          ) : null}
          <button
            type="button"
            className={`btn-secondary btn-sm ${props.due ? "" : "ml-auto"}`}
            aria-expanded={open}
            aria-controls="crm-mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </header>

        {open ? (
          <div id="crm-mobile-menu" className="fixed inset-x-0 top-14 bottom-0 z-30 flex flex-col gap-4 overflow-y-auto bg-white px-3 py-4 lg:hidden">
            {workspace}
            <Search id="crm-mobile-search" />
            <div>
              <Nav due={props.due} tasksOpen={props.tasksOpen} pilots={props.pilots} onNavigate={() => setOpen(false)} />
            </div>
            <div className="mt-auto border-t border-line pt-3">{account}</div>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-[1320px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{props.children}</main>
      </div>
    </div>
  );
}
