import type { Metadata } from "next";
import "@/app/report-fonts.css";
import { keepBranding, keepDomain } from "@/app/actions/report";
import { ActionForm, Copy, Submit } from "@/components/form";
import { Badge, Card, Check, Field, Input, Notice, PageHeader, Select, Stack, Table, Td, TextLink } from "@/components/ui";
import { FONTS } from "@/lib/fonts";
import { requireProject } from "@/services/auth";
import { brandingFor, domainProof, reportHost } from "@/services/branding";
import { brandKit } from "@/services/brandkit";
import { SettingsTabs } from "../tabs";

export const metadata: Metadata = { title: "Report branding" };
export default async function BrandingPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { ctx } = await requireProject(projectId);
  const [k, look] = await Promise.all([brandKit(ctx), brandingFor(ctx)]);
  const edit = ["owner", "admin", "editor"].includes(ctx.role),
    admin = ["owner", "admin"].includes(ctx.role);
  const fonts = Object.keys(FONTS);
  return (
    <>
      <PageHeader title="Settings" />
      <SettingsTabs projectId={projectId} current="branding" />
      <Stack className="max-w-5xl">
        <Card title="Preview" note="PDFs, report emails and shared links use this look. The app itself does not change.">
          <div className="overflow-hidden rounded-card border border-line" style={{ fontFamily: `"${look.bodyFont}", sans-serif` }}>
            <div className="p-6" style={{ background: look.primary, color: look.onPrimary }}>
              {look.logo ? (
                <img src={look.logo} alt={look.name} className="h-12 w-auto max-w-56 rounded-control bg-white object-contain p-2" />
              ) : (
                <p className="text-xl font-semibold" style={{ fontFamily: `"${look.headingFont}", sans-serif` }}>
                  {look.name}
                </p>
              )}
              <p className="mt-10 text-3xl font-semibold" style={{ fontFamily: `"${look.headingFont}", sans-serif` }}>
                {look.cover ?? "AI visibility report"}
              </p>
              <p className="mt-2">1 to 31 May</p>
              {look.poweredBy && <p className="mt-8 text-sm">Powered by Alugence</p>}
            </div>
          </div>
        </Card>
        {edit && (
          <Card title="Your look">
            <ActionForm action={keepBranding.bind(null, projectId)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Logo" name="logo" hint="PNG or JPEG, up to 400 KB. A clear background works best.">
                  <Input name="logo" type="file" accept="image/png,image/jpeg" />
                </Field>
                <div className="self-center">{k.logo_data && <Check name="removeLogo" label="Remove the current logo" />}</div>
                <Field label="Main colour" name="primary" hint="A # and six characters, from your brand guide.">
                  <Input name="primary" defaultValue={k.primary_colour} placeholder={look.primary} pattern="#[0-9a-fA-F]{6}" maxLength={7} />
                </Field>
                <Field label="Second colour" name="accent" hint="Used for your line on charts.">
                  <Input name="accent" defaultValue={k.accent_colour} placeholder={look.accent} pattern="#[0-9a-fA-F]{6}" maxLength={7} />
                </Field>
                <Field label="Font for headings" name="headingFont">
                  <Select name="headingFont" defaultValue={look.headingFont} options={fonts} />
                </Field>
                <Field label="Font for text" name="bodyFont">
                  <Select name="bodyFont" defaultValue={look.bodyFont} options={fonts} />
                </Field>
                <Field label="Title on the cover" name="cover" hint="Leave empty to use the report's own name.">
                  <Input name="cover" defaultValue={k.cover_title ?? ""} maxLength={120} />
                </Field>
                <Field label="Sender name" name="sender" hint="Who report emails say they are from.">
                  <Input name="sender" defaultValue={k.sender_name ?? ""} placeholder={ctx.organisation.name} maxLength={80} />
                </Field>
                <Field label="Replies go to" name="replyTo">
                  <Input name="replyTo" type="email" defaultValue={k.reply_to ?? ""} />
                </Field>
              </div>
              {ctx.access.plan.removeBranding ? (
                <Check name="hidePoweredBy" label="Leave out “Powered by Alugence”" defaultChecked={k.hide_powered_by} />
              ) : (
                <p className="text-sm text-muted">Reports say “Powered by Alugence”. You can remove it on the Growth and Agency plans.</p>
              )}
              <Submit>Save</Submit>
            </ActionForm>
          </Card>
        )}
        {admin && (
          <Card
            title="Your own web address for shared links"
            note="Optional. Links then start with an address such as reports.example.com."
            action={k.report_domain && (k.report_domain_verified_at ? <Badge tone="good">Working</Badge> : <Badge tone="warn">Waiting for your records</Badge>)}
          >
            <ActionForm action={keepDomain.bind(null, projectId)} className="space-y-4">
              <Field label="Address" name="domain">
                <Input name="domain" defaultValue={k.report_domain ?? ""} placeholder={`reports.${ctx.project.domain}`} className="max-w-md" />
              </Field>
              {k.report_domain && !k.report_domain_verified_at && (
                <>
                  <Notice title="Add these two records where you manage your domain">Then press Check. New records can take up to an hour to appear.</Notice>
                  <Table caption="Records to add" head={["Type", "Name", "Value", ""]}>
                    {[
                      ["CNAME", k.report_domain, reportHost()],
                      ["TXT", `_alugence.${k.report_domain}`, domainProof(projectId)],
                    ].map(([type, name, value]) => (
                      <tr key={type}>
                        <Td>{type}</Td>
                        <Td className="break-all font-mono text-sm">{name}</Td>
                        <Td className="break-all font-mono text-sm">{value}</Td>
                        <Td>
                          <Copy text={value} />
                        </Td>
                      </tr>
                    ))}
                  </Table>
                </>
              )}
              <div className="flex flex-wrap gap-2">
                <Submit name="do" value="save" variant="secondary">
                  Save address
                </Submit>
                {k.report_domain && !k.report_domain_verified_at && (
                  <Submit name="do" value="verify" pending="Checking…">
                    Check
                  </Submit>
                )}
                {k.report_domain && (
                  <Submit name="do" value="remove" variant="quiet">
                    Remove
                  </Submit>
                )}
              </div>
            </ActionForm>
          </Card>
        )}
        <p className="text-muted">
          Tone of voice, approved claims and words to avoid are under <TextLink href={`/p/${projectId}/settings/facts`}>Facts and voice</TextLink>.
        </p>
      </Stack>
    </>
  );
}
