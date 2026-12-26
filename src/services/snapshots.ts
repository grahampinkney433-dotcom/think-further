import { z } from "zod";
import { enqueue } from "@/jobs/queue";
import { engineName, leads, location, locations, providers } from "@/lib/config";
import { token as newToken, open, seal, sha256 } from "@/lib/crypto";
import { db, json, type Row } from "@/lib/db";
import { domainOf } from "@/lib/domains";
import { cleanEmail } from "@/lib/email";
import { endpoint } from "@/lib/endpoints";
import { appUrl, isProduction, optional } from "@/lib/env";
import { notConnected, UserError } from "@/lib/errors";
import { classifySource, findMentions, type TrackedBrand } from "@/lib/extract";
import { requestJson } from "@/lib/http";
import { log } from "@/lib/log";
import { EMPTY, metricsFor, positionWeight, type Totals } from "@/lib/metrics";
import { findPersonalData } from "@/lib/pii";
import { engineReady, providerFor } from "@/providers/answers";
import { sendEmail } from "@/providers/email";
import { esc, h2, p, ul } from "@/providers/email/layout";
import { askJson, llmReady, untrusted } from "@/providers/llm";
import { trialTerms } from "./billing";
import { NAME_BRANDS } from "./brands";
import { campaign, mayMarketTo, saveLead, signupUrl, stopMarketingUrl } from "./leads";
import { reserveSpend, settleSpend } from "./quota";
import { rateLimit } from "./ratelimit";

export const SNAPSHOT_ENGINES = ["chatgpt", "ai_mode"];
const DAY = 86_400;
export async function checkHuman(token: string, ip: string): Promise<void> {
  const secret = optional("TURNSTILE_SECRET_KEY");
  if (!secret) {
    if (isProduction()) throw notConnected("The human check");
    return;
  }
  const r = await requestJson<{ success: boolean }>("Turnstile", `${endpoint("turnstile")}/turnstile/v0/siteverify`, {
    form: { secret, response: token, ...(ip === "unknown" ? {} : { remoteip: ip }) },
  });
  if (!token || !r.success) throw new UserError("Please complete the “I am human” check and try again.");
}

export type SnapshotInput = {
  email: string;
  consent?: boolean;
  wording?: string;
  brand: string;
  domain: string;
  sells: string;
  country?: string;
  prompts?: string[];
  ip: string;
  source: "app" | "website";
  utm?: Record<string, string>;
};
/** One brand, three prompts, two engines. Nothing runs without an email address. Returns a secret token that is the only way back to the result. */
export async function startSnapshot(i: SnapshotInput): Promise<{ token: string; leadId: string }> {
  const domain = domainOf(i.domain);
  const brand = i.brand.replace(/\s+/g, " ").trim().slice(0, 120);
  const sells = i.sells.replace(/\s+/g, " ").trim().slice(0, 80);
  const country = (i.country || "GB").toUpperCase();
  if (!domain) throw new UserError("Enter your website address, like example.com.");
  if (brand.length < 2) throw new UserError("Enter your brand name.");
  // The name goes into an email, so it may not carry a link.
  if (/:\/\/|www\.|[<>]/i.test(brand)) throw new UserError("Enter your brand name on its own, without a link.");
  const email = cleanEmail(i.email);
  if (!locations.some((l) => l.country === country)) throw new UserError("We do not cover that country yet.");
  const given = (i.prompts ?? []).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length >= 3 && p.length <= 200);
  if (!given.length && sells.length < 3) throw new UserError("Tell us what you sell, like “coffee subscriptions”.");
  const place = location(country).name.replace(/^(United |Netherlands)/, "the $1");
  const prompts = (given.length ? given : [`best ${sells} in ${place}`, `which ${sells} would you recommend`, `where should I buy ${sells} in ${place}`]).slice(0, 3);
  for (const p of [brand, ...prompts]) if (findPersonalData(p)) throw new UserError("Please leave out personal details, such as emails and phone numbers.");
  if (!SNAPSHOT_ENGINES.every(engineReady)) throw notConnected("The free check");
  await rateLimit("snapshot-ip", i.ip, 3, DAY);
  await rateLimit("snapshot-domain", domain, 3, DAY);
  await rateLimit("snapshot-email", email, leads.checksPerEmailPerDay, DAY);
  const leadId = await saveLead({ email, source: i.source === "website" ? "website_check" : "app_check", brand, domain, utm: i.utm, consent: i.consent, wording: i.wording });
  const token = newToken("snap");
  const [s] =
    await db()`insert into snapshots (token_hash, token_sealed, prospect_id, brand, domain, country, prompts, utm, source) values (${sha256(token)}, ${seal(token)}, ${leadId}, ${brand}, ${domain}, ${country}, ${json(db(), prompts)}, ${json(db(), campaign(i.utm))}, ${i.source}) returning id`;
  await enqueue("snapshot", { id: s.id });
  return { token, leadId };
}

