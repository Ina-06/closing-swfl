import Link from "next/link";
import { BuildTag } from "@/components/BuildTag";
import { PortalSwitch } from "@/components/PortalSwitch";
import { RoleGate } from "@/components/RoleGate";
import { SignOutButton } from "@/components/SignOutButton";
import { StationDate } from "@/components/StationDate";
import { SyncDot } from "@/components/closer/SyncDot";
import { Mark } from "@/components/Wordmark";

export const metadata = { title: "Closer — Closing SWFL" };

/**
 * Closer chrome — phone first, and only phone. Sticky compact header so the
 * arrived counter never scrolls away, safe-area padding for the notch and the
 * home indicator, and a single-column body sized for one-handed use.
 */
export default function CloserLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 pt-safe backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-lg items-center justify-between gap-3 px-4">
          <Link href="/" className="flex items-center gap-2.5 rounded-sm">
            <Mark className="size-7" />
            <span className="leading-none">
              <span className="block text-[14px] font-bold tracking-tight">
                Closing
              </span>
              <StationDate className="tnum mt-1 block max-w-[9ch] font-mono text-[10px] text-ink-faint" />
            </span>
          </Link>

          <div className="flex items-center gap-1.5">
            <SyncDot />
            {/* The way to the repairs board, in the chrome rather than at the
                foot of the list. What is outstanding on the vans gets asked at
                the gate, mid-wave, with twenty names still between him and the
                bottom of the screen — the same reason +Note and +Driver live
                up here. Before the role chip, because it is a place to go and
                the chip is only who he is. */}
            <PortalSwitch to="repairs" />
            <SignOutButton />
            <span className="rounded-full border border-arrived-line bg-arrived-soft px-2.5 py-1 text-[11px] font-semibold text-arrived">
              Closer
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-lg px-4 py-6 pb-safe">
        {/* Codes issued for closing land here too — a closer with an expiry. */}
        <RoleGate allow={["closer"]} codes={["closer", "both"]}>{children}</RoleGate>
        <BuildTag />
      </main>
    </div>
  );
}
