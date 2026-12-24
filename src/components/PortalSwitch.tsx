"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth, type AuthState } from "@/lib/auth/AuthProvider";
import { setOpenerDoor } from "@/lib/door";

/**
 * One slider between the screens a login works: opening, closing and Fleet for
 * the closer's key, opening, dispatch and Fleet for the dispatcher's.
 *
 * Every screen has its own header, so this sits above them all, in the root
 * layout, and stays put while the screen under it changes. Inside the headers
 * it was built again on every switch, and could not move until the new screen
 * had. On a laptop it is on the header's own line, between the logo and Main
 * menu; on a phone, where there is no room, on a row of its own below. The
 * headers leave that row with `PortalRow`, and globals.css says when.
 *
 * It follows the login and not the size of the screen, because each key only
 * opens its own screens. A code issued for both opening and closing gets those
 * two and never Fleet, which outlives any code. A login with one screen (a code
 * for one, Fleet's own key) has nowhere to slide to and gets nothing.
 * firestore.rules draws the same lines.
 */

const SCREENS = {
  dispatch: { href: "/dispatch", label: "Dispatch" },
  closing: { href: "/closer", label: "Closing" },
  opening: { href: "/opener", label: "Opening" },
  fleet: { href: "/repairs", label: "Fleet" },
} as const;

type Screen = keyof typeof SCREENS;

function screensFor(auth: AuthState): readonly Screen[] {
  if (auth.status !== "signedIn") return [];
  if (auth.codeAccess) return auth.codeAccess === "both" ? ["opening", "closing"] : [];
  if (auth.role === "closer") return ["opening", "closing", "fleet"];
  if (auth.role === "dispatcher") return ["opening", "dispatch", "fleet"];
  return [];
}

/** The room a header leaves for the slider: a row on a phone, nothing on a laptop. */
export function PortalRow() {
  return <div aria-hidden="true" className="h-(--portal-row,0px)" />;
}

export function PortalShell({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const pathname = usePathname();
  const screens = screensFor(auth);
  const here = screens.find((screen) => pathname.startsWith(SCREENS[screen].href)) ?? null;
  const closer = auth.status === "signedIn" && auth.role === "closer";
  /** Tapped, and on its way: the thumb goes at once, not when the screen is ready. */
  const [going, setGoing] = useState<Screen | null>(null);
  const [at, setAt] = useState(pathname);
  // Arrived, or gone elsewhere with Back: the screen says where the thumb is.
  if (at !== pathname) {
    setAt(pathname);
    setGoing(null);
  }
  const shown = going ?? here;

  // A reload brings this phone back to the screen it was on.
  useEffect(() => {
    if (closer && here) setOpenerDoor(here === "opening");
  }, [here, closer]);

  return (
    <div data-portal={here ? (screens.includes("dispatch") ? "dispatch" : "closer") : undefined}>
      {here && shown ? (
        // No height of its own, and stuck to the top exactly as the headers are.
        <div className="portal-sticky sticky top-0 z-[21] h-0">
          <div className="portal-slot pointer-events-none absolute left-0 px-4">
            <nav
              aria-label="Switch screen"
              className="portal-nav pointer-events-auto relative isolate mx-auto grid auto-cols-fr grid-flow-col rounded-xl bg-sunken p-1"
            >
              <span
                aria-hidden="true"
                style={{
                  width: `calc((100% - 0.5rem) / ${screens.length})`,
                  transform: `translateX(${screens.indexOf(shown) * 100}%)`,
                }}
                className="absolute inset-y-1 left-1 -z-10 rounded-lg bg-surface shadow-[0_1px_3px_rgb(14_20_25/0.16),0_0_0_0.5px_rgb(14_20_25/0.05)] transition-transform duration-300 ease-[cubic-bezier(0.22,0.9,0.24,1)] will-change-transform motion-reduce:transition-none"
              />
              {screens.map((screen) => (
                <Link
                  key={screen}
                  href={SCREENS[screen].href}
                  onNavigate={() => setGoing(screen)}
                  aria-current={screen === here ? "page" : undefined}
                  className={`relative flex select-none items-center justify-center rounded-lg font-semibold transition-colors duration-200 after:absolute after:-inset-y-1.5 after:inset-x-0 ${
                    screen === shown ? "text-ink" : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {SCREENS[screen].label}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      ) : null}
      {children}
    </div>
  );
}
