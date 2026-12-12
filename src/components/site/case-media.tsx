"use client";

import { AeImage, type AeEffect } from "@/components/media/ae-image";
import { LazyVideo } from "@/components/media/lazy-video";
import { useLightbox, type Shot } from "@/components/media/lightbox";

type Props = {
  name: string;
  clips: string[];
  screens: Shot[];
  pages: Shot[];
  extra: Shot[];
  mobile: Shot[];
  labels: { how: string; screens: string; pages: string; admin: string; mobile: string; close: string; prev: string; next: string; open: string };
};

const FX: AeEffect[] = ["wipe", "blinds", "pixels", "wipe-side", "zoom"];

/**
 * Project media: short "how it works" loops (one per section of the site), then every screen —
 * sections, sub-pages, admin/extra views and mobile — each opening in the masked pop-out viewer.
 */
export function CaseMedia({ name, clips, screens, pages, extra, mobile, labels }: Props) {
  // the loops come first in the viewer, then every screen — one continuous pop-out sequence
  const clipShots: Shot[] = clips.map((src, i) => ({ src: src.replace(/\.mp4(\?|$)/, ".webp$1"), video: src, alt: `${name} — ${labels.how} ${i + 1}` }));
  const all = [...clipShots, ...screens, ...pages, ...extra, ...mobile];
  const C = clipShots.length;
  const lb = useLightbox(all, { close: labels.close, prev: labels.prev, next: labels.next });
  const tile = (shot: Shot, i: number, className?: string, tall?: boolean) => {
    return (
      <button
        key={shot.src}
        type="button"
        data-bend
        ref={lb.register(i)}
        onClick={() => lb.show(i)}
        // phones: the tall phone screens sit in a swipeable strip (two and a bit in view), not a half-empty grid
        className={`group relative block overflow-hidden rounded-2xl text-left ${tall ? "w-[44%] shrink-0 snap-start sm:w-full" : "w-full"} ${className ?? ""}`}
        data-cursor={labels.open}
      >
        <AeImage src={shot.src} alt={shot.alt} effect={FX[i % FX.length]} parallax={false} className={`w-full bg-bone ${tall ? "aspect-[390/844]" : "aspect-[16/10]"}`} imgClassName="object-top transition-transform duration-[1.2s] ease-expo group-hover:scale-[1.03]" delay={(i % 3) * 0.06}
          // resized copies that fit the tile: phone shots ~44% of a phone screen, desktop shots the full column
          sizes={tall ? "(max-width: 639px) 44vw, (max-width: 1023px) 31vw, 19vw" : "(max-width: 1440px) 94vw, 1360px"}
          maxW={tall ? 828 : 1920}
        />
        <span className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-night/80 text-sm text-cream opacity-0 backdrop-blur transition-opacity duration-300 group-hover:opacity-100">＋</span>
      </button>
    );
  };

  const group = (title: string, shots: Shot[], offset: number, tall?: boolean, first?: boolean) =>
    shots.length ? (
      <div key={title} className={first ? "" : "mt-14 md:mt-[12vh]"}>
        {first ? null : (
          <h3 className="display mb-5 flex items-baseline gap-3 text-[clamp(1.8rem,3vw,2.8rem)] md:mb-6">
            {title} <span className="text-[0.55em] text-ink/30">{String(shots.length).padStart(2, "0")}</span>
          </h3>
        )}
        <div
          className={
            tall
              ? "-mx-[var(--gutter)] flex snap-x snap-mandatory scroll-px-[var(--gutter)] gap-3 overflow-x-auto overscroll-x-contain px-[var(--gutter)] pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-4 sm:overflow-visible sm:px-0 sm:pb-0 lg:grid-cols-5 [&::-webkit-scrollbar]:hidden"
              : "grid gap-4 md:gap-6"
          }
        >
          {shots.map((s, j) => tile(s, offset + j, "", tall))}
        </div>
      </div>
    ) : null;

  return (
    <>
      {clips.length ? (
        <section data-theme="dark" className="bg-night py-16 text-cream md:py-[14vh]">
          <div className="gutter">
            <h2 className="display mb-8 text-center text-[clamp(2.4rem,5vw,5rem)] md:mb-10">{labels.how}</h2>
            <div className={`mx-auto grid gap-4 ${clips.length === 1 ? "max-w-5xl" : clips.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"}`}>
              {clipShots.map((c, i) => (
                <button
                  key={c.video}
                  type="button"
                  ref={lb.register(i)}
                  onClick={() => lb.show(i)}
                  data-cursor={labels.open}
                  className={`group relative block overflow-hidden rounded-2xl bg-ink-2 text-left ${clips.length === 3 && i === 0 ? "md:col-span-2 md:row-span-2" : ""}`}
                >
                  <LazyVideo mp4={c.video} poster={c.src} className="aspect-[16/10] size-full object-cover object-top transition-transform duration-[1.2s] ease-expo group-hover:scale-[1.03]" label={c.alt} />
                  <span className="absolute left-3 top-3 rounded-full bg-acid px-2.5 py-0.5 text-xs font-semibold text-night">{String(i + 1).padStart(2, "0")}</span>
                  <span className="absolute right-3 top-3 grid size-9 place-items-center rounded-full bg-night/80 text-sm text-cream opacity-0 backdrop-blur transition-opacity duration-300 group-hover:opacity-100">＋</span>
                </button>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      <section data-theme="light" className="gutter py-16 md:py-[14vh]">
        <h2 className="display mb-8 text-center text-[clamp(2.4rem,5vw,5rem)] md:mb-12">{labels.screens}</h2>
        {group(labels.screens, screens, C, false, true)}
        {group(labels.pages, pages, C + screens.length)}
        {group(labels.admin, extra, C + screens.length + pages.length)}
        {group(labels.mobile, mobile, C + screens.length + pages.length + extra.length, true)}
      </section>
      {lb.portal}
    </>
  );
}
