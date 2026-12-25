import { z } from "zod";
import { UserError } from "@/lib/errors";
import { safeFetch } from "@/lib/net";
import { readPage } from "@/lib/page";
import { findPersonalData } from "@/lib/pii";
import { clip } from "@/lib/text";
import { askJson, systemPrompt, untrusted } from "@/providers/llm";
import { brandKit, facts } from "./brandkit";
import { type Ctx, read, write } from "./context";
import type { Filter } from "./measure";
import { withCredits } from "./quota";
import { citationGap } from "./sources";

export const OUTREACH_STATUS = { to_contact: "To contact", contacted: "Contacted", replied: "Replied", won: "Won", declined: "Said no" } as const;
export const outreach = (ctx: Ctx) =>
  read(
    ctx,
    (tx) => tx`select * from outreach where project_id = ${ctx.projectId} order by array_position(array['replied','to_contact','contacted','won','declined'], status), cited_answers desc, domain`,
  );
/** Adds websites that AI links to when it names a rival and not you. Websites already on the list only get a new count. */
export async function fillOutreach(ctx: Ctx, f: Filter, domains?: string[]): Promise<number> {
  const gap = (await citationGap(ctx, f, 100)).filter((g) => (domains ? domains.includes(g.domain) : g.answers >= 2)).slice(0, 40);
  if (!gap.length) return 0;
  const rows = await write(
    ctx,
    (tx) =>
      tx`insert into outreach ${tx(
        gap.map((g) => ({
          organisation_id: ctx.organisationId,
          project_id: ctx.projectId,
          domain: g.domain,
          url: g.url,
          reason: `AI linked to this website in ${g.answers} ${g.answers === 1 ? "answer" : "answers"} that named ${g.rivals.slice(0, 3).join(", ") || "a competitor"} and not you.`,
          cited_answers: g.answers,
        })),
      )} on conflict (project_id, domain) do update set cited_answers = excluded.cited_answers, reason = excluded.reason returning (xmax = 0) as added`,
  );
  return rows.filter((r) => r.added).length;
}
export async function moveOutreach(ctx: Ctx, id: string, i: { status?: string; contact?: string; pitch?: string }): Promise<void> {
  if (i.status && !(i.status in OUTREACH_STATUS)) throw new UserError("Choose a status.");
  await write(
    ctx,
    (tx) =>
      tx`update outreach set status = coalesce(${i.status ?? null}, status), contact = coalesce(${i.contact?.slice(0, 300) ?? null}, contact), pitch = coalesce(${i.pitch?.slice(0, 5000) ?? null}, pitch), updated_at = now() where id = ${id} and project_id = ${ctx.projectId}`,
  );
}
export const removeOutreach = (ctx: Ctx, id: string) => write(ctx, (tx) => tx`delete from outreach where id = ${id} and project_id = ${ctx.projectId}`);
const Pitch = z.object({ subject: z.string().min(3), message: z.string().min(30) });
/** Finds the site's own contact page and writes a first draft. We look for a page, never for a person's address. */
export async function draftPitch(ctx: Ctx, id: string, note = ""): Promise<void> {
  const [o] = await read(ctx, (tx) => tx`select * from outreach where id = ${id} and project_id = ${ctx.projectId}`);
  if (!o) throw new UserError("That website was not found on your list.", 404);
  const personal = findPersonalData(note);
  if (personal) throw new UserError(`Please take out the ${personal} from your note.`);
  const [list, kit] = await Promise.all([facts(ctx), brandKit(ctx)]);
  const r = await safeFetch(o.url ?? `https://${o.domain}/`, { timeoutMs: 10_000 }).catch(() => null);
  const page = r?.status === 200 ? readPage(r.body, r.url) : null;
  const contact = page?.links.find((l) => /contact|write-for-us|contribute|submit|about/i.test(new URL(l.href).pathname))?.href ?? null;
  const p = await withCredits(ctx, "pitch_draft", () =>
    askJson(
      { ctx, feature: "pitch_draft" },
      {
        task: "draft_pitch",
        tier: "small",
        schema: Pitch,
        system: systemPrompt(
          "Write a short, honest email from the company to the people who run a website, asking them to consider including the company on the page given. Give one specific reason that helps their readers. Offer something real, such as answers, samples or data, only if the facts support it. No flattery, no pressure, and no payment for links. Do not claim to have read more than is shown. Keep it under 140 words. End with [Your name].",
          kit?.tone ? `Tone of voice: ${clip(kit.tone, 500)}` : "",
        ),
        input: `Company: ${ctx.project.name} (https://${ctx.project.domain}/)\nOur facts:\n${list.map((f) => `- ${f.subject}: ${f.value}`).join("\n") || "- none given"}\nTheir page: ${o.url ?? o.domain}\nTeam's note: ${clip(note, 500) || "none"}\n${page ? untrusted("their page", clip(`${page.title}\n${page.text}`, 5000)) : ""}`,
      },
    ),
  );
  await write(ctx, (tx) => tx`update outreach set pitch = ${`Subject: ${p.subject}\n\n${p.message}`}, contact = coalesce(contact, ${contact}), updated_at = now() where id = ${id}`);
}
