"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { gsap } from "gsap";
import type { Dictionary } from "@/lib/dict";
import { sfx } from "@/lib/sound";
import { useLenis } from "@/components/motion/smooth-scroll";
import { useLightbox, type Shot } from "@/components/media/lightbox";
import { SaleBadge } from "./sale";
import s from "./like-slide.module.css";

/** A project as the picker shows it: a small cover for the frames, the full screen for "enlarge". */
export type LikeProject = { slug: string; name: string; category: string; cover: string; full: string; sale?: string };
export type LikeLabels = Dictionary["like"] & { buyService: string; zoom: { close: string; prev: string; next: string } };

const MAX = 3;
const PAD = 6;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const INK = "#17131f";
const TANGERINE = "#ff5a36";

type Opened = { from: DOMRect; knob: DOMRect };

const insetOf = (r: DOMRect | { top: number; right: number; bottom: number; left: number }, box: { top: number; right: number; bottom: number; left: number }, radius: number) =>
  `inset(${r.top - box.top}px ${box.right - r.right}px ${box.bottom - r.bottom}px ${r.left - box.left}px round ${radius}px)`;
const VIEW = () => ({ top: 0, left: 0, right: innerWidth, bottom: innerHeight });

/**
 * The end of a case study, before the next project: "slide to unlock" like on an iPhone — "I like this
 * design". Released past ~85% it unlocks: the pill opens into a full-screen contact panel and the
 * project's picture flies from the knob into the first frame. There you can drop it (✕), fill the empty
 * frames from a gallery of every project (the frame grows into it), enlarge a picked one, leave an e-mail
 * and send at once. A project for sale slides into "I want to buy it" instead.
 */
