"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { gsap } from "gsap";
import { useLenis } from "@/components/motion/smooth-scroll";
import s from "./lightbox.module.css";

/** `src` is the image (or the poster of `video`, which then plays in the mask). */
export type Shot = { src: string; alt: string; video?: string };

type Open = { index: number; from: DOMRect } | null;

/**
 * Pop-out viewer. The clicked image grows from its exact spot in the grid into a centred mask
 * (fitted to the image's own proportions), with a round glass ✕ sitting inside the image's top-right
 * corner (tangerine on hover, like the rest of the site), arrows / keyboard / a swipe to step through,
 * and it shrinks back into its tile on close.
 */
export function useLightbox(shots: Shot[], labels: { close: string; prev: string; next: string }, opts: { lockScroll?: boolean } = {}) {
  // a viewer opened from a layer that holds the scroll itself (e.g. the quick-contact panel) leaves it alone
  const lock = opts.lockScroll !== false;
  const [open, setOpen] = useState<Open>(null);
  const tiles = useRef<(HTMLElement | null)[]>([]);
  const lenis = useLenis();

  const show = useCallback((index: number) => {
    const el = tiles.current[index];
    if (!el) return;
    setOpen({ index, from: el.getBoundingClientRect() });
  }, []);

  useEffect(() => {
    if (!lock) return;
    if (open) lenis?.stop();
    else lenis?.start();
  }, [open, lenis, lock]);

  const node = open ? (
    <Viewer
      shots={shots}
      start={open}
      labels={labels}
      tileRect={(i) => tiles.current[i]?.getBoundingClientRect() ?? null}
      onClosed={() => setOpen(null)}
    />
  ) : null;

  return {
    register: (i: number) => (el: HTMLElement | null) => {
      tiles.current[i] = el;
    },
    show,
    portal: typeof document !== "undefined" && node ? createPortal(node, document.body) : null,
  };
}

function fit(w: number, h: number) {
  const maxW = innerWidth * (innerWidth < 768 ? 0.92 : 0.82);
  const maxH = innerHeight * 0.8;
  const s = Math.min(maxW / w, maxH / h);
  const W = w * s;
  const H = h * s;
  return { left: (innerWidth - W) / 2, top: (innerHeight - H) / 2, width: W, height: H };
}

function Viewer({
  shots,
  start,
  labels,
  tileRect,
  onClosed,
}: {
  shots: Shot[];
  start: NonNullable<Open>;
  labels: { close: string; prev: string; next: string };
  tileRect: (i: number) => DOMRect | null;
  onClosed: () => void;
}) {
  const [index, setIndex] = useState(start.index);
  const frame = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const ui = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const closing = useRef(false);

  const place = useCallback((i: number, animate: boolean) => {
    const el = img.current!;
    const go = () => {
      const r = fit(el.naturalWidth || 16, el.naturalHeight || 10);
      gsap.to(frame.current, { ...r, duration: animate ? 0.9 : 0.6, ease: "expo.inOut" });
    };
    if (el.complete && el.naturalWidth) go();
    else el.onload = go;
    void i;
  }, []);

  useEffect(() => {
    const f = frame.current!;
    const r = start.from;
    gsap.set(f, { left: r.left, top: r.top, width: r.width, height: r.height });
    gsap.fromTo(backdrop.current, { opacity: 0 }, { opacity: 1, duration: 0.6, ease: "power2.out" });
    gsap.fromTo(ui.current, { opacity: 0 }, { opacity: 1, duration: 0.4, delay: 0.6 });
    place(start.index, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const r = tileRect(index);
    gsap.to([ui.current, nav.current].filter(Boolean), { opacity: 0, duration: 0.2 });
    gsap.to(backdrop.current, { opacity: 0, duration: 0.6, delay: 0.2 });
    if (r && r.bottom > 0 && r.top < innerHeight) gsap.to(frame.current, { left: r.left, top: r.top, width: r.width, height: r.height, duration: 0.8, ease: "expo.inOut", onComplete: onClosed });
    else gsap.to(frame.current, { opacity: 0, scale: 0.9, duration: 0.5, onComplete: onClosed });
  }, [index, onClosed, tileRect]);

  const step = useCallback(
    (d: number) => {
      const n = (index + d + shots.length) % shots.length;
      gsap.to(img.current?.parentElement ?? null, {
        opacity: 0,
        x: -d * 40,
        duration: 0.25,
        ease: "power2.in",
        onComplete: () => {
          setIndex(n);
          gsap.fromTo(img.current?.parentElement ?? null, { opacity: 0, x: d * 40 }, { opacity: 1, x: 0, duration: 0.5, ease: "expo.out", delay: 0.05 });
          place(n, false);
        },
      });
    },
    [index, place, shots.length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, step]);

  // phones: a sideways swipe on the picture steps through
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const shot = shots[index];
  return (
    <div className="fixed inset-0 z-[480]" role="dialog" aria-modal="true" aria-label={shot.alt}>
      <div ref={backdrop} className="absolute inset-0 bg-[#17131f]/85 backdrop-blur-md" onClick={close} />
      <div
        ref={frame}
        className="fixed overflow-visible"
        onPointerDown={(e) => (swipe.current = { x: e.clientX, y: e.clientY })}
        onPointerUp={(e) => {
          const st = swipe.current;
          swipe.current = null;
          if (!st || shots.length < 2) return;
          const dx = e.clientX - st.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - st.y) * 1.4) step(dx < 0 ? 1 : -1);
        }}
      >
        <div className="relative size-full overflow-hidden rounded-[18px] bg-[#17131f] shadow-[0_40px_120px_-30px_rgba(0,0,0,.8)]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={img} src={shot.src} alt={shot.alt} className="size-full object-cover object-top" draggable={false} />
          {shot.video ? <video key={shot.video} src={shot.video} poster={shot.src} className="absolute inset-0 size-full object-cover object-top" autoPlay muted loop playsInline /> : null}
        </div>
        <div ref={ui}>
          {/* on the picture itself, in its top-right corner */}
          <button type="button" onClick={close} aria-label={labels.close} title={labels.close} className={s.close}>
            <span aria-hidden className={s.x} />
          </button>
        </div>
      </div>
      {shots.length > 1 ? (
        <div ref={nav} className={s.nav}>
          <button type="button" onClick={() => step(-1)} aria-label={labels.prev} className={s.navBtn}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M15 5l-7 7 7 7" />
            </svg>
          </button>
          <span className={s.count}>
            <b>{String(index + 1).padStart(2, "0")}</b>
            <i aria-hidden />
            {String(shots.length).padStart(2, "0")}
          </span>
          <button type="button" onClick={() => step(1)} aria-label={labels.next} className={s.navBtn}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
      ) : null}
    </div>
  );
}
