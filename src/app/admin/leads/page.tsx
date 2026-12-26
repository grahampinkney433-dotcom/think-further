import type { Metadata } from "next";
import { removeLead } from "@/app/actions/admin";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Badge, ButtonLink, Card, EmptyState, PageHeader, Stack, Table, Tabs, Td, TextLink } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { requirePlatformAdmin } from "@/services/auth";
import { listLeads } from "@/services/leads";

export const metadata: Metadata = { title: "Leads" };
const SHOWN = 500;
export default async function Leads({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requirePlatformAdmin();
  const consented = (await searchParams).show === "marketing";
  const rows = await listLeads({ consented, limit: SHOWN });
  return (
    <Simple wide>
      <PageHeader eyebrow="Alugence staff only" title="Leads" intro="Everyone who gave an email address for a free check or a trial. Only email offers to people marked Yes under marketing." />
      <Stack>
        <TextLink href="/admin">Back to platform admin</TextLink>
        <Tabs
          label="Which leads"
          current={consented ? "marketing" : "all"}
          items={[
            { key: "all", label: "Everyone", href: "/admin/leads" },
            { key: "marketing", label: "Agreed to marketing", href: "/admin/leads?show=marketing" },
          ]}
        />
        <Card
          note={rows.length === SHOWN ? `The newest ${SHOWN}. The file has them all.` : `${rows.length} in this list.`}
          action={
            <ButtonLink variant="secondary" href={`/admin/leads/export${consented ? "?show=marketing" : ""}`} prefetch={false}>
              Download CSV
            </ButtonLink>
          }
        >
          {rows.length ? (
            <Table caption="Leads" head={["Email", "Brand", "Source", "Trial status", "Marketing", "First seen", "Remove"]}>
              {rows.map((r) => (
                <tr key={r.id}>
                  <Td>
                    <span className="block min-w-48 break-all">{r.email}</span>
                  </Td>
                  <Td>
                    {r.brand ?? "Not given"}
                    {r.domain && <span className="block text-sm text-muted">{r.domain}</span>}
                  </Td>
                  <Td>
                    {r.source}
                    {r.campaign && <span className="block text-sm text-muted">{r.campaign}</span>}
                  </Td>
                  <Td>{r.status}</Td>
                  <Td>
                    {r.marketing_consent ? <Badge tone="good">Yes</Badge> : <Badge>No</Badge>}
                    {r.marketing_consent && r.consent_at && (
                      <span className="block text-sm text-muted" title={r.consent_wording ?? undefined}>
                        {dateTime(r.consent_at)}
                      </span>
                    )}
                    {!r.marketing_consent && r.withdrawn_at && <span className="block text-sm text-muted">Stopped {dateTime(r.withdrawn_at)}</span>}
                  </Td>
                  <Td>{dateTime(r.created_at)}</Td>
                  <Td>
                    <ActionForm action={removeLead.bind(null, r.id)}>
                      <Submit small variant="secondary" confirm={`Remove ${r.email} from the list? This does not delete any account.`}>
                        Remove
                      </Submit>
                    </ActionForm>
                  </Td>
                </tr>
              ))}
            </Table>
          ) : (
            <EmptyState title="No leads yet">They appear here as soon as someone runs a free check or starts a trial.</EmptyState>
          )}
        </Card>
      </Stack>
    </Simple>
  );
}
