"use client";
import Link from "next/link";
import { useActionState } from "react";
import { SubmitButton } from "@/components/submit-button";
import { Select } from "@/components/select";
import { addAdNumberAction, type AdState } from "../actions";

/** Picks an unused number from the business's Twilio account and names the ad it's for. */
export function AddAdNumber({ connected, free, error, mayType }: { connected: boolean; free: Array<{ sid: string; phone: string }>; error: string | null; mayType: boolean }) {
  const [state, action] = useActionState<AdState, FormData>(addAdNumberAction, {});
  const v = state.ok ? undefined : state.values;
  const note = state.text ? (
    <p role="status" className={`text-[14px] ${state.ok ? "text-positive" : "text-negative"}`}>{state.text}</p>
  ) : null;

  if (!free.length && !mayType) {
    return (
      <div className="space-y-2 text-[14px] text-muted">
        {note}
        {error ? <p className="text-negative">{error}</p> : null}
        {connected ? (
          <p>To add one, buy a local number with Voice and SMS in Twilio (Phone Numbers → Buy a number), then reload this page. Twilio bills it to your account.</p>
        ) : (
          <p>
            Ad numbers come from your own Twilio account. <Link href="/integrations/accounts/twilio" className="link">Connect Twilio</Link> first.
          </p>
        )}
      </div>
    );
  }
  return (
    <form key={state.at ?? 0} action={action} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1.1fr_1fr_130px]">
        <div>
          <label htmlFor="ad-phone" className="label">Number</label>
          {free.length ? (
            <Select id="ad-phone" name="number_sid" defaultValue={v?.number_sid || free[0]!.sid} options={free.map((n) => ({ value: n.sid, label: n.phone }))} />
          ) : (
            <input id="ad-phone" name="phone" type="tel" required defaultValue={v?.phone} placeholder="(614) 555-0100" className="input num" />
          )}
        </div>
        <div>
          <label htmlFor="ad-name" className="label">Ad</label>
          <input id="ad-name" name="name" required maxLength={60} defaultValue={v?.name} placeholder="Google Ads" className="input" />
        </div>
        <div>
          <label htmlFor="ad-cost" className="label">Cost a month</label>
          <input id="ad-cost" name="cost" inputMode="decimal" defaultValue={v?.cost} placeholder="Optional" className="input num" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <SubmitButton pending="Adding…">Add number</SubmitButton>
        {note}
      </div>
    </form>
  );
}
