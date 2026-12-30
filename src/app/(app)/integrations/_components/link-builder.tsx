"use client";
import { useState } from "react";
import { Select } from "@/components/select";
import { taggedLink } from "@/lib/ad-source-rules";
import { CopyButton } from "../../settings/_components/copy-button";

const PLACES = [
  { value: "google", label: "Google Ads" },
  { value: "facebook", label: "Facebook / Instagram" },
  { value: "nextdoor", label: "Nextdoor" },
  { value: "yelp", label: "Yelp" },
  { value: "email", label: "Email" },
  { value: "qr-code", label: "QR code (print)" },
];

/** Builds the enquiry form's link with campaign tags. Nothing is saved: the link itself carries the ad's name. */
export function LinkBuilder({ base }: { base: string }) {
  const [place, setPlace] = useState("google");
  const [name, setName] = useState("");
  const link = taggedLink(base, place, name);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="lb-place" className="label">Where the ad runs</label>
          <Select id="lb-place" name="place" defaultValue="google" options={PLACES} onChange={setPlace} />
        </div>
        <div>
          <label htmlFor="lb-name" className="label">Name of the ad</label>
          <input id="lb-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Spring tune-up" className="input" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-[10px] bg-paper px-3 py-2.5">
        <code className="min-w-0 flex-1 basis-[240px] font-mono text-[13px] break-all text-ink select-all">{link}</code>
        <CopyButton text={link} label="Copy link" />
      </div>
    </div>
  );
}
