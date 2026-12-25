import { PageHeader } from "@/components/ui";
import { requireProject } from "@/services/auth";

export default async function Home({ params }: { params: Promise<{ projectId: string }> }) {
  const { ctx } = await requireProject((await params).projectId);
  return <PageHeader title={ctx.project.name} />;
}
