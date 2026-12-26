import { Tabs } from "@/components/ui";
export const SETTINGS_TABS = [
  ["general", "General", ""],
  ["brands", "Brands and competitors", "/brands"],
  ["facts", "Facts and voice", "/facts"],
  ["integrations", "Connections", "/integrations"],
  ["customers", "Customers", "/customers"],
  ["branding", "Report branding", "/branding"],
] as const;
export const SettingsTabs = ({ projectId, current }: { projectId: string; current: string }) => (
  <Tabs label="Settings" current={current} items={SETTINGS_TABS.map(([key, label, path]) => ({ key, label, href: `/p/${projectId}/settings${path}` }))} />
);
