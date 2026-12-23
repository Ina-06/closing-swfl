"use client";

import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth/AuthProvider";

/**
 * Back to the main menu, to pick another screen.
 *
 * It signs this session out — each screen is its own sign-in — but the key
 * stays in the box on the menu for the rest of the shift (lib/savedKey), so
 * crossing from the opener to the closer is one tap, not a retyped key.
 * A code for both opening and closing stays signed in: its main menu is that
 * choice, and signing out is offered there.
 * Small and out of the way, still: nobody should hit it by accident at 10pm
 * with half the wave out.
 */
export function SignOutButton({
  className = "",
  compact = false,
}: {
  className?: string;
  /** Just the icon where a phone's header has no room for the words. */
  compact?: boolean;
}) {
  const auth = useAuth();
  const router = useRouter();

  if (auth.status !== "signedIn") return null;
  const picksAgain = auth.codeAccess === "both";

  return (
    <button
      type="button"
      onClick={async () => {
        if (!picksAgain) await auth.signOut();
        router.replace("/");
      }}
      title="Back to the main menu"
      className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[12px] font-medium text-ink-faint transition-colors hover:bg-sunken hover:text-ink-muted ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-3.5 shrink-0"
        aria-hidden="true"
      >
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </svg>
      <span
        className={
          !compact ? "" : auth.role === "repairs" ? "max-[374px]:sr-only" : "max-sm:sr-only"
        }
      >
        Main menu
      </span>
    </button>
  );
}
