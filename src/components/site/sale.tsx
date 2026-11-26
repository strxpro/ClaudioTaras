import type { CSSProperties } from "react";
import s from "./sale.module.css";

/*
 * "For sale" marks for finished systems Claudio sells (project.forSale):
 *   SaleBadge — a small tangerine price-tag pill with a light sweep (lists, carousel, picker)
 *   SaleSeal  — a round sticker with the words running around a tag (the project's hero)
 * Plain markup + CSS (compositor-only animations), usable from server and client components.
 */

function TagIcon({ size = 12 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className={s.icon}>
      <path d="M3 12.6V4.5A1.5 1.5 0 0 1 4.5 3h8.1a1.5 1.5 0 0 1 1.06.44l7.4 7.4a1.5 1.5 0 0 1 0 2.12l-8.1 8.1a1.5 1.5 0 0 1-2.12 0l-7.4-7.4A1.5 1.5 0 0 1 3 12.6Z" />
      <circle cx="8" cy="8" r="1.7" />
    </svg>
  );
}

export function SaleBadge({ label, className = "", style }: { label: string; className?: string; style?: CSSProperties }) {
  return (
    <span className={`${s.badge} ${className}`} style={style}>
      <TagIcon />
      {label}
    </span>
  );
}

/** The round sticker; `href` makes it a link (to the sale section of the page). */
export function SaleSeal({ label, href, className = "" }: { label: string; href?: string; className?: string }) {
  const words = `${label.toUpperCase()} • `;
  // repeat the words so the ring is full whatever the language
  const ring = words.repeat(Math.max(2, Math.ceil(46 / words.length)));
  const inner = (
    <>
      <svg viewBox="0 0 120 120" className={s.ring} aria-hidden>
        <defs>
          <path id="sale-ring" d="M60 60m-45 0a45 45 0 1 1 90 0a45 45 0 1 1-90 0" />
        </defs>
        <text>
          <textPath href="#sale-ring" textLength="282" lengthAdjust="spacingAndGlyphs">
            {ring}
          </textPath>
        </text>
      </svg>
      <span className={s.sealCore}>
        <TagIcon size={26} />
      </span>
      <span className="sr-only">{label}</span>
    </>
  );
  return href ? (
    <a href={href} className={`${s.seal} ${className}`} aria-label={label}>
      {inner}
    </a>
  ) : (
    <span className={`${s.seal} ${className}`}>{inner}</span>
  );
}
