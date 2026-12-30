import { CloserKeys } from "@/components/dispatch/CloserKeys";
import { DvicLaptops } from "@/components/dispatch/DvicLaptops";

export const metadata = { title: "Codes — Closing SWFL" };

export default function KeysPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <h1 className="text-[26px] font-bold tracking-tight">Opener and closer codes</h1>
        <p className="mt-1 max-w-prose text-[14px] leading-relaxed text-ink-muted">
          For someone covering the opening, the close or both. A code takes
          them straight to their screen and works for 24 hours, or until you
          revoke it. It never gives access to this screen.
        </p>
      </header>

      <CloserKeys />

      <div className="border-t border-line pt-6">
        <DvicLaptops />
      </div>
    </div>
  );
}
