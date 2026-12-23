"use client";

import { TimeEditBoard } from "@/components/hr/TimeEditBoard";
import { ErrorNote } from "@/components/ui/Field";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useTonightSession } from "@/lib/db/sessions";

/**
 * HR's whole portal.
 *
 * The board opens with or without a roster: edits from earlier nights are still
 * waiting to be submitted at ten in the morning, long before dispatch posts.
 */
export default function HrPage() {
  const auth = useAuth();
  const { nightKey, session, loading, error } = useTonightSession();

  if (error) {
    return (
      <ErrorNote>
        Could not reach tonight&rsquo;s roster: {error}. If this says permission
        denied, the Firestore rules may not be published yet.
      </ErrorNote>
    );
  }

  if (loading || !nightKey) {
    return (
      <div
        className="h-64 animate-pulse rounded-xl border border-line bg-surface"
        aria-busy="true"
        aria-label="Loading tonight's roster"
      />
    );
  }

  return (
    <TimeEditBoard
      nightKey={nightKey}
      session={session}
      uid={auth.status === "signedIn" ? auth.uid : ""}
    />
  );
}