export function LikeSlide({ locale, slug, buy, projects, labels }: { locale: string; slug: string; buy: boolean; projects: LikeProject[]; labels: LikeLabels }) {
  const track = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLButtonElement>(null);
  const drag = useRef({ on: false, x0: 0, x: 0, max: 1, moved: 0, done: false });
  const [open, setOpen] = useState<Opened | null>(null);
  const [done, setDone] = useState(false);
  const me = projects.find((p) => p.slug === slug);

  const span = () => Math.max(1, (track.current?.clientWidth ?? 0) - (knob.current?.offsetWidth ?? 0) - PAD * 2);
  const put = (x: number, anim?: "back" | "go" | "nudge") => {
    const t = track.current;
    if (!t) return;
    const d = drag.current;
    d.x = x;
    if (anim) t.dataset.anim = anim;
    else delete t.dataset.anim;
    t.style.setProperty("--x", `${x.toFixed(1)}px`);
    t.style.setProperty("--p", Math.min(1, x / d.max).toFixed(3));
  };

  const unlock = () => {
    const d = drag.current;
    if (d.done) return;
    d.done = true;
    d.max = span();
    put(d.max, "go");
    setDone(true);
    sfx("swipe");
    navigator.vibrate?.(12);
    setTimeout(() => {
      if (!track.current || !knob.current) return;
      setOpen({ from: track.current.getBoundingClientRect(), knob: knob.current.getBoundingClientRect() });
    }, 360);
  };
  const reset = () => {
    drag.current.done = false;
    setDone(false);
    put(0, "back");
  };
  // a tap instead of a slide: the knob hops a little to show which way
  const nudge = () => {
    if (drag.current.done) return;
    drag.current.max = span();
    put(Math.min(drag.current.max * 0.3, 96), "nudge");
    setTimeout(() => !drag.current.done && put(0, "back"), 240);
  };

  const onDown = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (d.done || (e.pointerType === "mouse" && e.button !== 0)) return;
    d.on = true;
    d.max = span();
    d.x0 = e.clientX - d.x;
    d.moved = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
    put(d.x);
  };
  const onMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d.on) return;
    const x = Math.min(d.max, Math.max(0, e.clientX - d.x0));
    d.moved = Math.max(d.moved, Math.abs(x));
    put(x);
  };
  const onUp = () => {
    const d = drag.current;
    if (!d.on) return;
    d.on = false;
    if (d.x / d.max > 0.84) unlock();
    else if (d.moved < 4) nudge();
    else put(0, "back");
  };

  useEffect(() => {
    const onResize = () => {
      if (!drag.current.done) return;
      drag.current.max = span();
      put(drag.current.max);
    };
    addEventListener("resize", onResize);
    return () => removeEventListener("resize", onResize);
  }, []);

  const text = buy ? labels.slideBuy : labels.slide;
  return (
    <section data-theme="light" className={s.like} aria-label={text}>
      <p className={s.kicker}>
        <i aria-hidden /> {labels.kicker}
      </p>
      <div ref={track} className={`${s.track} ${done ? s.trackDone : ""}`} onClick={(e) => e.target === e.currentTarget && nudge()}>
        <span className={s.fill} aria-hidden />
        <span className={s.label} aria-hidden>
          {me?.cover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.cover} alt="" className={s.labelImg} />
          ) : null}
          <span className={s.shine}>{done ? labels.done : text}</span>
        </span>
        <button
          ref={knob}
          type="button"
          className={s.knob}
          aria-label={`${text} — ${labels.hint}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          // keyboard (Enter / Space): the same as a full slide
          onClick={(e) => e.detail === 0 && unlock()}
          onKeyDown={(e) => e.key === "ArrowRight" && (e.preventDefault(), unlock())}
        >
          <svg viewBox="0 0 24 24" aria-hidden className={s.arrow}>
            <path d="M5 12h13M13 6l6 6-6 6" />
          </svg>
          <svg viewBox="0 0 24 24" aria-hidden className={s.check}>
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </button>
      </div>
      <p className={s.hint}>{labels.hint} →</p>

      {open && typeof document !== "undefined"
        ? createPortal(
            <QuickContact
              opened={open}
              locale={locale}
              first={slug}
              buy={buy ? slug : ""}
              projects={projects}
              labels={labels}
              trackRect={() => track.current?.getBoundingClientRect() ?? null}
              onClosed={() => {
                setOpen(null);
                reset();
              }}
            />,
            document.body,
          )
        : null}
    </section>
  );
}

/* ─── the panel ─────────────────────────────────────────────────────────── */

function QuickContact({
  opened,
  locale,
  first,
  buy,
  projects,
  labels,
  trackRect,
  onClosed,
}: {
  opened: Opened;
  locale: string;
  first: string;
  buy: string;
  projects: LikeProject[];
  labels: LikeLabels;
  trackRect: () => DOMRect | null;
  onClosed: () => void;
}) {
  const lenis = useLenis();
  const shell = useRef<HTMLDivElement>(null);
  const flyer = useRef<HTMLSpanElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const slotEls = useRef<(HTMLElement | null)[]>([]);
  const closing = useRef(false);
  const [picked, setPicked] = useState<string[]>([first]);
  const [gallery, setGallery] = useState<{ slot: number; from: DOMRect } | null>(null);
  const [email, setEmail] = useState("");
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [err, setErr] = useState("");
  const bySlug = useMemo(() => new Map(projects.map((p) => [p.slug, p])), [projects]);
  const shots: Shot[] = picked.map((sl) => ({ src: bySlug.get(sl)?.full || bySlug.get(sl)?.cover || "", alt: bySlug.get(sl)?.name ?? sl }));
  const lb = useLightbox(shots, labels.zoom, { lockScroll: false });

  // open: the pill becomes the screen (tangerine → ink), the picture flies from the knob into frame 1
  useLayoutEffect(() => {
    const html = document.documentElement;
    lenis?.stop();
    html.classList.add("sheet-open");
    const el = shell.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tl = gsap.timeline();
    if (reduced) tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.3 });
    else {
      tl.fromTo(
        el,
        { clipPath: insetOf(opened.from, VIEW(), opened.from.height / 2), backgroundColor: TANGERINE },
        { clipPath: "inset(0px 0px 0px 0px round 0px)", backgroundColor: INK, duration: 0.95, ease: "expo.inOut" },
      );
      const img = flyer.current;
      if (img) {
        const t = img.getBoundingClientRect();
        const k = opened.knob;
        tl.fromTo(
          img,
          { x: k.left - t.left, y: k.top - t.top, scaleX: k.width / t.width, scaleY: k.height / t.height, borderRadius: "50%", transformOrigin: "0 0" },
          { x: 0, y: 0, scaleX: 1, scaleY: 1, borderRadius: "14px", duration: 1.05, ease: "expo.inOut", clearProps: "transform,borderRadius" },
          0.12,
        );
      }
    }
    tl.fromTo(el.querySelectorAll("[data-in]"), { y: 34, opacity: 0 }, { y: 0, opacity: 1, duration: 0.8, ease: "expo.out", stagger: 0.055, clearProps: "transform" }, reduced ? 0 : 0.5);
    const focus = matchMedia("(hover: hover) and (pointer: fine)").matches ? setTimeout(() => emailRef.current?.focus({ preventScroll: true }), 1150) : 0;
    return () => {
      clearTimeout(focus);
      tl.kill();
      html.classList.remove("sheet-open");
      lenis?.start();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // close: everything settles, the screen folds back into the pill (or fades if it scrolled away)
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    const el = shell.current!;
    const r = trackRect();
    const tl = gsap.timeline({ onComplete: onClosed });
    tl.to(el.querySelectorAll("[data-in], [data-slots]"), { opacity: 0, y: 18, duration: 0.28, ease: "power2.in" });
    if (r && r.bottom > 0 && r.top < innerHeight && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      tl.to(el, { clipPath: insetOf(r, VIEW(), r.height / 2), duration: 0.75, ease: "expo.inOut" }, 0.12);
    else tl.to(el, { opacity: 0, duration: 0.4 }, 0.1);
  }, [onClosed, trackRect]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // the enlarged picture (its own dialog) closes first, then the gallery, then the panel
      if (document.querySelectorAll('[aria-modal="true"]').length > 1) return;
      if (gallery) return void setGallery(null);
      close();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [close, gallery]);

  const remove = (sl: string) => {
    sfx("tick");
    setPicked((cur) => cur.filter((x) => x !== sl));
  };
  const pick = (sl: string) => {
    sfx("tap");
    setPicked((cur) => (cur.includes(sl) ? cur : [...cur, sl].slice(0, MAX)));
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    if (!EMAIL.test(email.trim())) {
      setErr(labels.invalid);
      emailRef.current?.focus();
      return;
    }
    setErr("");
    setState("sending");
    const names = picked.map((sl) => bySlug.get(sl)?.name ?? sl);
    const buying = buy && picked.includes(buy) ? buy : "";
    const payload = {
      services: [buying ? labels.buyService : labels.service],
      budget: "—",
      timeline: "—",
      name: email.trim().split("@")[0],
      email: email.trim(),
      message: [note.trim() || (buying ? labels.messageBuy : labels.message), names.length ? `→ ${names.join(", ")}` : ""].filter(Boolean).join("\n\n"),
      locale,
      projects: picked,
      buy: buying,
    };
    try {
      const res = await fetch("/api/contact", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error(String(res.status));
      sfx("chime");
      setState("sent");
    } catch {
      setState("idle");
      setErr(labels.error);
    }
  };

  const slots = Array.from({ length: MAX }, (_, i) => picked[i] ?? null);
  return (
    <div ref={shell} className={s.shell} role="dialog" aria-modal="true" aria-label={labels.title} data-lenis-prevent>
      <button type="button" className={`${s.round} ${s.closeAll}`} onClick={close} aria-label={labels.close} title={labels.close} data-in>
        <span className={s.x} aria-hidden />
      </button>

      <div className={s.inner}>
        <p className={s.pKicker} data-in>
          <i aria-hidden /> {buy && picked.includes(buy) ? labels.slideBuy : labels.slide}
        </p>
        <h2 className={s.pTitle} data-in>
          {state === "sent" ? labels.sentTitle : labels.title}
        </h2>
        <p className={s.pLead} data-in>
          {state === "sent" ? labels.sentText : labels.lead}
        </p>

        {/* the frames: picked projects (✕ / enlarge), empty ones open the gallery */}
        <div className={s.slotsHead} data-in>
          <span>{labels.picked}</span>
          <b>
            {picked.length}/{MAX}
          </b>
        </div>
        <div className={s.slots} data-slots>
          {slots.map((sl, i) => {
            const p = sl ? bySlug.get(sl) : undefined;
            return p ? (
              <div key={p.slug} ref={(el) => void (slotEls.current[i] = el)} className={s.slot} style={{ ["--i" as string]: i } as CSSProperties}>
                <button
                  type="button"
                  ref={lb.register(i)}
                  className={s.slotImg}
                  onClick={() => lb.show(i)}
                  aria-label={`${p.name} — ${labels.enlarge}`}
                  data-cursor={labels.enlarge}
                >
                  <span ref={i === 0 && p.slug === first ? flyer : undefined} className={s.slotPic}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {p.cover ? <img src={p.cover} alt="" draggable={false} /> : null}
                  </span>
                  <span className={s.zoom} aria-hidden>
                    <svg viewBox="0 0 24 24">
                      <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
                    </svg>
                  </span>
                </button>
                {state !== "sent" ? (
                  <button type="button" className={`${s.round} ${s.slotX}`} onClick={() => remove(p.slug)} aria-label={`${labels.remove}: ${p.name}`} title={labels.remove}>
                    <span className={s.x} aria-hidden />
                  </button>
                ) : null}
                <p className={s.slotName}>
                  {p.name}
                  {p.sale ? <SaleBadge label={p.sale} className={s.slotSale} /> : null}
                </p>
                <p className={s.slotCat}>{p.category}</p>
              </div>
            ) : (
              <button
                key={`empty-${i}`}
                ref={(el) => void (slotEls.current[i] = el)}
                type="button"
                className={s.empty}
                disabled={state === "sent"}
                onClick={(e) => {
                  sfx("pop");
                  setGallery({ slot: i, from: e.currentTarget.getBoundingClientRect() });
                }}
                style={{ ["--i" as string]: i } as CSSProperties}
              >
                <span className={s.plus} aria-hidden />
                <span>{labels.add}</span>
              </button>
            );
          })}
        </div>

        {state === "sent" ? (
          <div className={s.sent} data-in>
            <span className={s.sentIcon} aria-hidden>
              <svg viewBox="0 0 52 52">
                <circle cx="26" cy="26" r="24" />
                <path d="M15 27l7 7 15-16" />
              </svg>
            </span>
            <div className={s.sentActions}>
              <button type="button" className={s.send} onClick={close}>
                {labels.close}
              </button>
              <Link href={`/${locale}/work`} className={s.ghost}>
                {labels.allProjects} →
              </Link>
            </div>
          </div>
        ) : (
          <form className={s.form} onSubmit={send} noValidate data-in>
            <div className={s.row}>
              <label className={s.field}>
                <span>{labels.email}</span>
                <input
                  ref={emailRef}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  enterKeyHint="send"
                  placeholder="nome@email.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (err) setErr("");
                  }}
                />
              </label>
              <button type="submit" className={s.send} disabled={state === "sending"}>
                {state === "sending" ? labels.sending : labels.send}
                <svg viewBox="0 0 24 24" aria-hidden>
                  <path d="M5 12h13M13 6l6 6-6 6" />
                </svg>
              </button>
            </div>
            <textarea className={`${s.note} ${note.trim() ? s.noteFull : ""}`} rows={1} maxLength={2000} placeholder={labels.note} value={note} onChange={(e) => setNote(e.target.value)} />
            <p className={s.err} role="alert">
              {err}
            </p>
            <p className={s.privacy}>{labels.privacy}</p>
          </form>
        )}
      </div>

      {gallery ? (
        <Gallery
          from={gallery.from}
          slotRect={() => slotEls.current[Math.min(gallery.slot, picked.length)]?.getBoundingClientRect() ?? null}
          locale={locale}
          projects={projects}
          picked={picked}
          labels={labels}
          onPick={pick}
          onClosed={() => setGallery(null)}
        />
      ) : null}
      {lb.portal}
    </div>
  );
}

/* ─── every project, grown out of the empty frame ───────────────────────── */

function Gallery({
  from,
  slotRect,
  locale,
  projects,
  picked,
  labels,
  onPick,
  onClosed,
}: {
  from: DOMRect;
  slotRect: () => DOMRect | null;
  locale: string;
  projects: LikeProject[];
  picked: string[];
  labels: LikeLabels;
  onPick: (slug: string) => void;
  onClosed: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  useLayoutEffect(() => {
    const el = box.current!;
    const g = el.getBoundingClientRect();
    const tl = gsap.timeline();
    tl.fromTo(el, { clipPath: insetOf(from, g, 16) }, { clipPath: `inset(0px 0px 0px 0px round ${innerWidth < 768 ? 18 : 26}px)`, duration: 0.8, ease: "expo.inOut" });
    tl.fromTo(el.querySelectorAll("[data-g]"), { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: "expo.out", stagger: 0.025, clearProps: "transform" }, 0.35);
    return () => void tl.kill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // back into the frame (the one that now holds the picked picture)
  const leave = (slug?: string) => {
    if (leaving.current) return;
    leaving.current = true;
    if (slug) onPick(slug);
    const el = box.current!;
    requestAnimationFrame(() => {
      const g = el.getBoundingClientRect();
      const r = (slug ? slotRect() : null) ?? from;
      gsap
        .timeline({ onComplete: onClosed })
        .to(el.querySelectorAll("[data-g]"), { opacity: 0, duration: 0.2 })
        .to(el, { clipPath: insetOf(r, g, 14), duration: 0.7, ease: "expo.inOut" }, 0.05)
        .to(el, { opacity: 0, duration: 0.2 }, 0.6);
    });
  };

  const full = picked.length >= MAX;
  return (
    <div ref={box} className={s.gallery} role="group" aria-label={labels.gallery}>
      <div className={s.gHead} data-g>
        <div>
          <p className={s.pKicker}>
            <i aria-hidden /> {labels.add}
          </p>
          <h3 className={s.gTitle}>{labels.gallery}</h3>
        </div>
        <button type="button" className={`${s.round} ${s.gClose}`} onClick={() => leave()} aria-label={labels.close} title={labels.close}>
          <span className={s.x} aria-hidden />
        </button>
      </div>
      <div className={s.gGrid}>
        {projects.map((p) => {
          const on = picked.includes(p.slug);
          return (
            <button key={p.slug} type="button" className={`${s.card} ${on ? s.cardOn : ""}`} disabled={on || full} onClick={() => leave(p.slug)} data-g>
              <span className={s.cardPic}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {p.cover ? <img src={p.cover} alt="" loading="lazy" decoding="async" draggable={false} /> : null}
                {p.sale ? <SaleBadge label={p.sale} className={s.cardSale} /> : null}
                <span className={s.cardTick} aria-hidden>
                  ✓
                </span>
              </span>
              <span className={s.cardName}>{p.name}</span>
              <span className={s.cardCat}>{p.category}</span>
            </button>
          );
        })}
      </div>
      <div className={s.gFoot} data-g>
        <Link href={`/${locale}/work`} className={s.ghost}>
          {labels.allProjects} →
        </Link>
      </div>
    </div>
  );
}
