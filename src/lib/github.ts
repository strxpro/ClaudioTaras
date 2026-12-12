import "server-only";
import { kv } from "./db";
import type { Project } from "./types";

/**
 * GitHub for the bot: "dodaj projekt z gita" lists Claudio's repositories (last pushed first) with a
 * button each; the computer then clones the one he picks and records it (scripts/import/run.mjs).
 *   GITHUB_TOKEN  a fine-grained token, read-only "Contents" + "Metadata" (private repos too)
 *   GITHUB_USER   his login — enough on its own for public repositories
 * The list is kept for 10 minutes (kv "gh:repos") so the bot doesn't ask GitHub on every message.
 */
export type Repo = {
  /** owner/name */
  full: string;
  name: string;
  url: string;
  /** the address set on the repository ("Website"), if any */
  homepage?: string;
  description?: string;
  pushedAt: string;
  private: boolean;
  language?: string;
};

const token = () => process.env.GITHUB_TOKEN?.trim() ?? "";
const user = () => process.env.GITHUB_USER?.trim() ?? "";
export const githubReady = () => Boolean(token() || user());

type RawRepo = { full_name: string; name: string; html_url: string; homepage: string | null; description: string | null; pushed_at: string; private: boolean; fork: boolean; archived: boolean; language: string | null };

async function gh<T>(path: string): Promise<T> {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "portfolio-bot",
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error("GitHub nie przyjął tokenu — sprawdź GITHUB_TOKEN (może wygasł).");
    if (res.status === 403 || res.status === 429) throw new Error("GitHub chwilowo ogranicza zapytania — spróbuj za kilka minut (z GITHUB_TOKEN limit jest dużo większy).");
    if (res.status === 404) throw new Error(token() ? "GitHub: nie znalazłem tego repozytorium." : `GitHub: nie ma użytkownika „${user()}” albo repozytorium jest prywatne (dodaj GITHUB_TOKEN).`);
    throw new Error(`GitHub: błąd ${res.status}`);
  }
  return (await res.json()) as T;
}

const toRepo = (r: RawRepo): Repo => ({
  full: r.full_name,
  name: r.name,
  url: r.html_url,
  homepage: r.homepage?.trim() || undefined,
  description: r.description?.trim() || undefined,
  pushedAt: r.pushed_at,
  private: r.private,
  language: r.language ?? undefined,
});

/** His repositories, last pushed first (forks and archived ones left out). */
export async function listRepos(fresh = false): Promise<Repo[]> {
  if (!githubReady()) throw new Error("GitHub nie jest podłączony — dodaj GITHUB_USER (Twój login) i najlepiej GITHUB_TOKEN (patrz TELEGRAM.md).");
  if (!fresh) {
    const c = await kv.get<{ at: number; repos: Repo[] }>("gh:repos").catch(() => null);
    if (c && Date.now() - c.at < 10 * 60_000) return c.repos;
  }
  const raw: RawRepo[] = [];
  for (let page = 1; page <= 3; page++) {
    const batch = token()
      ? await gh<RawRepo[]>(`/user/repos?per_page=100&page=${page}&sort=pushed&affiliation=owner,collaborator,organization_member`)
      : await gh<RawRepo[]>(`/users/${encodeURIComponent(user())}/repos?per_page=100&page=${page}&sort=pushed`);
    raw.push(...batch);
    if (batch.length < 100) break;
  }
  const repos = raw
    .filter((r) => !r.fork && !r.archived)
    .map(toRepo)
    .sort((a, b) => b.pushedAt.localeCompare(a.pushedAt));
  await kv.set("gh:repos", { at: Date.now(), repos }).catch(() => {});
  return repos;
}

/** The cached list only (no network) — for the bot's context on every message. */
export async function cachedRepos(): Promise<Repo[]> {
  const c = await kv.get<{ at: number; repos: Repo[] }>("gh:repos").catch(() => null);
  return c?.repos ?? [];
}

/** "owner/name" from a GitHub link (https://github.com/o/r, …/tree/main, .git, github:o/r), else null. */
export function parseRepo(s?: string | null): string | null {
  if (!s) return null;
  const m = String(s)
    .trim()
    .match(/^(?:https?:\/\/|git@)?(?:www\.)?github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$|^github:([\w.-]+)\/([\w.-]+)$/i);
  if (!m) return null;
  return `${m[1] ?? m[3]}/${m[2] ?? m[4]}`;
}

export const repoUrl = (full: string) => `https://github.com/${full}`;

/** The repository a project came from (its import source, or a GitHub link as its address). */
export const repoOf = (p: Pick<Project, "source" | "url">) => parseRepo(p.source) ?? parseRepo(p.url);

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");

/** The portfolio project made from this repository, if there is one (by source, address or name). */
export function projectForRepo(r: Repo, projects: Project[]): Project | undefined {
  const full = r.full.toLowerCase();
  const host = (u?: string) => (u ? u.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/.*$/, "").toLowerCase() : "");
  return (
    projects.find((p) => repoOf(p)?.toLowerCase() === full) ??
    (r.homepage ? projects.find((p) => p.url && host(p.url) === host(r.homepage)) : undefined) ??
    projects.find((p) => norm(p.slug) === norm(r.name) || norm(p.name) === norm(r.name))
  );
}

/** When the code was last pushed (one repository; null when unknown). */
export async function pushedAt(full: string): Promise<string | null> {
  const cached = (await cachedRepos()).find((r) => r.full.toLowerCase() === full.toLowerCase());
  try {
    return (await gh<RawRepo>(`/repos/${full}`)).pushed_at;
  } catch {
    return cached?.pushedAt ?? null;
  }
}

/** "2 dni temu" — short Polish relative time for the bot. */
export function ago(iso?: string | null): string {
  if (!iso) return "—";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  if (min < 2) return "przed chwilą";
  if (min < 60) return `${min} min temu`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} godz. temu`;
  const d = Math.round(h / 24);
  if (d === 1) return "wczoraj";
  if (d < 30) return `${d} dni temu`;
  const mo = Math.round(d / 30);
  if (mo < 12) return `${mo} mies. temu`;
  return `${Math.round(mo / 12)} lat temu`;
}
