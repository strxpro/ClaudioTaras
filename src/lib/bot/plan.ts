import "server-only";
import crypto from "node:crypto";
import { db, kv } from "../db";
import { describe, type Action } from "./agent";
import { esc, send } from "./telegram";

/** A plan waiting for ✅ / ❌ (kv "bot:pending:<id>", 24 h). */
export type Pending = { actions: Action[]; photo?: string; lines: string[]; reply: string; at: number };

/** Show the plan with ✅ / ❌; nothing changes until he confirms (handle.ts → onButton "ok"). */
export async function propose(chat: number, actions: Action[], reply: string, photo?: string) {
  const projects = await db.projects({ all: true });
  const lines = actions.map((a) => describe(a, projects));
  const id = crypto.randomUUID().slice(0, 10);
  await kv.set(`bot:pending:${id}`, { actions, photo, lines, reply, at: Date.now() } satisfies Pending);
  await send(chat, `${esc(reply)}\n\n${lines.map(esc).join("\n")}`, [
    [
      { text: "✅ Potwierdź", data: `ok:${id}` },
      { text: "❌ Anuluj", data: `no:${id}` },
    ],
  ]);
}
