import { BuildTag } from "@/components/BuildTag";
import { RoleGate } from "@/components/RoleGate";
import { LockSettings } from "@/components/settings/LockSettings";
import { Wordmark } from "@/components/Wordmark";

export const metadata = { title: "Settings — Closing SWFL" };

/** Phone first: this is changed from the same phone the form is on. */
export default function SettingsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 pt-safe">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-4 px-4">
          <Wordmark />
          <LockSettings />
        </div>
      </header>
      <main className="mx-auto max-w-lg px-4 py-6 pb-safe">
        <RoleGate allow={["settings"]}>{children}</RoleGate>
        <BuildTag />
      </main>
    </div>
  );
}
