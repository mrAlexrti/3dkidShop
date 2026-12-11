"use client";

import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Loader2, Play, RotateCcw, Square, X } from "lucide-react";
import { useLangStore } from "@/store/lang-store";

type PlaybackState = "idle" | "loading" | "playing" | "failed";
const loadTimeout = 45_000;

export function useAnimationPlayback(source: string | null) {
  const [attempt, setAttempt] = useState({ source, state: (source ? "loading" : "idle") as PlaybackState, number: 0 });
  if (attempt.source !== source) {
    setAttempt({ source, state: source ? "loading" : "idle", number: attempt.number + 1 });
  }
  const { state, number } = attempt;
  useEffect(() => {
    if (state !== "loading") return;
    const timeout = window.setTimeout(() => {
      setAttempt(current => current.number === number && current.state === "loading" ? { ...current, state: "failed" } : current);
    }, loadTimeout);
    return () => window.clearTimeout(timeout);
  }, [number, state]);
  return {
    state,
    key: number,
    ready: () => setAttempt(current => current.number === number && current.state === "loading" ? { ...current, state: "playing" } : current),
    fail: () => setAttempt(current => current.number === number && current.state !== "idle" ? { ...current, state: "failed" } : current),
    retry: () => setAttempt(current => current.state === "failed" ? { ...current, state: "loading", number: current.number + 1 } : current),
  };
}

export function AnimationImage({ source, playback, fit }: {
  source: string;
  playback: ReturnType<typeof useAnimationPlayback>;
  fit: "object-cover" | "object-contain";
}) {
  if (playback.state === "idle" || playback.state === "failed") return null;
  return (
    // The original GIF bypasses Next's static image pipeline and decode callback.
    // eslint-disable-next-line @next/next/no-img-element
    <img key={playback.key} src={source} alt="" aria-hidden="true" draggable={false}
      data-animation-state={playback.state}
      className={`pointer-events-none absolute inset-0 h-full w-full bg-white ${fit} ${playback.state === "loading" ? "invisible" : ""}`}
      onLoad={playback.ready} onError={playback.fail} />
  );
}

export function GalleryAnimationImage({ target, source, playback }: {
  target: RefObject<HTMLDivElement | null>;
  source: string;
  playback: ReturnType<typeof useAnimationPlayback>;
}) {
  // Moving this host keeps the mounted image and its current request through fullscreen transitions.
  const [host] = useState(() => typeof document === "undefined" ? null : document.createElement("div"));
  useLayoutEffect(() => {
    if (host && target.current) target.current.appendChild(host);
    return () => host?.remove();
  }, [host, target]);
  if (!host) return null;
  return createPortal(<AnimationImage source={source} playback={playback} fit="object-contain" />, host);
}

export function AnimationControl({ state, onClick, className, name }: {
  state: PlaybackState;
  onClick: () => void;
  className: string;
  name?: string;
}) {
  const copy = useLangStore().t.product.gallery;
  const label = state === "playing" ? copy.pauseAnimation : state === "loading" ? copy.cancelAnimation :
    state === "failed" ? copy.retryAnimation : copy.playAnimation;
  const Icon = state === "playing" ? Square : state === "failed" ? RotateCcw : Play;
  return <>
    <button type="button" className={className} aria-label={name ? `${label}: ${name}` : label} onClick={onClick}>
      <span className="relative grid h-8 w-8 place-items-center rounded-full bg-white/95 text-ink shadow-soft">
        {state === "loading" ? <>
          <Loader2 className="absolute motion-safe:animate-spin" size={23} aria-hidden="true" />
          <X size={11} aria-hidden="true" />
        </> : <Icon size={15} aria-hidden="true" />}
      </span>
    </button>
    <span className="sr-only" aria-live="polite">
      {state === "loading" ? copy.loadingAnimation : state === "failed" ? copy.animationFailed : ""}
    </span>
  </>;
}
