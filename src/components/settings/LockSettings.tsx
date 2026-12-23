"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/AuthProvider";

/** Set while the screen is going away, and cancelled if it comes straight back. */
let leaving: ReturnType<typeof setTimeout> | null = null;

/**
 * Locks the settings, by the button or by leaving any other way.
 *
 * The passkey opens the screen once. Going back to the main page ends it, so
 * the next person holding the phone meets the passkey again. A reload ends it
 * too — that sign-in is never written to the device (AuthProvider.signIn).
 */
export function LockSettings() {
  const { signOut } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (leaving) clearTimeout(leaving);
    leaving = null;
    return () => {
      // A beat later, because React mounts twice in development and the first
      // goodbye is not one.
      leaving = setTimeout(() => void signOut(), 0);
    };
  }, [signOut]);

  return (
    <button
      type="button"
      onClick={() => router.push("/")}
      className="min-h-11 rounded-lg px-3 text-[14px] font-semibold text-ink-muted transition-colors hover:bg-sunken hover:text-ink"
    >
      Lock and leave
    </button>
  );
}
