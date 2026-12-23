import { ClosingFormSettings } from "@/components/settings/ClosingFormSettings";

/** One section for now. The next setting is another component under this one. */
export default function SettingsPage() {
  return (
    <div className="space-y-10">
      <h1 className="text-[26px] font-bold leading-tight tracking-tight">Settings</h1>
      <ClosingFormSettings />
    </div>
  );
}
