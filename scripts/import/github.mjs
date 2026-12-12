// A GitHub repository as an import source ("dodaj projekt z gita" in the bot).
// The repository is cloned (or pulled) into .capture/repos/<owner>__<name>. The token, when there is one
// (GITHUB_TOKEN, read-only), goes to git only through the environment: it is never written to the
// clone's .git/config and never logged. Then: the live address (the repository's "Website", the
// project's known address, its last GitHub deployment) when it answers; otherwise the folder runs here.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/** "owner/name" from a GitHub repository link, else null. */
export function parseRepo(s) {
  const m = String(s ?? "")
    .trim()
    .match(/^(?:https?:\/\/|git@)?(?:www\.)?github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

const token = () => (process.env.GITHUB_TOKEN ?? "").trim();

async function api(p) {
  const res = await fetch(`https://api.github.com${p}`, {
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "portfolio-import",
      ...(token() ? { Authorization: `Bearer ${token()}` } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    if (res.status === 404) throw new Error(token() ? "GitHub: nie ma takiego repozytorium (albo token go nie widzi)." : "GitHub: nie widzę tego repozytorium — jeśli jest prywatne, dodaj GITHUB_TOKEN w .env.local.");
    if (res.status === 401) throw new Error("GitHub nie przyjął GITHUB_TOKEN (może wygasł).");
    if (res.status === 403 || res.status === 429) throw new Error("GitHub chwilowo ogranicza zapytania — spróbuj za kilka minut (z GITHUB_TOKEN limit jest dużo większy).");
    throw new Error(`GitHub: błąd ${res.status}`);
  }
  return res.json();
}

/** git with the token as an HTTP header from the environment (GIT_CONFIG_*), so it lands nowhere on disk. */
function git(args, cwd, log) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  if (token()) {
    const basic = Buffer.from(`x-access-token:${token()}`).toString("base64");
    Object.assign(env, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader", GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${basic}` });
  }
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let err = "";
    child.stderr.on("data", (b) => (err += b.toString()));
    child.stdout.on("data", () => {});
    child.on("error", (e) => reject(new Error(e.code === "ENOENT" ? "Na tym komputerze nie ma programu git — zainstaluj go (git-scm.com) i spróbuj jeszcze raz." : e.message)));
    child.on("exit", (code) => {
      if (code === 0) return resolve();
      const msg = err.replace(/x-access-token:[^@\s]+/g, "x-access-token:***").trim().split("\n").pop() ?? "";
      log?.(`git ${args[0]}: ${msg.slice(0, 200)}`);
      reject(new Error(`git ${args[0]} nie wyszedł${msg ? `: ${msg.slice(0, 160)}` : ""}`));
    });
  });
}

/** Does this address answer like a website? (2xx/3xx with HTML, 401/403 = a gated site, still live) */
async function answers(url) {
  if (!/^https?:\/\//i.test(url ?? "")) return false;
  try {
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "Mozilla/5.0 (portfolio-import)" } });
    if (res.status === 401 || res.status === 403) return true;
    if (!res.ok) return false;
    return /html/i.test(res.headers.get("content-type") ?? "html");
  } catch {
    return false;
  }
}

/** The address of the last successful GitHub deployment (Vercel / Netlify / Pages report it there). */
async function deploymentUrl(full) {
  try {
    const deps = await api(`/repos/${full}/deployments?per_page=10`);
    // production first
    const sorted = [...deps].sort((a, b) => Number(/prod/i.test(b.environment)) - Number(/prod/i.test(a.environment)));
    for (const d of sorted) {
      const st = await api(`/repos/${full}/deployments/${d.id}/statuses?per_page=5`).catch(() => []);
      const ok = st.find((s) => s.state === "success" && (s.environment_url || s.target_url));
      if (ok) return ok.environment_url || ok.target_url;
    }
  } catch {}
  return "";
}

/**
 * → { full, dir, live, info: { description, homepage, language, topics, pushedAt, defaultBranch } }
 * `known` = the address the portfolio already has for this project (tried first).
 */
export async function prepareRepo(src, { root, known, log }) {
  const full = parseRepo(src);
  if (!full) throw new Error(`To nie jest link do repozytorium GitHub: ${src}`);
  const meta = await api(`/repos/${full}`);
  const info = {
    description: meta.description ?? "",
    homepage: (meta.homepage ?? "").trim(),
    language: meta.language ?? "",
    topics: meta.topics ?? [],
    pushedAt: meta.pushed_at,
    defaultBranch: meta.default_branch,
    private: Boolean(meta.private),
    name: meta.name,
  };
  log?.(`GitHub: ${meta.full_name}${info.private ? " (prywatne)" : ""} · ostatni push ${String(info.pushedAt).slice(0, 10)}`);

  const dir = path.join(root, ".capture", "repos", meta.full_name.replace("/", "__"));
  const remote = `https://github.com/${meta.full_name}.git`;
  if (fs.existsSync(path.join(dir, ".git"))) {
    log?.("Pobieram najnowszą wersję repozytorium…");
    await git(["fetch", "--depth", "1", "origin", info.defaultBranch], dir, log);
    await git(["reset", "--hard", "FETCH_HEAD"], dir, log);
    await git(["clean", "-fd", "-e", "node_modules", "-e", ".venv"], dir, log).catch(() => {});
  } else {
    log?.("Klonuję repozytorium…");
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.rmSync(dir, { recursive: true, force: true });
    await git(["clone", "--depth", "1", "--branch", info.defaultBranch, remote, dir], root, log);
  }

  // where it lives online: the portfolio's address, the repo's "Website", its last deployment
  let live = "";
  const tried = new Set();
  for (const cand of [known, info.homepage, await deploymentUrl(meta.full_name)]) {
    const u = cand && !/^https?:\/\//i.test(cand) && /\./.test(cand) ? `https://${cand}` : cand;
    if (!u || tried.has(u) || /github\.com\//i.test(u)) continue;
    tried.add(u);
    if (await answers(u)) {
      live = u;
      break;
    }
  }
  log?.(live ? `Strona online: ${live}` : "Brak działającej strony online — uruchomię projekt tutaj.");
  return { full: meta.full_name, dir, live, info };
}