const Named = z.object({ brands: z.array(z.string()).max(40) });
export type SnapshotAnswer = {
  engine: string;
  prompt: string;
  mentioned: boolean;
  position: number | null;
  cited: boolean;
  quote: string | null;
  text: string;
  sources: { url: string; title: string; type: string }[];
  others: string[];
};
export type SnapshotResult = { score: number | null; mentioned: number; checked: number; cited: number; failed: number; answers: SnapshotAnswer[]; others: { name: string; answers: number }[] };

export async function runSnapshot(id: string): Promise<void> {
  const [s] = await db()`update snapshots set status = 'running' where id = ${id} and status = 'queued' returning *`;
  if (!s) return;
  const brand: TrackedBrand = { id: "own", kind: "own", name: s.brand, aliases: [], domains: [s.domain], context_words: [], exclude_phrases: [] };
  const jobs = SNAPSHOT_ENGINES.flatMap((engine) => (s.prompts as string[]).map((prompt) => ({ engine, prompt })));
  // The same question in the last day is not bought twice.
  const results = await Promise.all(
    jobs.map(async ({ engine, prompt }): Promise<SnapshotAnswer | null> => {
      const key = `snapshot:${sha256([engine, s.country, prompt.toLowerCase()].join("|"))}`;
      const [hit] = await db()`select payload from research_cache where key = ${key} and expires_at > now()`;
      let a = hit?.payload as { markdown: string; text: string; citations: { url: string; title: string }[]; others: string[] } | undefined;
      if (!a) {
        const provider = providerFor(engine);
        const estimateUsd = provider?.estimateCost(engine, "live") ?? 0;
        const booking = provider && (await reserveSpend({ organisationId: null, feature: "snapshot", provider: provider.id, engine, kind: "platform", estimateUsd, capUsd: null, reference: id }));
        if (!booking) return null;
        const [r] = await provider.submit([{ engine, prompt, country: s.country, city: null, language: location(s.country).languages[0], tag: id }], "live");
        await settleSpend(booking, r.costUsd);
        if (!("answer" in r)) return null;
        let others: string[] = [];
        if (llmReady("small"))
          others = await askJson(
            { ctx: null, feature: "snapshot" },
            {
              task: "name_brands",
              tier: "small",
              schema: Named,
              system: NAME_BRANDS,
              input: untrusted("answer", r.answer.text),
            },
          )
            .then((x) => x.brands.filter((b) => r.answer.text.includes(b)))
            .catch(() => []);
        a = { markdown: r.answer.markdown, text: r.answer.text, citations: r.answer.citations, others };
        await db()`insert into research_cache (key, payload, expires_at) values (${key}, ${json(db(), a)}, now() + interval '1 day') on conflict (key) do update set payload = excluded.payload, expires_at = excluded.expires_at`;
      }
      const mine = findMentions(a.markdown, [brand]).mentions[0];
      const before = mine
        ? a.others.filter((o) => {
            const at = (a as { text: string }).text.indexOf(o);
            return at >= 0 && at < mine.first && !findMentions(o, [brand]).mentions.length;
          }).length
        : 0;
      const sources = a.citations.map((c) => ({ ...c, type: classifySource(c.url, [brand])?.type ?? "other" }));
      return {
        engine,
        prompt,
        mentioned: Boolean(mine),
        position: mine ? before + 1 : null,
        cited: sources.some((x) => x.type === "owned"),
        quote: mine?.quote ?? null,
        text: a.text,
        sources,
        others: a.others.filter((o) => !findMentions(o, [brand]).mentions.length),
      };
    }),
  );
  const answers = results.filter((r): r is SnapshotAnswer => r !== null);
  const counts = new Map<string, number>();
  for (const a of answers) for (const o of new Set(a.others)) counts.set(o, (counts.get(o) ?? 0) + 1);
  const t: Totals = { ...EMPTY, validAnswers: answers.length, answersWithCitations: answers.filter((a) => a.sources.length).length };
  for (const a of answers)
    if (a.mentioned) {
      t.mentions++;
      t.positionSum += a.position as number;
      t.positionWeight += positionWeight(a.position as number);
    }
  t.citations = answers.filter((a) => a.cited).length;
  const m = metricsFor(t, { mentions: t.mentions + [...counts.values()].reduce((x, y) => x + y, 0), positionWeight: t.positionWeight });
  const result: SnapshotResult = {
    score: m.score,
    mentioned: t.mentions,
    checked: answers.length,
    cited: t.citations,
    failed: jobs.length - answers.length,
    answers,
    others: [...counts]
      .map(([name, n]) => ({ name, answers: n }))
      .sort((a, b) => b.answers - a.answers)
      .slice(0, 8),
  };
  await db()`update snapshots set status = ${answers.length ? "done" : "failed"}, result = ${json(db(), result)}, finished_at = now() where id = ${id}`;
  log("info", "snapshot.done", { id, answers: answers.length });
  await emailSnapshot(s, result);
}

