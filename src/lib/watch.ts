import "server-only";
import crypto from "node:crypto";
import { db, kv } from "./db";
import { githubReady, listRepos, repoOf, repoUrl } from "./github";
import { launchImport } from "./importer";
import { queueWork, viaWorker, workQueue } from "./worker";
import type { Project } from "./types";

/**
 * The automatic check of the projects that are online. Every few hours (kv "watch:cfg", 6 h by default;
 * the assistant's clock knocks, assistant/tick.ts), each live project's page is read and compared with
 * what it looked like last time:
 *   - its fingerprint = short hashes of the visible text (digits ignored: dates, prices and counters
 *     move every day) and of the picture names (build hashes ignored). A changed page = less than 85 %
 *     in common with last time. A page that differs on every load (rotating reviews, random order) is
 *     read twice and only what both loads share is compared, so it doesn't count as "changed".
 *   - projects from GitHub that are not online: a new push counts as a change.
 * A change → the computer records the project again (new screenshots and videos; texts only when he
 * asks — the button under the message, or "texts" in the settings) and Telegram says what happened.
 * The first check only remembers each page; nothing is recorded then.
 */
export type WatchCfg = { on: boolean; hours: number; texts: boolean; skip: string[] };
export type WatchEntry = {
  sig?: string[];
  title?: string;
  checkedAt?: string;
  /** the last time the page (or the repository) was seen to change */
  changedAt?: string;
  /** last push to its GitHub repository */
  pushedAt?: string;
  /** how similar the page was to last time (0–1), for /zmiany */
  similarity?: number;
  error?: string;
  errors?: number;
  /** the last automatic re-recording that was ordered */
  queuedAt?: string;
};
export type WatchState = Record<string, WatchEntry>;
export type WatchChange = { project: Project; why: "site" | "push"; similarity?: number; note: string };
export type WatchRun = {
  at: string;
  checked: number;
  changed: WatchChange[];
  errors: { name: string; error: string }[];
  baseline: number;
  /** sites that just failed for the third time in a row (told once, on the clock's round) */
  down: { name: string; url?: string; error: string }[];
};

/** 1 strona · 2 strony · 5 stron */
export const plural = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many;

const DEFAULT: WatchCfg = { on: true, hours: 6, texts: false, skip: [] };
const HOURS = [1, 2, 3, 4, 6, 8, 12, 24];
const SAME = 0.85;

export async function watchCfg(): Promise<WatchCfg> {
  const c = await kv.get<Partial<WatchCfg>>("watch:cfg").catch(() => null);
  return { ...DEFAULT, ...(c ?? {}), skip: c?.skip ?? [] };
}

export async function setWatchCfg(patch: Partial<WatchCfg>): Promise<WatchCfg> {
  const cur = await watchCfg();
  const next = { ...cur, ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) } as WatchCfg;
  // whole divisors of a day only, so the checks fall at the same hours every day
  next.hours = HOURS.reduce((best, h) => (Math.abs(h - next.hours) < Math.abs(best - next.hours) ? h : best), 6);
  await kv.set("watch:cfg", next);
  return next;
}

export const watchState = async () => (await kv.get<WatchState>("watch:state").catch(() => null)) ?? {};
export const watchLast = () => kv.get<WatchRun>("watch:last").catch(() => null);

/** Projects worth checking: on the site, online, with an address (or a GitHub repository). */
export function watchable(p: Project, cfg: WatchCfg) {
  if (cfg.skip.includes(p.id)) return false;
  const live = p.status === "live" && /^https?:\/\//i.test(p.url ?? "") && !p.locked;
  return live || Boolean(p.repo ?? repoOf(p));
}

/* ─── the fingerprint of a page ───────────────────────────────────────────── */

const h = (s: string) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 10);

