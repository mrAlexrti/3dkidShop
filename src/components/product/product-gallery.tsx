"use client";

import { ProductImage as Image } from "@/components/product/product-image";
import { useLangStore } from "@/store/lang-store";
import { useEffect, useId, useRef, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";
import { photoPosition, swipeDirection } from "@/lib/gallery";
import { httpMediaUrl } from "@/lib/product-media";
import { useProductSelection } from "./product-selection";
import { AnimationControl, GalleryAnimationImage, useAnimationPlayback } from "./animation-playback";

type Photo = { id: string; url: string; alt?: string | null };
const placeholder: Photo = { id: "placeholder", url: "/images/placeholder.svg" };

export function ProductGallery({ images, name, animationUrl }: { images: Photo[]; name: string; animationUrl?: string | null }) {
  const selection = useProductSelection();
  const animation = httpMediaUrl.safeParse(animationUrl);
  return <GalleryView key={JSON.stringify([selection?.color, animation.success && animation.data])} images={selection?.images ?? images} name={name}
    animation={animation.success ? animation.data : null} poster={images[0] ?? placeholder} />;
}

function GalleryView({ images, name, animation, poster }: { images: Photo[]; name: string; animation: string | null; poster: Photo }) {
  const [active, setActive] = useState(0);
  const [open, setOpen] = useState(false); const [zoomed, setZoomed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null); const closeButton = useRef<HTMLButtonElement>(null); const id = useId();
  const inlineAnimation = useRef<HTMLDivElement>(null); const modalAnimation = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null); const suppressClickUntil = useRef(0);
  const [playback, setPlayback] = useState<boolean | null>(null);
  const reducedMotion = useReducedMotion();
  const photos = images.length > 0 ? images : [placeholder];
  const list = animation ? [...photos, { ...poster, id: "product-animation" }] : photos;

  const selected = list[active] ?? list[0];
  const { t } = useLangStore();
  const text = t.product.gallery; const index = Math.max(0, list.indexOf(selected));
  const position = photoPosition(animation ? text.mediaPosition : text.position, index, list.length);
  const isAnimation = animation !== null && index === photos.length;
  const requested = isAnimation && (playback ?? !reducedMotion);
  const animationPlayback = useAnimationPlayback(requested ? animation : null);
  const showPoster = animationPlayback.state !== "playing";
  function close() { setOpen(false); setPlayback(false); }
  function move(direction: number) {
    setActive((current) => (current + direction + list.length) % list.length);
    setZoomed(false);
    setPlayback(null);
  }
  const playbackButton = (modal = false) => isAnimation && <AnimationControl state={animationPlayback.state}
    className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full border bg-white/95 text-ink", !modal && "absolute bottom-3 right-3 z-10 shadow-soft")}
    onClick={() => animationPlayback.state === "failed" ? animationPlayback.retry() : setPlayback(!requested)} />;
  const swipe = {
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => { if (!zoomed && (event.pointerType === "touch" || event.pointerType === "pen")) touch.current = { x: event.clientX, y: event.clientY }; },
    onPointerCancel: () => { touch.current = null; },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      const start = touch.current; touch.current = null; if (!start || list.length < 2) return;
      const direction = swipeDirection(event.clientX - start.x, event.clientY - start.y);
      if (direction) { event.preventDefault(); move(direction); if (!open) suppressClickUntil.current = Date.now() + 500; }
    },
  };
  useEffect(() => {
    if (!open || !dialog.current) return;
    const element = dialog.current; const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow; document.body.style.overflow = "hidden";
    element.showModal(); closeButton.current?.focus();
    return () => { if (element.open) element.close(); document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, [open]);
  const arrows = (modal = false) => list.length > 1 && <>
    <button type="button" className="absolute left-2 top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-ink shadow-soft" aria-label={text.previous} onClick={() => move(-1)}>‹</button>
    <button type="button" className="absolute right-2 top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-ink shadow-soft" aria-label={text.next} onClick={() => move(1)}>›</button>
    {!modal && <span className="sr-only" aria-live="polite">{position}</span>}
  </>;

  return (
    <div className="sf-product-gallery">
      <div className="relative aspect-square overflow-hidden rounded-xl2 bg-white shadow-soft" {...swipe} style={{ touchAction: "pan-y pinch-zoom" }}>
        <button type="button" className="absolute inset-0 h-full w-full" aria-haspopup="dialog" aria-label={`${isAnimation ? text.openAnimation : text.open}: ${name}`} onClick={() => {
          if (Date.now() >= suppressClickUntil.current) {
            setZoomed(false);
            if (animationPlayback.state === "idle") setPlayback(null);
            setOpen(true);
          }
        }}>
        <AnimatePresence mode="wait">
          <motion.div
            key={selected.id}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className={cn("absolute inset-0", isAnimation && !open && !showPoster && "invisible")}
          >
            <Image src={selected.url} alt={selected.alt || name} draggable={false} fill sizes="(max-width: 767px) 100vw, 50vw" priority={!isAnimation} className={isAnimation ? "object-contain" : "object-cover"} />
          </motion.div>
        </AnimatePresence>
        {isAnimation && <div ref={inlineAnimation} className={cn("absolute inset-0 bg-white", (open || showPoster) && "bg-transparent")} />}
        </button>
        {!open && playbackButton()}
        {arrows()}
      </div>

      {list.length > 1 && (
        <div className="sf-gallery-thumbnails mt-4 flex gap-3 overflow-x-auto pb-2">
          {list.map((img, i) => (
            <button
              key={img.id}
              type="button" aria-pressed={selected.id === img.id} aria-label={i === photos.length ? `${text.animation}: ${name}` : `${t.product.viewImage} ${i + 1}: ${name}`}
              onClick={() => { if (i !== active) { setActive(i); setPlayback(null); } }}
              className={cn(
                "relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-colors",
                active === i ? "border-pink-500" : "border-transparent"
              )}
            >
              <Image src={img.url} alt={img.alt || `${name} ${i + 1}`} sizes="80px" fill className="object-cover" />
              {i === photos.length && <span className="absolute bottom-1 right-1 grid h-7 w-7 place-items-center rounded-full bg-white/95 text-ink"><Play size={15} aria-hidden="true" /></span>}
            </button>
          ))}
        </div>
      )}
      <dialog ref={dialog} aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-hint`} className="fixed max-h-[95dvh] w-[95vw] max-w-6xl overflow-auto rounded-xl bg-white p-3 text-ink shadow-2xl backdrop:bg-black/70"
        onCancel={(event) => { event.preventDefault(); close(); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { event.preventDefault(); close(); }
          else if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); move(event.key === "ArrowLeft" ? -1 : 1); }
        }}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 id={`${id}-title`} className="min-w-0 truncate font-semibold">{name}</h2>
          {isAnimation ? open && playbackButton(true) : <button type="button" className="min-h-11 max-w-full shrink-0 rounded-full border px-3 text-sm" aria-pressed={zoomed} onClick={() => setZoomed((value) => !value)}>{zoomed ? text.zoomOut : text.zoomIn}</button>}
          <button ref={closeButton} type="button" className="min-h-11 max-w-full shrink-0 rounded-full border px-3 text-sm" onClick={close}>{text.close}</button>
        </div>
        <p id={`${id}-hint`} className="mb-2 text-xs text-ink/60">{text.hint}</p>
        <div className="relative">
          <div className="max-h-[72dvh] overflow-auto" {...swipe} style={{ touchAction: zoomed ? "auto" : "pan-y pinch-zoom" }} onDoubleClick={() => { if (!isAnimation) setZoomed((value) => !value); }}>
            {open && (isAnimation ? <div ref={modalAnimation} className="relative h-[min(72dvh,95vw)] bg-white">
              {showPoster && <Image src={selected.url} alt={selected.alt || name} fill sizes="95vw" draggable={false} className="object-contain" />}
            </div> : <div style={{ width: zoomed ? "200%" : "100%" }}><Image src={selected.url} alt={selected.alt || name} width={1400} height={1400} sizes={zoomed ? "190vw" : "95vw"} draggable={false} className="h-auto w-full object-contain" /></div>)}
          </div>
          {arrows(true)}
        </div>
        <p className="mt-2 text-center text-sm" aria-live="polite">{position}</p>
      </dialog>
      {requested && animation && <GalleryAnimationImage
        target={open ? modalAnimation : inlineAnimation} source={animation} playback={animationPlayback} />}
    </div>
  );
}
