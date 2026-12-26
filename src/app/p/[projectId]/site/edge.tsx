import { changeEdge, edgeKey, edgeSwitch, makeEdge } from "@/app/actions/research";
import { ActionForm, Copy, Submit } from "@/components/form";
import { Badge, Card, EmptyState, Field, Input, More, Notice, Stack, Table, Td, TextLink, type Tone } from "@/components/ui";
import { scoring } from "@/lib/config";
import { appUrl } from "@/lib/env";
import { ago, dateTime, number, percent } from "@/lib/format";
import { readPage } from "@/lib/page";
import { isUuid } from "@/services/auth";
import type { Ctx } from "@/services/context";
import { edgeHistory, edgePages, edgeSettings, edgeVersion } from "@/services/edge";
import { actionWords } from "@/services/workflows";

const STATUS: Record<string, [Tone, string]> = { deployed: ["good", "Live"], preview: ["beam", "Preview"], blocked: ["bad", "Blocked"], rolled_back: ["neutral", "Taken down"] };
/** P37 */
export async function Edge({ ctx, can, base, q }: { ctx: Ctx; can: boolean; base: string; q: Record<string, string> }) {
  const [rows, set, log, open] = await Promise.all([
    edgePages(ctx),
    edgeSettings(ctx),
    ["client", "api", "share"].includes(ctx.role) ? [] : edgeHistory(ctx),
    q.version && isUuid(q.version) ? edgeVersion(ctx, q.version) : undefined,
  ]);
  const admin = can && ["owner", "admin"].includes(ctx.role);
  const min = percent(scoring.edgeSimilarityMin);
  const live = rows.filter((r) => r.status === "deployed").length;
  return (
    <Stack className="space-y-6">
      <Card title="A cleaner copy for AI crawlers" note="If a page is slow or cluttered, give AI crawlers the same words without the menus, scripts and pop-ups. People always see your normal page.">
        <ul className="list-disc space-y-1 pl-5">
          <li>We only take things out. Nothing is written or changed.</li>
          <li>A copy is blocked if it has a word or a price that people cannot see on the page, or if less than {min} of the wording matches.</li>
          <li>Each live copy is checked against its page every day. If they no longer match, it is remade or taken down.</li>
          <li>Google's and Bing's search crawlers are left out, so they see what people see.</li>
        </ul>
        <p className="mt-3 text-muted">Fix your problems list first. A page that is already quick and clear gains little from this.</p>
        {can && (
          <ActionForm action={makeEdge.bind(null, ctx.projectId)} className="mt-5 flex flex-wrap items-end gap-3">
            <Field label="Page address" name="url" className="min-w-0 flex-1">
              <Input name="url" required placeholder={`https://${ctx.project.domain}/`} />
            </Field>
            <Submit pending="Reading the page…">Make a preview</Submit>
          </ActionForm>
        )}
      </Card>
      {open && (
        <Card title="Preview" note={open.url} action={<Badge tone={STATUS[open.status][0]}>{STATUS[open.status][1]}</Badge>}>
          {open.blocked_reason && (
            <Notice tone="bad" title="This copy is blocked">
              {open.blocked_reason}
            </Notice>
          )}
          <p className="mb-4 mt-3">
            {percent(open.similarity, 1)} of the wording matches. {open.notes.join(" ")}
          </p>
          <div className="grid gap-4 lg:grid-cols-2">
            {[
              ["What people read", open.human_text],
              ["What AI crawlers would get", readPage(open.agent_html).text],
            ].map(([t, text]) => (
              <div key={t}>
                <h3 className="mb-1 font-semibold">{t}</h3>
                {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard */}
                <section tabIndex={0} aria-label={t} className="max-h-96 overflow-auto whitespace-pre-wrap rounded-control bg-sunk p-3 text-sm">
                  {text}
                </section>
              </div>
            ))}
          </div>
          <More summary="See the code">
            {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable box must be reachable by keyboard */}
            <pre tabIndex={0} className="max-h-96 overflow-auto rounded-control bg-sunk p-3 text-xs">
              {open.agent_html}
            </pre>
          </More>
        </Card>
      )}
      {rows.length ? (
        <Card title="Your pages" note={`${live} live, of ${ctx.access.plan.fairUse.edgePages} your plan covers.`}>
          <Table caption="Pages for AI crawlers" head={["Page", "Version", "Status", "Match", "Served", "Checked", ""]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="min-w-48 max-w-72 break-all">
                  <TextLink href={`${base}/site?view=edge&version=${r.id}`}>{r.url}</TextLink>
                  {r.blocked_reason && <span className="block text-sm text-bad">{r.blocked_reason}</span>}
                </Td>
                <Td>{r.version}</Td>
                <Td>
                  <Badge tone={STATUS[r.status][0]}>{STATUS[r.status][1]}</Badge>
                </Td>
                <Td>{percent(r.similarity, 1)}</Td>
                <Td>{number(r.served)}</Td>
                <Td className="whitespace-nowrap">{r.checked_at ? ago(r.checked_at) : ""}</Td>
                <Td>
                  {admin && r.status !== "blocked" && (
                    <ActionForm action={changeEdge.bind(null, ctx.projectId, r.id)}>
                      <Submit small variant={r.status === "preview" ? "primary" : "secondary"} name="do" value={r.status === "deployed" ? "down" : "live"} pending="Checking…">
                        {{ deployed: "Take down", preview: "Put live", rolled_back: "Put back" }[r.status as "preview"]}
                      </Submit>
                    </ActionForm>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
          {can && !admin && <p className="mt-3 text-sm text-muted">An owner or admin puts pages live.</p>}
        </Card>
      ) : (
        <EmptyState title="No pages yet">Make a preview above. It changes nothing on your site.</EmptyState>
      )}
      <Card title="Connect Cloudflare" note="The copies reach AI crawlers through a small Cloudflare Worker on your own account.">
        <Stack>
          <p>
            {!set ? "Not connected yet." : set.last_seen_at ? `Connected. The Worker last asked ${ago(set.last_seen_at)}.` : "A key is made. We have not heard from the Worker yet."}{" "}
            {set && !set.enabled && <Badge tone="warn">Switched off</Badge>}
          </p>
          <div>
            <p className="mb-1 font-medium">ALUGENCE_API</p>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-control bg-sunk p-2 text-sm">{appUrl("/api/edge")}</code>
              <Copy text={appUrl("/api/edge")} />
            </div>
          </div>
          {admin && (
            <div className="flex flex-wrap gap-3">
              <ActionForm action={edgeKey.bind(null, ctx.projectId)}>
                <Submit small variant={set ? "secondary" : "primary"} confirm={set ? "The old key stops working at once. Make a new one?" : undefined}>
                  {set ? "Make a new key" : "Make a key"}
                </Submit>
              </ActionForm>
              {set && (
                <ActionForm action={edgeSwitch.bind(null, ctx.projectId)}>
                  <Submit small variant={set.enabled ? "danger" : "primary"} name="do" value={set.enabled ? "off" : "on"}>
                    {set.enabled ? "Switch everything off" : "Switch on"}
                  </Submit>
                </ActionForm>
              )}
            </div>
          )}
          <p className="text-sm">
            <TextLink href="/docs/edge-pages">How to set up the Worker</TextLink>
          </p>
        </Stack>
      </Card>
      {log.length > 0 && (
        <Card title="History" note="Every change, by whom. It cannot be edited.">
          <Table caption="Edge page history" head={["When", "What", "Page"]}>
            {log.map((l, i) => (
              <tr key={i}>
                <Td className="whitespace-nowrap">{dateTime(l.created_at)}</Td>
                <Td>{actionWords(l.action)}</Td>
                <Td className="break-all">
                  {l.target}
                  {l.detail?.reason && <span className="block text-sm text-muted">{l.detail.reason}</span>}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </Stack>
  );
}
