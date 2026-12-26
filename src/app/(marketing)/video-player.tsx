"use client";
import { useEffect, useRef, useState } from "react";

const fmt = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "0:00");

/** The hero's tour video: a glass window frame with its own play button and controls. */
export function TourPlayer({ src, poster, label }: { src: string; poster: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const vid = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);

  useEffect(() => {
    const v = vid.current;
    if (!v) return;
    const on = () => setPlaying(!v.paused);
    const time = () => setT(v.currentTime);
    const meta = () => setDur(v.duration);
    v.addEventListener("play", on);
    v.addEventListener("pause", on);
    v.addEventListener("timeupdate", time);
    v.addEventListener("loadedmetadata", meta);
    v.addEventListener("ended", on);
    return () => {
      v.removeEventListener("play", on);
      v.removeEventListener("pause", on);
      v.removeEventListener("timeupdate", time);
      v.removeEventListener("loadedmetadata", meta);
      v.removeEventListener("ended", on);
    };
  }, []);

  const toggle = () => {
    const v = vid.current;
    if (!v) return;
    if (v.paused) void v.play();
    else v.pause();
  };
  const seek = (e: React.MouseEvent<HTMLDivElement> | React.KeyboardEvent<HTMLDivElement>) => {
    const v = vid.current;
    if (!v || !dur) return;
    if ("key" in e) {
      if (e.key === "ArrowRight") v.currentTime = Math.min(dur, v.currentTime + 5);
      else if (e.key === "ArrowLeft") v.currentTime = Math.max(0, v.currentTime - 5);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * dur;
  };
  const full = () => {
    const el = box.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };
  const pct = dur ? (t / dur) * 100 : 0;

  return (
    <div className="tp-glass">
      <div ref={box} className={`tp-screen${playing ? " is-playing" : ""}`}>
        <video ref={vid} className="tp-video" preload="metadata" poster={poster} playsInline muted={muted} onClick={toggle} aria-label={label}>
          <source src={src} type="video/mp4" />
        </video>
        {!playing ? (
          <button type="button" className="tp-big" onClick={toggle} aria-label="Play the 50-second tour">
            <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
          </button>
        ) : null}
        <div className="tp-controls">
          <button type="button" className="tp-btn" onClick={toggle} aria-label={playing ? "Pause" : "Play"}>
            {playing ? (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" /></svg>
            )}
          </button>
          <span className="tp-time">{fmt(t)}</span>
          <div className="tp-track" role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} onClick={seek} onKeyDown={seek}>
            <div className="tp-fill" style={{ width: `${pct}%` }} />
            <div className="tp-knob" style={{ left: `${pct}%` }} />
          </div>
          <span className="tp-time">{fmt(dur)}</span>
          <button type="button" className="tp-btn" onClick={() => setMuted((m) => !m)} aria-label={muted ? "Unmute" : "Mute"}>
            {muted ? (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M4 9h4l5-4v14l-5-4H4zM16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            )}
          </button>
          <button type="button" className="tp-btn" onClick={full} aria-label="Full screen">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
      </div>
    </div>
  );
}
