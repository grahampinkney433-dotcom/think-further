import { PageHeader, Tabs } from "@/components/ui";

const TABS = [
  ["", "What to do next"],
  ["tasks", "Tasks"],
  ["wrong", "Wrong claims"],
  ["outreach", "Outreach"],
  ["changes", "Did it work?"],
  ["workflows", "Workflows"],
  ["reviews", "Reviews and activity"],
] as const;
export function ActionTabs({ projectId, current }: { projectId: string; current: string }) {
  const base = `/p/${projectId}/actions`;
  return (
    <>
      <PageHeader title="Actions" intro="The jobs most likely to get you named, linked to and bought from. Each one shows why it is on the list." />
      <Tabs
        label="Actions views"
        current={current}
        items={TABS.map(([key, label]) => ({ key, label, href: ["workflows", "reviews"].includes(key) ? `${base}/${key}` : key ? `${base}?view=${key}` : base }))}
      />
    </>
  );
}
