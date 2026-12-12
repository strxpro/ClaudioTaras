import { z } from "zod";

/**
 * Bot actions that only look things up or switch something harmless, so they run at once (no ✅):
 * the GitHub repository list, "check the sites now", the auto-check settings and the list of the
 * latest changes. (bot/instant.ts runs them; kept apart so agent.ts can use the schemas without a cycle.)
 */
const opt = <T extends z.ZodTypeAny>(s: T) => s.optional().catch(undefined);

export const InstantActions = [
  // "dodaj projekt z gita" → his repositories with a button each ("query" = a word he gave: "z gita hotel")
  z.object({ type: z.literal("git_list"), query: opt(z.string().max(60)) }),
  // "sprawdź teraz, czy strony się zmieniły" (one project: slug)
  z.object({ type: z.literal("watch_now"), slug: opt(z.string().min(1)) }),
  // "sprawdzaj co 12 godzin" / "wyłącz automatyczne sprawdzanie" / "przy zmianie pisz też nowe opisy"
  // / "nie sprawdzaj Villa Dea" (slug + watch false)
  z.object({
    type: z.literal("watch_settings"),
    on: opt(z.boolean()),
    hours: opt(z.coerce.number().min(1).max(24)),
    texts: opt(z.boolean()),
    slug: opt(z.string().min(1)),
    watch: opt(z.boolean()),
  }),
  // "kiedy ostatnio były zmiany w projektach?" → the exact list (dates of edits, site changes, pushes)
  z.object({ type: z.literal("changes_list"), slug: opt(z.string().min(1)) }),
] as const;

const Instant = z.discriminatedUnion("type", [...InstantActions]);
export type InstantAction = z.infer<typeof Instant>;
const TYPES = new Set(InstantActions.map((s) => s.shape.type.value));
export const isInstant = (a: { type: string }): a is InstantAction => TYPES.has(a.type as InstantAction["type"]);

export function describeInstant(a: InstantAction) {
  switch (a.type) {
    case "git_list":
      return "🐙 Repozytoria z GitHuba";
    case "watch_now":
      return "🔎 Sprawdzanie stron";
    case "watch_settings":
      return "🔎 Ustawienia auto-sprawdzania";
    case "changes_list":
      return "🕓 Ostatnie zmiany";
  }
}
