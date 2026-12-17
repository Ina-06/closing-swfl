"use client";

import { OpenerBoard } from "@/components/opener/OpenerBoard";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useNightKey } from "@/lib/db/openings";

export default function OpenerPage() {
  const auth = useAuth();
  const nightKey = useNightKey();

  if (!nightKey) {
    return (
      <div
        className="h-64 animate-pulse rounded-xl border border-line bg-surface"
        aria-busy="true"
        aria-label="Loading the launch list"
      />
    );
  }

  // Keyed by the night, so at 4 AM every bit of local state — a half-typed
  // paste, an open sheet, a search — goes with the old list.
  return (
    <OpenerBoard
      key={nightKey}
      nightKey={nightKey}
      uid={auth.status === "signedIn" ? auth.uid : ""}
    />
  );
}
