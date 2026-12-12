import "server-only";
import crypto from "node:crypto";
import { db, kv } from "../db";
import { ago, githubReady, listRepos, projectForRepo, repoOf, repoUrl, type Repo } from "../github";
import type { Project } from "../types";
import { plural, rerecord, runWatch, setWatchCfg, watchCfg, watchLast, watchLine, watchState, watchable, type WatchRun } from "../watch";
import { propose } from "./plan";
import { answer, edit, esc, send, typing, type Button } from "./telegram";
import type { InstantAction } from "./instant-schema";

export { describeInstant, isInstant } from "./instant-schema";

const site = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
const norm = (s = "") =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "");
const when = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("pl-PL", { timeZone: "Europe/Rome", day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const findProject = (projects: Project[], s?: string) =>
  s ? projects.find((p) => p.slug === s || norm(p.name) === norm(s) || norm(p.slug) === norm(s)) : undefined;

export async function runInstant(a: InstantAction, chat: number) {
  switch (a.type) {
    case "git_list":
      return repoList(chat, { query: a.query });
    case "watch_now": {
      const projects = await db.projects({ all: true });
      const p = findProject(projects, a.slug);
      if (a.slug && !p) return void (await send(chat, `Nie znam projektu „${esc(a.slug)}”.`));
      await send(chat, p ? `🔎 Sprawdzam <b>${esc(p.name)}</b>…` : "🔎 Sprawdzam wszystkie strony online… (do minuty)");
      const run = await typing(chat, () => runWatch({ only: p?.id, chatId: chat, budgetMs: 95_000 }));
      return void (await send(chat, runText(run, { manual: true }), runButtons(run)));
    }
    case "watch_settings": {
      if (a.slug) {
        const projects = await db.projects({ all: true });
        const p = findProject(projects, a.slug);
        if (!p) return void (await send(chat, `Nie znam projektu „${esc(a.slug)}”.`));
        const cfg = await watchCfg();
        const skip = a.watch === false ? [...new Set([...cfg.skip, p.id])] : cfg.skip.filter((x) => x !== p.id);
        await setWatchCfg({ skip });
        if (a.on === undefined && a.hours === undefined && a.texts === undefined)
          return void (await send(chat, a.watch === false ? `🔕 Nie będę sprawdzał <b>${esc(p.name)}</b>.` : `🔎 <b>${esc(p.name)}</b> znów jest sprawdzany.`));
      }
      const cfg = await setWatchCfg({ on: a.on, hours: a.hours, texts: a.texts });
      return void (await send(
        chat,
        cfg.on
          ? `🔎 Sprawdzam strony co <b>${cfg.hours} godz.</b> Gdy któraś się zmieni, Twój komputer nagra nowe zrzuty i wideo${cfg.texts ? " i napisze nowe opisy" : " (opisy zostają — „przy zmianie pisz też nowe opisy” to zmienia)"}.${cfg.skip.length ? `\nPomijam: ${cfg.skip.length}.` : ""}`
          : "⏸ Automatyczne sprawdzanie stron wyłączone. „Włącz sprawdzanie stron” — i wraca.",
      ));
    }
    case "changes_list":
      return void (await send(chat, await changesText(a.slug), [[{ text: "🔎 Sprawdź strony teraz", data: "wn:" }]]));
  }
}

/* ─── GitHub: the list with a button per repository ───────────────────────── */

const PAGE = 8;
type Listed = { at: number; repos: string[]; query?: string };

async function repoList(chat: number, o: { query?: string; page?: number; key?: string; msgId?: number; fresh?: boolean }) {
  if (!githubReady())
    return void (await send(
      chat,
      "🐙 GitHub nie jest jeszcze podłączony. Dodaj w Vercel (i w <code>.env.local</code> na komputerze):\n<code>GITHUB_USER</code> = Twój login na GitHubie\n<code>GITHUB_TOKEN</code> = token tylko do odczytu (żeby widzieć też prywatne repozytoria)\nInstrukcja: TELEGRAM.md → „GitHub”.",
    ));
  const [repos, projects] = await Promise.all([o.fresh ? listRepos(true) : typing(chat, () => listRepos()), db.projects({ all: true })]);
  const q = norm(o.query);
  let list = q ? repos.filter((r) => norm(r.name).includes(q) || norm(r.description).includes(q) || norm(r.full).includes(q)) : repos;
  const missing = q && !list.length;
  if (missing) list = repos;
  if (!list.length) return void (await send(chat, "🐙 Nie widzę żadnych repozytoriów na Twoim koncie GitHub."));
  const key = o.key ?? crypto.randomUUID().slice(0, 8);
  await kv.set(`bot:gitlist:${key}`, { at: Date.now(), repos: list.map((r) => r.full), query: missing ? undefined : o.query } satisfies Listed);
  const pages = Math.ceil(list.length / PAGE);
  const page = Math.min(Math.max(o.page ?? 0, 0), pages - 1);
  const shown = list.slice(page * PAGE, page * PAGE + PAGE);
  const rows = shown.map((r, k) => {
    const i = page * PAGE + k;
    const p = projectForRepo(r, projects);
    return `<b>${i + 1}. ${esc(r.name)}</b>${r.private ? " 🔒" : ""} · ${esc(ago(r.pushedAt))}${r.language ? ` · ${esc(r.language)}` : ""}${p ? ` · ✓ w portfolio` : ""}${r.description ? `\n   <i>${esc(r.description.slice(0, 90))}</i>` : ""}`;
  });
  const head = missing
    ? `🐙 Nie ma repozytorium „${esc(o.query!)}” — oto wszystkie (ostatnio zmieniane na górze):`
    : `🐙 <b>Twoje repozytoria</b>${o.query ? ` · „${esc(o.query)}”` : ""} — ostatnio zmieniane na górze${pages > 1 ? ` (${page + 1}/${pages})` : ""}:`;
  const text = `${head}\n\n${rows.join("\n")}\n\nWybierz projekt: ＋ = nowy w portfolio (trafi na samą górę), ↻ = już jest, nagram go od nowa. Najpierw pokażę plan.`;
  const buttons: Button[][] = [];
  for (let k = 0; k < shown.length; k += 2)
    buttons.push(
      shown.slice(k, k + 2).map((r, j) => {
        const i = page * PAGE + k + j;
        return { text: `${projectForRepo(r, projects) ? "↻" : "＋"} ${i + 1}. ${r.name}`.slice(0, 40), data: `gi:${key}:${i}` };
      }),
    );
  const nav: Button[] = [];
  if (page > 0) nav.push({ text: "◂ Poprzednie", data: `gp:${key}:${page - 1}` });
  if (page < pages - 1) nav.push({ text: "Następne ▸", data: `gp:${key}:${page + 1}` });
  nav.push({ text: "🔄", data: `gr:${key}:${page}` });
  buttons.push(nav);
  if (o.msgId) await edit(chat, o.msgId, text, buttons);
  else await send(chat, text, buttons);
}

/** He picked a repository: the plan (import, or refresh when it already is a project) with ✅ / ❌. */
async function pickRepo(chat: number, full: string) {
  const [repos, projects] = await Promise.all([listRepos().catch(() => [] as Repo[]), db.projects({ all: true })]);
  const r: Repo = repos.find((x) => x.full === full) ?? { full, name: full.split("/")[1], url: repoUrl(full), pushedAt: "", private: false };
  const p = projectForRepo(r, projects);
  if (p)
    return propose(chat, [{ type: "project_refresh", slug: p.slug, texts: true, source: repoUrl(full) }], `„${p.name}” już jest w portfolio — nagrać go od nowa z najnowszej wersji z GitHuba?`);
  return propose(chat, [{ type: "project_import", source: repoUrl(full), publish: true }], `Dodać „${r.name}” z GitHuba na samą górę portfolio?`);
}

/* ─── the automatic check: messages ───────────────────────────────────────── */

export function runText(run: WatchRun, o: { manual?: boolean } = {}) {
  const lines: string[] = [];
  if (run.changed.length) {
    lines.push(`🔄 <b>${run.changed.length === 1 ? "Zmienił się projekt" : `Zmieniły się projekty (${run.changed.length})`}</b>`);
    for (const c of run.changed)
      lines.push(
        `• <b>${esc(c.project.name)}</b> — ${c.why === "push" ? "nowy push na GitHubie" : `strona jest inna${c.similarity !== undefined ? ` (wspólne ${Math.round(c.similarity * 100)}%)` : ""}`}${c.note ? `\n   ${esc(c.note)}` : ""}`,
      );
  } else if (o.manual && run.checked) lines.push(`✅ Sprawdziłem ${run.checked} ${plural(run.checked, "projekt", "projekty", "projektów")} — bez zmian.`);
  else if (o.manual && !run.errors.length) lines.push("Nie ma projektów online do sprawdzenia.");
  if (run.down.length)
    lines.push(`⚠️ <b>Nie odpowiada od 3 sprawdzeń</b> (w portfolio jest link do niej): ${run.down.map((d) => `${esc(d.name)}${d.url ? ` — ${esc(d.url)}` : ""}`).join(", ")}`);
  if (run.baseline && o.manual) lines.push(`🆕 ${run.baseline} sprawdzam pierwszy raz — zapamiętałem, jak wyglądają; zmiany zobaczę od następnego razu.`);
  if (run.errors.length && o.manual && !run.down.length) lines.push(`⚠️ Nie udało się: ${run.errors.map((e) => `${esc(e.name)} (${esc(e.error)})`).join(", ")}`);
  return lines.join("\n");
}

export function runButtons(run: WatchRun): Button[][] {
  const rows: Button[][] = [];
  for (const c of run.changed.slice(0, 4)) {
    const url = c.project.url || (site() ? `${site()}/pl/work/${c.project.slug}` : "");
    rows.push([
      ...(/^https:\/\//.test(url) ? [{ text: `🌐 ${c.project.name}`.slice(0, 30), url }] : []),
      { text: "✨ + nowe opisy", data: `wt:${c.project.id}` },
      { text: "🔕", data: `wo:${c.project.id}` },
    ]);
  }
  return rows;
}

/** The clock's round (assistant/tick.ts): only changes and repeated errors reach Telegram. */
export async function watchRound() {
  const run = await runWatch({ act: true });
  if (!run.changed.length && !run.down.length) return run;
  const { notifyAdmins } = await import("./telegram");
  await notifyAdmins(`${runText(run)}\n\n<i>Automatyczne sprawdzanie · ${esc(when(run.at))}</i>`, runButtons(run));
  return run;
}

/** "Kiedy ostatnio były zmiany?" — per project: edited here, site changed, pushed, added. */
export async function changesText(slug?: string) {
  const [projects, state, cfg, last] = await Promise.all([db.projects({ all: true }), watchState(), watchCfg(), watchLast()]);
  const pick = slug ? findProject(projects, slug) : undefined;
  if (slug && !pick) return `Nie znam projektu „${esc(slug)}”.`;
  const latest = (p: Project) => [p.updatedAt, state[p.id]?.changedAt, state[p.id]?.pushedAt].filter(Boolean).sort().pop() ?? "";
  const list = (pick ? [pick] : [...projects].sort((a, b) => latest(b).localeCompare(latest(a)))).slice(0, 12);
  const rows = list.map((p) => {
    const w = state[p.id] ?? {};
    const parts = [
      `zmiana w portfolio: ${ago(p.updatedAt)}`,
      w.changedAt ? `zmiana na stronie: ${ago(w.changedAt)}` : "",
      w.pushedAt ? `push na GitHubie: ${ago(w.pushedAt)}` : "",
      p.createdAt ? `dodany: ${when(p.createdAt).split(",")[0]}` : "",
      w.checkedAt ? `sprawdzony: ${ago(w.checkedAt)}${w.error ? ` ⚠️ ${w.error}` : ""}` : watchable(p, cfg) ? "jeszcze nie sprawdzany" : "",
    ].filter(Boolean);
    return `• <b>${esc(p.name)}</b>${p.published ? "" : " (szkic)"}\n   ${esc(parts.join(" · "))}`;
  });
  const foot = await watchLine();
  return `🕓 <b>${pick ? `Zmiany: ${esc(pick.name)}` : "Ostatnie zmiany w projektach"}</b> (najnowsze na górze)\n\n${rows.join("\n")}\n\n${esc(foot)}${last?.changed.length ? `\nOstatnio zmienione: ${last.changed.map((c) => esc(c.project.name)).join(", ")}` : ""}`;
}

/** For the AI's context: one line per project with its dates (questions like "kiedy zmieniałem X?"). */
export async function changesForAi(projects: Project[]) {
  const state = await watchState().catch(() => ({}) as Awaited<ReturnType<typeof watchState>>);
  const d = (s?: string) => (s ? s.slice(0, 16).replace("T", " ") : "-");
  return `CHANGES (UTC; edited = changed in the portfolio, site = the live page changed, push = GitHub):\n${projects
    .map((p) => {
      const w = state[p.id] ?? {};
      return `${p.slug} | added ${d(p.createdAt)} | edited ${d(p.updatedAt)} | site ${d(w.changedAt)} | push ${d(w.pushedAt)}${p.repo ?? repoOf(p) ? ` | repo ${p.repo ?? repoOf(p)}` : ""} | checked ${d(w.checkedAt)}`;
    })
    .join("\n")}`;
}

/* ─── buttons ─────────────────────────────────────────────────────────────── */

export async function instantButton(kind: string, args: string[], q: { id: string; chat: number; msgId?: number }) {
  switch (kind) {
    case "gi": {
      const l = await kv.get<Listed>(`bot:gitlist:${args[0]}`);
      const full = l?.repos[Number(args[1])];
      if (!full) {
        await answer(q.id, "⏱️ Lista wygasła — poproś o nią jeszcze raz.");
        return true;
      }
      await answer(q.id, full.split("/")[1]);
      await pickRepo(q.chat, full);
      return true;
    }
    case "gp":
    case "gr": {
      const l = await kv.get<Listed>(`bot:gitlist:${args[0]}`);
      await answer(q.id, kind === "gr" ? "Odświeżam…" : undefined);
      await repoList(q.chat, { query: l?.query, page: Number(args[1]) || 0, key: args[0], msgId: q.msgId, fresh: kind === "gr" });
      return true;
    }
    case "wn": {
      await answer(q.id, "Sprawdzam…");
      await runInstant({ type: "watch_now" }, q.chat);
      return true;
    }
    case "wt": {
      // the change was already queued without new texts: ask the computer for a fresh run with texts
      const p = (await db.projects({ all: true })).find((x) => x.id === args[0]);
      if (!p) {
        await answer(q.id, "Nie ma już tego projektu");
        return true;
      }
      const { queueWork, viaWorker, workQueue } = await import("../worker");
      const queued = (await workQueue().catch(() => [])).find((j) => j.projectId === p.id && j.status === "queued");
      if (queued) {
        await kv.set(`job:${queued.id}`, { ...queued, texts: true });
        await answer(q.id, "Dopisane: nowe opisy ✨");
        return true;
      }
      await answer(q.id, "Zlecam…");
      // already recording without texts → one more run after it, with texts
      const line = viaWorker() ? await queueWork({ kind: "refresh", slug: p.slug, projectId: p.id, name: p.name, texts: true, chatId: q.chat }) : await rerecord(p, true, q.chat);
      await send(q.chat, `✨ <b>${esc(p.name)}</b> + nowe opisy: ${esc(line)}`);
      return true;
    }
    case "wo": {
      const cfg = await watchCfg();
      await setWatchCfg({ skip: [...new Set([...cfg.skip, args[0]])] });
      await answer(q.id, "Nie będę go sprawdzał 🔕");
      return true;
    }
  }
  return false;
}
