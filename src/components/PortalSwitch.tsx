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
 * The same control in the same spot under every header, so crossing over moves
 * the thumb and nothing else. Each option is a real link.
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

/**
 * Where the thumb was last. Each screen has its own header, so the slider on
 * the new one starts from here and slides across.
 */
let last: Screen | null = null;

export function PortalSwitch() {
  const auth = useAuth();
  const pathname = usePathname();
  const screens = screensFor(auth);
  const here = screens.find((screen) => pathname.startsWith(SCREENS[screen].href)) ?? null;
  const [shown, setShown] = useState<Screen | null>(last);
  const closer = auth.status === "signedIn" && auth.role === "closer";

  useEffect(() => {
    if (!here) return;
    // A frame at the old spot first, or there is nothing to slide from.
    const frame = requestAnimationFrame(() => setShown(here));
    last = here;
    // A reload brings this phone back to the screen it was on.
    if (closer) setOpenerDoor(here === "opening");
    return () => cancelAnimationFrame(frame);
  }, [here, closer]);

  if (!here) return null;
  const at = Math.max(0, screens.indexOf(shown && screens.includes(shown) ? shown : here));

  return (
    <div data-portal-switch="" className="h-[3.25rem] px-4">
      <nav
        aria-label="Switch screen"
        className="relative isolate mx-auto grid h-11 max-w-sm auto-cols-fr grid-flow-col rounded-xl bg-sunken p-1"
      >
        <span
          aria-hidden="true"
          style={{
            width: `calc((100% - 0.5rem) / ${screens.length})`,
            transform: `translateX(${at * 100}%)`,
          }}
          className="absolute inset-y-1 left-1 -z-10 rounded-lg bg-surface shadow-[0_1px_3px_rgb(14_20_25/0.16),0_0_0_0.5px_rgb(14_20_25/0.05)] transition-transform duration-[380ms] ease-[cubic-bezier(0.22,0.9,0.24,1)] motion-reduce:transition-none"
        />
        {screens.map((screen) => (
          <Link
            key={screen}
            href={SCREENS[screen].href}
            aria-current={screen === here ? "page" : undefined}
            className={`relative flex select-none items-center justify-center rounded-lg text-[14px] font-semibold transition-[color,opacity] duration-200 after:absolute after:-inset-y-1 after:inset-x-0 active:opacity-60 ${
              screen === here ? "text-ink" : "text-ink-muted hover:text-ink"
            }`}
          >
            {SCREENS[screen].label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
