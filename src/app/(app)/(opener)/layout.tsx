import Link from "next/link";
import { BuildTag } from "@/components/BuildTag";
import { PortalRow } from "@/components/PortalSwitch";
import { RoleGate } from "@/components/RoleGate";
import { SignOutButton } from "@/components/SignOutButton";
import { StationDate } from "@/components/StationDate";
import { Mark } from "@/components/Wordmark";

export const metadata = { title: "Opener — Closing SWFL" };

/**
 * Opener chrome. The same compact sticky header the closer has, because it is
 * the same phone in the same hand — but wider on a laptop, where the sheet is
 * pasted in and the list is easier to read across.
 *
 * Closer role, on the closer's key: the opener walks straight into the close
 * at the bottom of this screen. The dispatcher may look too — it is the list
 * the roster is pulled from. A code gets in if it was issued for opening.
 */
export default function OpenerLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/90 pt-safe backdrop-blur-md">
        <div className="portal-bar mx-auto flex h-14 max-w-3xl items-center justify-between gap-3 px-4">
          <Link href="/" className="flex items-center gap-2.5 rounded-sm">
            <Mark className="size-7" />
            <span className="leading-none">
              <span className="block text-[14px] font-bold tracking-tight">
                Opening
              </span>
              <StationDate className="tnum mt-1 block max-w-[9ch] font-mono text-[10px] text-ink-faint" />
            </span>
          </Link>

          <div className="flex items-center gap-1.5">
            <SignOutButton />
            <span className="rounded-full border border-brand-line bg-brand-soft px-2.5 py-1 text-[11px] font-semibold text-brand">
              Opener
            </span>
          </div>
        </div>
        <PortalRow />
      </header>

      <main className="mx-auto max-w-3xl px-4 py-6 pb-safe">
        <RoleGate allow={["closer", "dispatcher"]} codes={["opener", "both"]}>{children}</RoleGate>
        <BuildTag />
      </main>
    </div>
  );
}
