"use client";
import { useState } from "react";

export type PhotoSet = { sid: string; kinds: Array<"image" | "video" | "file"> };

/** Pictures, videos and files from one text. A picture opens full size in a new tab. */
export function Photos({ leadId, set }: { leadId: string; set: PhotoSet }) {
  const src = (n: number) => `/leads/${leadId}/media/${encodeURIComponent(set.sid)}/${n}`;
  return (
    <div className={`grid gap-1.5 whitespace-normal ${set.kinds.length > 1 ? "grid-cols-2" : ""}`}>
      {set.kinds.map((kind, n) =>
        kind === "image" ? (
          <Picture key={n} src={src(n)} label={set.kinds.length > 1 ? `Photo ${n + 1} of ${set.kinds.length}` : "Photo"} />
        ) : kind === "video" ? (
          <video key={n} src={src(n)} controls preload="metadata" className="max-h-72 w-full rounded-[12px] bg-ink" />
        ) : (
          <a key={n} href={src(n)} className="rounded-[12px] bg-paper px-3 py-2.5 text-[14px] text-ink underline underline-offset-2">Download file</a>
        ),
      )}
    </div>
  );
}

function Picture({ src, label }: { src: string; label: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <a href={src} target="_blank" rel="noreferrer" className="rounded-[12px] bg-paper px-3 py-2.5 text-[14px] text-muted underline underline-offset-2">
        {label} didn&apos;t load. Try opening it
      </a>
    );
  }
  return (
    <a href={src} target="_blank" rel="noreferrer" aria-label={`Open ${label.toLowerCase()} full size`} className="block overflow-hidden rounded-[12px] bg-paper">
      {/* eslint-disable-next-line @next/next/no-img-element -- private file behind sign-in, can't go through the image optimizer */}
      <img src={src} alt={`${label} the customer sent`} loading="lazy" onError={() => setFailed(true)} className="max-h-72 min-h-24 w-full min-w-40 object-cover" />
    </a>
  );
}
