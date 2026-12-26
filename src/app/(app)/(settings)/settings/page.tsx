import { SettingsTabs } from "@/components/settings/SettingsTabs";

/** The next setting is another tab in SettingsTabs. */
export default function SettingsPage() {
  return (
    <div className="space-y-6">
      <h1 className="text-[26px] font-bold leading-tight tracking-tight">Settings</h1>
      <SettingsTabs />
    </div>
  );
}
