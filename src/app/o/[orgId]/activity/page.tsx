import type { Metadata } from "next";
import { Locked } from "@/components/shell";
import { ButtonLink, Card, EmptyState, PageHeader, Table, Td } from "@/components/ui";
import { canRead } from "@/lib/access";
import { dateTime } from "@/lib/format";
import { requireOrg } from "@/services/auth";
import { auditLog } from "@/services/organisations";

export const metadata: Metadata = { title: "Activity" };
const words = (a: string) => {
  const s = a.replace(/[._]/g, " ");
  return s[0].toUpperCase() + s.slice(1);
};
export default async function Activity({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { ctx } = await requireOrg(orgId);
  if (!canRead(ctx.access)) return <Locked ctx={ctx} />;
  const rows = await auditLog(ctx);
  return (
    <>
      <PageHeader title="Activity" intro="Who did what, and when. This record cannot be edited.">
        <ButtonLink variant="secondary" href={`/api/export/audit?org=${orgId}`} prefetch={false}>
          Download CSV
        </ButtonLink>
      </PageHeader>
      {rows.length ? (
        <Card>
          <Table caption="Activity" head={["When", "Who", "What", "Detail"]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="whitespace-nowrap">{dateTime(r.created_at)}</Td>
                <Td>{r.email ?? { stripe: "Stripe", system: "Alugence", api: "API key", agent: "Assistant", share: "Shared link" }[r.actor as string] ?? "Former member"}</Td>
                <Td>{words(r.action)}</Td>
                <Td className="max-w-xs truncate">{r.target}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : (
        <EmptyState title="Nothing yet">Changes to this workspace will be listed here.</EmptyState>
      )}
    </>
  );
}
