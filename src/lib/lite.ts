/**
 * "Lite" mode for weak phones: the html element gets the class `lite` and a `lite` event fires on window.
 * The heavy effects (the 3D gallery, the hero cards, the film grain) then do less: a lower resolution,
 * ~30 fps, no extra overlay. Everything still shows; it just costs the phone less.
 *
 * It switches on when the device says it is weak (few cores, little memory, Save-Data, a 2G/3G link),
 * or when the page keeps dropping frames on it for a few seconds (measured, not guessed). The choice is
 * kept for the visit (sessionStorage), so the next page starts light at once.
 */
const KEY = "ct-lite";

type Nav = Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };

/** What the device itself tells about its strength (read once, client only). */
export function deviceIsWeak(): boolean {
  if (typeof navigator === "undefined") return false;
  const n = navigator as Nav;
  const cores = n.hardwareConcurrency || 8;
  const mem = n.deviceMemory ?? 8;
  const c = n.connection;
  return cores <= 4 || mem <= 2 || !!c?.saveData || /(^|-)2g$|^3g$/.test(c?.effectiveType || "");
}

export function isLite(): boolean {
  return typeof document !== "undefined" && document.documentElement.classList.contains("lite");
}

export function setLite() {
  if (isLite()) return;
  document.documentElement.classList.add("lite");
  try {
    sessionStorage.setItem(KEY, "1");
  } catch {}
  window.dispatchEvent(new Event("lite"));
}

/** Runs `cb` now if lite is on, and again whenever it switches on later. Returns the unsubscribe. */
export function onLite(cb: () => void): () => void {
  if (isLite()) cb();
  window.addEventListener("lite", cb);
  return () => window.removeEventListener("lite", cb);
}

/**
 * Turn lite on for a weak device, or watch the frame rate for a while and turn it on when the phone
 * keeps falling under ~40 fps (two 1.5 s windows in a row, measured only while the page is visible
 * and after the first seconds of loading). Returns the cleanup.
 */
export function watchLite(): () => void {
  let remembered = false;
  try {
    remembered = sessionStorage.getItem(KEY) === "1";
  } catch {}
  if (remembered || deviceIsWeak()) {
    setLite();
    return () => {};
  }
  let raf = 0;
  let last = 0;
  let frames = 0;
  let spent = 0;
  let slow = 0;
  let windows = 0;
  const start = performance.now() + 4000; // hydration, fonts and first uploads are not the phone's pace
  const tick = (t: number) => {
    raf = requestAnimationFrame(tick);
    if (document.hidden || t < start) {
      last = 0;
      return;
    }
    if (last) {
      const dt = t - last;
      // a pause (tab switch, a dialog) is not a slow frame
      if (dt < 250) {
        frames++;
        spent += dt;
      }
    }
    last = t;
    if (spent < 1500) return;
    const avg = spent / frames;
    frames = 0;
    spent = 0;
    windows++;
    slow = avg > 25 ? slow + 1 : 0;
    if (slow >= 2) {
      cancelAnimationFrame(raf);
      setLite();
    } else if (windows >= 20) cancelAnimationFrame(raf); // half a minute of smooth frames: it copes
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}
