import type { Metadata } from "next";
import { joinWorkspace } from "@/app/actions/auth";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Card, Notice, PageHeader } from "@/components/ui";
import { requireUser } from "@/services/auth";
import { inviteByToken, ROLE_LABELS } from "@/services/organisations";

export const metadata: Metadata = { title: "Join a workspace" };
export default async function Invite({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await requireUser(`/invite/${token}`);
  const invite = await inviteByToken(token);
  return (
    <Simple>
      {invite ? (
        <>
          <PageHeader title={`Join ${invite.organisation}`} intro={`You will join as: ${ROLE_LABELS[invite.role]}. You are signed in as ${user.email}.`} />
          <Card>
            <ActionForm action={joinWorkspace.bind(null, token)}>
              <Submit pending="Joining…">Join {invite.organisation}</Submit>
            </ActionForm>
          </Card>
        </>
      ) : (
        <Notice tone="warn" title="This invitation is no longer valid">
          It has expired, been used or been withdrawn. Ask the person who invited you to send another.
        </Notice>
      )}
    </Simple>
  );
}