/** Sends the result to the address that asked for it. They asked for it, so it goes whether or not they ticked the marketing box. */
async function emailSnapshot(s: Row, r: SnapshotResult): Promise<void> {
  const [lead] = s.prospect_id ? await db()`select id, email from prospects where id = ${s.prospect_id}` : [];
  if (!lead || !s.token_sealed) return;
  const token = open(s.token_sealed);
  const terms = trialTerms("usd");
  const footer = `You get this one email because someone entered your address for a free check at Alugence.${(await mayMarketTo(lead.email)) ? ` You also asked for tips and offers. <a href="${esc(stopMarketingUrl(lead.email))}">Stop those</a>` : ""}`;
  if (!r.checked)
    return void (await sendEmail({
      to: lead.email,
      template: "snapshot_failed",
      dedupeKey: `snapshot:${s.id}`,
      subject: "We could not finish your AI visibility check",
      content: {
        heading: "We could not finish your check",
        intro: "The AI services did not answer in time. Nothing is wrong with your website. Please try again.",
        button: { label: "Try again", url: appUrl("/check") },
        footer,
      },
    }));
  await sendEmail({
    to: lead.email,
    template: "snapshot",
    dedupeKey: `snapshot:${s.id}`,
    subject: "Your free AI visibility check",
    content: {
      heading: r.mentioned ? `AI named ${s.brand} in ${r.mentioned} of ${r.checked} answers` : `AI did not name ${s.brand}`,
      intro: `We asked ${SNAPSHOT_ENGINES.map(engineName).join(" and ")} three questions a customer might ask and read ${r.checked} answers.${r.score === null ? "" : ` Your score is <strong>${r.score} out of 100</strong>.`}`,
      body: [
        h2("What we asked"),
        ul(
          [...new Set(r.answers.map((a) => a.prompt))].map((q) => {
            const of = (named: boolean) => r.answers.filter((a) => a.prompt === q && a.mentioned === named).map((a) => engineName(a.engine));
            const [yes, no] = [of(true), of(false)].map((l) => esc(l.join(" and ")));
            return `${esc(q)}<br>${yes ? `<strong>${yes} named you</strong>` : ""}${yes && no ? ". " : ""}${no ? `${no} did not` : ""}${no && !yes ? " name you" : ""}`;
          }),
        ),
        r.others.length ? h2(r.mentioned ? "Who else AI named" : "Who AI named instead") + ul(r.others.slice(0, 5).map((o) => `${esc(o.name)}, in ${o.answers} of ${r.checked} answers`)) : "",
        p(`<a href="${esc(appUrl(`/snapshot/${token}`))}">Read every answer in full</a>. The link works for 90 days.`),
        h2("See how it changes every day"),
        p(`This is a small sample from one day. The 7-day free trial asks 10 questions a day. ${terms}`),
      ].join(""),
      button: { label: "Start your 7-day free trial", url: signupUrl(lead.id, token) },
      footer,
    },
  });
}

export async function snapshotByToken(token: string): Promise<Row | null> {
  if (!/^snap_[\w-]{20,64}$/.test(token)) return null;
  const [s] = await db()`select * from snapshots where token_hash = ${sha256(token)}`;
  return s ?? null;
}
export async function snapshotSummary(token: string): Promise<{ brand: string; domain: string; country: string } | null> {
  const s = await snapshotByToken(token);
  return s ? { brand: s.brand, domain: s.domain, country: s.country } : null;
}
/** The free check a workspace came from, so it stays in reach after a trial ends. */
export async function snapshotLinkOf(organisationId: string): Promise<string | null> {
  const [s] = await db()`select token_sealed from snapshots where organisation_id = ${organisationId} and token_sealed is not null and status = 'done' order by created_at desc limit 1`;
  return s ? `/snapshot/${open(s.token_sealed)}` : null;
}
/** The short version for the website's own checker page. */
export async function publicSnapshot(
  token: string,
): Promise<{ status: string; brand: string; score: number | null; mentioned: number; checked: number; engines: string[]; others: string[]; result_url: string } | null> {
  const s = await snapshotByToken(token);
  const r = s?.result as SnapshotResult | null | undefined;
  return s
    ? {
        status: s.status,
        brand: s.brand,
        score: r?.score ?? null,
        mentioned: r?.mentioned ?? 0,
        checked: r?.checked ?? 0,
        engines: SNAPSHOT_ENGINES.map(engineName),
        others: (r?.others ?? []).slice(0, 5).map((o) => o.name),
        result_url: appUrl(`/snapshot/${token}`),
      }
    : null;
}
export async function claimSnapshot(token: string, organisationId: string): Promise<boolean> {
  const rows =
    await db()`update snapshots set organisation_id = ${organisationId} where token_hash = ${sha256(token)} and (organisation_id is null or organisation_id = ${organisationId}) returning id`;
  return rows.length > 0;
}
export const snapshotCost = () => SNAPSHOT_ENGINES.length * 3 * providers.dataforseo.prices.chatgpt.live;