const decode = (s: string) =>
  s
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** "hero.4f3a2b1c.jpg" / "hero-4f3a2b1c9.webp" / "/_next/image?url=%2Fimg%2Fhero.jpg&w=1080" → "hero.jpg" */
function pictureName(src: string) {
  let s = src.trim();
  const inner = s.match(/[?&]url=([^&]+)/);
  if (inner) s = decodeURIComponent(inner[1]);
  s = s.split(/[?#]/)[0];
  const base = s.split("/").pop() ?? "";
  if (!/\.(jpe?g|png|webp|avif|gif|svg|mp4|webm)$/i.test(base)) return "";
  return base.toLowerCase().replace(/[._-][a-f0-9]{6,}(?=\.)/g, "").replace(/[._-][a-z0-9_-]{16,}(?=\.)/gi, "");
}

export type Fingerprint = { sig: string[]; title: string; words: number };

/** Read a page and turn it into a set of short hashes (text segments + picture names). */
export async function fingerprint(url: string): Promise<Fingerprint> {
  const res = await fetch(url, {
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    headers: { "User-Agent": "Mozilla/5.0 (compatible; portfolio-watch/1.0)", Accept: "text/html", "Accept-Language": "pl,it;q=0.8,en;q=0.6" },
  });
  // a password, or a firewall that keeps robots out: not a broken site, so never a "doesn't answer" alert
  if (res.status === 401 || res.status === 403 || res.status === 429) throw Object.assign(new Error(res.status === 401 ? "strona za hasłem" : `strona nie wpuszcza automatu (${res.status})`), { soft: true });
  if (!res.ok) throw new Error(`strona odpowiada błędem ${res.status}`);
  const html = (await res.text()).slice(0, 2_000_000);
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim().slice(0, 120);
  const pics = new Set<string>();
  for (const m of html.matchAll(/<(?:img|source|video)\b[^>]*?\s(?:src|srcset|poster|data-src)=["']([^"']+)["']/gi))
    for (const part of m[1].split(",")) {
      const n = pictureName(part.trim().split(/\s+/)[0]);
      if (n) pics.add(n);
    }
  const og = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i)?.[1];
  if (og && pictureName(og)) pics.add(pictureName(og));
  const metas = [...html.matchAll(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/gi)].map((m) => m[1]);
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|p|div|li|h[1-6]|section|article|header|footer|nav|a|button|span|td|th|label|figcaption|blockquote)\b[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  const segs = new Set<string>();
  for (const raw of [...metas, ...decode(body).split(/\n+/)]) {
    const t = raw.replace(/\s+/g, " ").trim().toLowerCase().replace(/\d+/g, "#");
    if (t.length >= 3 && /\p{L}/u.test(t)) segs.add(t.slice(0, 300));
  }
  let sig = [...[...segs].map((s) => `t${h(s)}`), ...[...pics].map((p) => `p${h(p)}`)];
  // a page drawn only by JavaScript has almost no text: its build files are all there is to compare
  if (segs.size < 8) {
    for (const m of html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)=["']([^"']+\.(?:js|css))(?:\?[^"']*)?["']/gi)) sig.push(`a${h(m[1].split("/").pop() ?? m[1])}`);
  }
  sig = [...new Set(sig)].sort().slice(0, 600);
  return { sig, title, words: segs.size };
}

const jaccard = (a: string[], b: string[]) => {
  if (!a.length && !b.length) return 1;
  const B = new Set(b);
  let both = 0;
  for (const x of a) if (B.has(x)) both++;
  return both / (a.length + b.length - both);
};
/** how much of `core` is in `base` (0–1) */
const within = (core: string[], base: string[]) => {
  if (!core.length) return 1;
  const B = new Set(base);
  return core.filter((x) => B.has(x)).length / core.length;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Compare one page with last time. → the new signature and how similar it is (1 = the same). */
async function checkPage(url: string, base?: string[]) {
  const a = await fingerprint(url);
  if (!base?.length) return { sig: a.sig, title: a.title, similarity: 1, first: true };
  let sim = jaccard(base, a.sig);
  let sig = a.sig;
  if (sim < SAME) {
    // read it again: a page that is different on every load is compared only by what both loads share
    await sleep(3000);
    const b = await fingerprint(url).catch(() => null);
    if (b && jaccard(a.sig, b.sig) < 0.95) {
      const B = new Set(b.sig);
      sig = a.sig.filter((x) => B.has(x));
      sim = within(sig, base);
    }
  }
  return { sig, title: a.title, similarity: Math.round(sim * 100) / 100, first: false };
}

/* ─── one round ───────────────────────────────────────────────────────────── */

/** Is the computer already recording / about to record this project? */
async function alreadyQueued(p: Project) {
  const q = await workQueue().catch(() => []);
  return q.some((j) => j.projectId === p.id || j.slug === p.slug);
}

/** Order the re-recording of a changed project. → a line for Telegram. */
export async function rerecord(p: Project, texts: boolean, chatId?: number): Promise<string> {
  if (viaWorker()) {
    if (await alreadyQueued(p)) return "Komputer już ma to w kolejce.";
    return queueWork({ kind: "refresh", slug: p.slug, projectId: p.id, name: p.name, texts, chatId });
  }
  const r = await launchImport({ source: (p.status === "live" && p.url) || p.source || (p.repo ? repoUrl(p.repo) : "") || p.url || "", projectId: p.id, publish: p.published, deploy: false, notifyChat: chatId });
  return r.error ? `⚠️ ${r.error}` : "📸 Nagrywam od nowa — dam znać, gdy skończę.";
}

/**
 * Check every watched project (or only `only`, a project id). Saves the state; orders re-recordings
 * when `act` (the clock: yes; "sprawdź teraz": yes). Several pages at a time, ~15 s each at most.
 */
export async function runWatch(opts: { only?: string; act?: boolean; chatId?: number; budgetMs?: number } = {}): Promise<WatchRun> {
  const stopAt = Date.now() + (opts.budgetMs ?? 200_000);
  const cfg = await watchCfg();
  const projects = (await db.projects({ all: true })).filter((p) => (opts.only ? p.id === opts.only : p.published && watchable(p, cfg)));
  const state = await watchState();
  const run: WatchRun = { at: new Date().toISOString(), checked: 0, changed: [], errors: [], baseline: 0, down: [] };

  // the last push of each repository: one list from GitHub instead of one question per project
  const pushes = new Map<string, string>();
  if (githubReady() && projects.some((p) => p.repo ?? repoOf(p))) {
    for (const r of await listRepos(true).catch(() => [])) pushes.set(r.full.toLowerCase(), r.pushedAt);
  }

  const one = async (p: Project) => {
    const prev = state[p.id] ?? {};
    const next: WatchEntry = { ...prev, checkedAt: run.at };
    const full = (p.repo ?? repoOf(p))?.toLowerCase();
    const pushed = full ? pushes.get(full) : undefined;
    const newPush = Boolean(pushed && prev.pushedAt && pushed > prev.pushedAt);
    if (pushed) next.pushedAt = pushed;
    const live = p.status === "live" && /^https?:\/\//i.test(p.url ?? "") && !p.locked;
    try {
      if (live) {
        const c = await checkPage(p.url!, prev.sig);
        next.sig = c.sig;
        next.title = c.title;
        next.similarity = c.similarity;
        next.error = undefined;
        next.errors = 0;
        run.checked++;
        if (c.first) run.baseline++;
        else if (c.similarity < SAME) {
          next.changedAt = run.at;
          run.changed.push({ project: p, why: "site", similarity: c.similarity, note: newPush ? "po nowym pushu na GitHubie" : "" });
        }
      } else if (full && pushed) {
        run.checked++;
        if (!prev.pushedAt) run.baseline++;
        if (newPush) {
          next.changedAt = pushed;
          run.changed.push({ project: p, why: "push", note: "" });
        }
      }
    } catch (e) {
      const msg = (e as Error).message;
      next.error = (/fetch failed|abort|timeout|ENOTFOUND|ECONN/i.test(msg) ? "strona nie odpowiada" : msg).slice(0, 120);
      const soft = Boolean((e as { soft?: boolean }).soft);
      next.errors = soft ? (prev.errors ?? 0) : (prev.errors ?? 0) + 1;
      run.errors.push({ name: p.name, error: next.error });
      if (!soft && next.errors === 3) run.down.push({ name: p.name, url: p.url, error: next.error });
    }
    state[p.id] = next;
  };

  // five pages at a time; what doesn't fit in the time budget waits for the next round
  const queue = [...projects];
  await Promise.all(
    Array.from({ length: Math.min(5, queue.length) }, async () => {
      for (let p = queue.shift(); p && Date.now() < stopAt; p = queue.shift()) await one(p);
    }),
  );

  if (opts.act !== false)
    for (const c of run.changed) {
      const line = await rerecord(c.project, cfg.texts, opts.chatId).catch((e) => `⚠️ ${(e as Error).message}`);
      c.note = [c.note, line].filter(Boolean).join(" · ");
      state[c.project.id] = { ...state[c.project.id], queuedAt: run.at };
    }

  // projects that are gone don't stay in the state
  const all = new Set((await db.projects({ all: true })).map((p) => p.id));
  for (const id of Object.keys(state)) if (!all.has(id)) delete state[id];
  await kv.set("watch:state", state);
  if (!opts.only) await kv.set("watch:last", { ...run, changed: run.changed.map((c) => ({ ...c, project: { id: c.project.id, slug: c.project.slug, name: c.project.name } as Project })) });
  return run;
}

/** "Every 6 h · last: 2 h ago · 1 change" — for /stats. */
export async function watchLine() {
  const [cfg, last] = await Promise.all([watchCfg(), watchLast()]);
  if (!cfg.on) return "🔎 Auto-sprawdzanie stron: wyłączone";
  const ago = last ? Math.round((Date.now() - Date.parse(last.at)) / 3600_000) : null;
  return `🔎 Auto-sprawdzanie stron: co ${cfg.hours} godz.${cfg.texts ? " (+ nowe opisy)" : ""} · ostatnio: ${ago === null ? "jeszcze nie" : ago < 1 ? "przed chwilą" : `${ago} godz. temu`}${last ? ` · ${last.checked} ${plural(last.checked, "strona", "strony", "stron")}, zmian: ${last.changed.length}` : ""}`;
}
