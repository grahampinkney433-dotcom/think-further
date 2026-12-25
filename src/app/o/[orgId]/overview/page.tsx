import type { Metadata } from "next";
import { addProject, removeProject } from "@/app/actions/org";
import { ActionForm, Submit } from "@/components/form";
import { Card, EmptyState, Field, Input, PageHeader, Select, Stack, Table, Td, TextLink } from "@/components/ui";
import { locations } from "@/lib/config";
import { requireOrg, workspacesOf } from "@/services/auth";

export const metadata: Metadata = { title: "Overview" };
export default async function Overview({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { user, ctx } = await requireOrg(orgId);
  const projects = (await workspacesOf(user.id)).find((w) => w.id === orgId)?.projects ?? [];
  const admin = ctx.role === "owner" || ctx.role === "admin";
  return (
    <>
      <PageHeader title={ctx.organisation.name} intro="Every brand in this workspace." />
      <Stack>
        {projects.length ? (
          <Card>
            <Table caption="Projects" head={["Project", "Website", ""]}>
              {projects.map((p) => (
                <tr key={p.id}>
                  <Td>
                    <TextLink href={`/p/${p.id}`}>{p.name}</TextLink>
                  </Td>
                  <Td>{p.domain}</Td>
                  <Td>
                    {admin && (
                      <ActionForm action={removeProject.bind(null, orgId, p.id)}>
                        <Submit small variant="danger" confirm={`Archive ${p.name}? Tracking for it will stop.`}>
                          Archive
                        </Submit>
                      </ActionForm>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        ) : (
          <EmptyState title="No projects yet">Add the first brand below.</EmptyState>
        )}
        {admin && (
          <Card title="Add a project" note="A pitch project lets you show a prospect how they look before they sign.">
            <ActionForm action={addProject.bind(null, orgId)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Brand name" name="name">
                  <Input name="name" required maxLength={120} />
                </Field>
                <Field label="Website" name="domain">
                  <Input name="domain" required />
                </Field>
                <Field label="Main country" name="country">
                  <Select name="country" options={locations.map((l) => ({ value: l.country, label: l.name }))} />
                </Field>
                <Field label="Type" name="kind">
                  <Select
                    name="kind"
                    options={[
                      { value: "client", label: "Brand or client" },
                      { value: "pitch", label: "Pitch for a prospect" },
                    ]}
                  />
                </Field>
              </div>
              <Submit>Add project</Submit>
            </ActionForm>
          </Card>
        )}
      </Stack>
    </>
  );
}
