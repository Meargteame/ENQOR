"use client";
import { useEffect, useState, useTransition } from "react";
import { removePushDevice, savePushDevice, sendTestPush } from "../push-actions";

type Device = { id: string; endpoint: string; label: string; added: string };
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
/** checking → what this browser can do → on/off */
type State = "checking" | "off" | "on" | "blocked" | "ios-install" | "unsupported";

const keyBytes = (base64: string) => {
  const raw = atob(base64.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
/** `ready` never settles if the worker can't install, so it can't be waited on forever. */
const ready = () =>
  Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 10_000))]);

/** Turns phone alerts on for this device, lists the person's devices, and offers to install ENQOR as an app. */
export function PhoneAlerts({ publicKey, devices }: { publicKey: string; devices: Device[] }) {
  const [state, setState] = useState<State>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [install, setInstall] = useState<InstallEvent | null>(null);
  const [busy, start] = useTransition();

  useEffect(() => {
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstall(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    (async () => {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const standalone = window.matchMedia("(display-mode: standalone)").matches;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        // Safari on iPhone only allows alerts once the site is on the Home Screen.
        return setState(ios && !standalone ? "ios-install" : "unsupported");
      }
      await navigator.serviceWorker.register("/sw.js");
      if (Notification.permission === "denied") return setState("blocked");
      const sub = await (await ready()).pushManager.getSubscription();
      setEndpoint(sub?.endpoint ?? null);
      setState(sub ? "on" : "off");
    })().catch(() => setState("unsupported"));
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, []);

  // The browser may be subscribed while the server has no record (removed from another device, or another person signed in here).
  const on = state === "on" && devices.some((d) => d.endpoint === endpoint);

  const turnOn = () =>
    start(async () => {
      setMessage(null);
      try {
        const permission = await Notification.requestPermission();
        if (permission === "denied") return setState("blocked");
        if (permission !== "granted") return;
        const { pushManager } = await ready();
        // A fresh subscription each time: an old one may belong to a retired server key.
        await (await pushManager.getSubscription())?.unsubscribe();
        const sub = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
        const res = await savePushDevice(sub.toJSON());
        if (!res.ok) {
          await sub.unsubscribe();
          return setMessage({ text: res.error ?? "That didn't work. Try again.", bad: true });
        }
        setEndpoint(sub.endpoint);
        setState("on");
        setMessage({ text: "Alerts are on for this device. Send a test to check." });
      } catch {
        setMessage({ text: "This browser couldn't turn alerts on. Try again, or use Chrome or Safari.", bad: true });
      }
    });

  const turnOff = (device: { id?: string; endpoint?: string }, here: boolean) =>
    start(async () => {
      setMessage(null);
      try {
        await removePushDevice(device);
        if (!here) return;
        const reg = await navigator.serviceWorker.getRegistration();
        await (await reg?.pushManager.getSubscription())?.unsubscribe();
        setEndpoint(null);
        setState("off");
      } catch {
        setMessage({ text: "That didn't work. Try again.", bad: true });
      }
    });

  const test = () =>
    start(async () => {
      const res = await sendTestPush().catch(() => ({ ok: false, error: "That didn't work. Try again." }));
      setMessage(res.ok ? { text: "Test sent. It should appear in a few seconds." } : { text: res.error ?? "", bad: true });
    });

  const hint: Record<State, string> = {
    checking: "Checking this device…",
    off: "Get new leads, missed calls and replies on this device's lock screen, even when ENQOR is closed. Free, and on top of your texts and emails.",
    on: "Get new leads, missed calls and replies on this device's lock screen, even when ENQOR is closed. Free, and on top of your texts and emails.",
    blocked: "Notifications are blocked for ENQOR on this device. Allow them in the browser or phone settings, then reload this page.",
    "ios-install": "On iPhone and iPad, add ENQOR to your Home Screen first: tap Share, then Add to Home Screen. Open ENQOR from there and come back to this page.",
    unsupported: "This browser can't show alerts. Open ENQOR in Chrome, Safari, Edge or Firefox.",
  };

  return (
    <div className="border-b border-line">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-[260px]">
          <div className="flex items-center gap-2 text-[14px] text-ink" style={{ fontWeight: 500 }}>
            <span className={`h-2 w-2 flex-none rounded-full ${on ? "bg-positive" : "bg-control"}`} aria-hidden />
            Alerts on this device{state === "checking" ? "" : on ? ": on" : ": off"}
          </div>
          <p className="mt-0.5 text-[13px] leading-5 text-muted">{hint[state]}</p>
          <p role="status" className={`text-[13px] leading-5 ${message ? "mt-1" : ""} ${message?.bad ? "text-negative" : "text-positive"}`}>{message?.text}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {install ? (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={async () => {
                await install.prompt();
                setInstall(null);
              }}
            >
              Install the app
            </button>
          ) : null}
          {on ? (
            <>
              <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={test}>Send a test</button>
              <button type="button" className="btn-secondary btn-sm" disabled={busy} onClick={() => turnOff({ endpoint: endpoint! }, true)}>Turn off</button>
            </>
          ) : state === "off" || state === "on" ? (
            <button type="button" className="btn-primary btn-sm" disabled={busy} aria-busy={busy} onClick={turnOn}>{busy ? "Turning on…" : "Turn on alerts"}</button>
          ) : null}
        </div>
      </div>
      {devices.some((d) => d.endpoint !== endpoint) ? (
        <ul className="divide-y divide-line border-t border-line">
          {devices.filter((d) => d.endpoint !== endpoint).map((d) => (
            <li key={d.id} className="flex items-center gap-3 px-5 py-2.5 text-[13px]">
              <span className="text-ink">{d.label}</span>
              <span className="text-faint">Alerts on since {d.added}</span>
              <button type="button" className="btn-secondary btn-sm ml-auto" disabled={busy} onClick={() => turnOff({ id: d.id }, false)}>Remove</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
