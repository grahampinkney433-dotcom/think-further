import { Tabs } from "@/components/ui";
export const SETTINGS_TABS = [
  ["general", "General", ""],
  ["brands", "Brands and competitors", "/brands"],
] as const;
export const SettingsTabs = ({ projectId, current }: { projectId: string; current: string }) => (
  <Tabs label="Settings" current={current} items={SETTINGS_TABS.map(([key, label, path]) => ({ key, label, href: `/p/${projectId}/settings${path}` }))} />
);
