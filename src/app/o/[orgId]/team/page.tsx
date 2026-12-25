import type { Metadata } from "next";
import { cancelInvite, editMember, sendInvite } from "@/app/actions/org";
import { ActionForm, Submit } from "@/components/form";
import { Card, Check, Field, Input, PageHeader, Select, Stack, Table, Td } from "@/components/ui";
import { date } from "@/lib/format";
import { requireOrg, workspacesOf } from "@/services/auth";
import { invites, members, ROLE_LABELS, ROLES } from "@/services/organisations";

export const metadata: Metadata = { title: "Team" };
export default async function Team({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  const { user, ctx } = await requireOrg(orgId);
  const [people, pending, spaces] = await Promise.all([members(ctx), invites(ctx), workspacesOf(user.id)]);
  const admin = ctx.role === "owner" || ctx.role === "admin";
  const projects = spaces.find((w) => w.id === orgId)?.projects ?? [];
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? "archived";
  return (
    <>
      <PageHeader title="Team" intro="Add as many people as you like. It costs nothing extra." />
      <Stack>
        <Card>
          <Table caption="People in this workspace" head={["Person", "Role", "Joined", admin ? "Change" : ""]}>
            {people.map((m) => (
              <tr key={m.id}>
                <Td>
                  <span className="font-medium">{m.name ?? m.email}</span>
                  <span className="block text-sm text-muted">{m.email}</span>
                </Td>
                <Td>
                  {ROLE_LABELS[m.role]}
                  {m.project_ids && <span className="block text-sm text-muted">{m.project_ids.map(projectName).join(", ")}</span>}
                </Td>
                <Td>{date(m.created_at)}</Td>
                <Td>
                  {admin && m.role !== "client" && (
                    <ActionForm action={editMember.bind(null, orgId, m.id)} className="flex flex-wrap items-center gap-2">
                      <Select
                        name="role"
                        id={`role-${m.id}`}
                        aria-label={`Role for ${m.email}`}
                        defaultValue={m.role}
                        className="w-auto"
                        options={ROLES.filter((r) => r !== "client").map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                      />
                      <Submit small variant="secondary">
                        Save
                      </Submit>
                      <Submit small variant="danger" name="do" value="remove" confirm={`Remove ${m.email}?`}>
                        Remove
                      </Submit>
                    </ActionForm>
                  )}
                  {admin && m.role === "client" && (
                    <ActionForm action={editMember.bind(null, orgId, m.id)}>
                      <Submit small variant="danger" name="do" value="remove" confirm={`Remove ${m.email}?`}>
                        Remove
                      </Submit>
                    </ActionForm>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
        {pending.length > 0 && (
          <Card title="Waiting to join">
            <Table caption="Open invitations" head={["Email", "Role", "Expires", ""]}>
              {pending.map((i) => (
                <tr key={i.id}>
                  <Td>{i.email}</Td>
                  <Td>{ROLE_LABELS[i.role]}</Td>
                  <Td>{date(i.expires_at)}</Td>
                  <Td>
                    {admin && (
                      <ActionForm action={cancelInvite.bind(null, orgId, i.id)}>
                        <Submit small variant="secondary">
                          Withdraw
                        </Submit>
                      </ActionForm>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        )}
        {admin && (
          <Card title="Invite someone">
            <ActionForm action={sendInvite.bind(null, orgId)} resetOnOk className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Email" name="email">
                  <Input name="email" type="email" required />
                </Field>
                <Field label="Role" name="role" hint="Clients see only the projects you tick, and cannot change anything.">
                  <Select name="role" options={ROLES.filter((r) => r !== "owner").map((r) => ({ value: r, label: ROLE_LABELS[r] }))} defaultValue="editor" />
                </Field>
              </div>
              <fieldset>
                <legend className="font-medium">Projects for a client</legend>
                {projects.map((p) => (
                  <Check key={p.id} name="projects" value={p.id} label={p.name} />
                ))}
              </fieldset>
              <Submit>Send invitation</Submit>
            </ActionForm>
          </Card>
        )}
      </Stack>
    </>
  );
}
