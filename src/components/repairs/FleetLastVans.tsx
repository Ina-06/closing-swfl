"use client";

import { Timestamp } from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import { LastVansSheet } from "@/components/opener/LastVansSheet";
import { postAuthed } from "@/lib/api";
import { useAuth } from "@/lib/auth/AuthProvider";
import { stationNightKey } from "@/lib/constants";
import { useLastVans } from "@/lib/db/lastVans";
import { useVans } from "@/lib/db/vans";
import { DEFAULT_FORM, vanBoxes, type FormBox } from "@/lib/formBoxes";
import type { ClosedVan, PastNight, TodayVan } from "@/lib/lastVans";

/**
 * Who had each van last, in the Fleet header.
 *
 * Fleet's login cannot read a night itself, so the past days come from
 * /api/vans/last, which gives the van half of the sheet and nothing more.
 */
export function FleetLastVans() {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  /** Kept once asked for, so opening it again soon reads nothing. */
  const [asked, setAsked] = useState(false);

  if (auth.status !== "signedIn") return null;
  if (auth.role !== "repairs" && auth.role !== "closer" && auth.role !== "dispatcher") return null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setAsked(true);
          setOpen(true);
        }}
        className="flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border border-line-strong bg-surface px-2.5 text-[12px] font-bold text-ink transition-colors hover:border-ink-faint active:bg-sunken sm:px-3"
      >
        Last vans
      </button>
      {asked ? <PastDays open={open} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

type Wire = {
  boxes: FormBox[];
  today: TodayVan[];
  nights: (Omit<PastNight, "entries"> & {
    entries: (Omit<ClosedVan, "clockOut"> & { clockOut: number | null })[];
  })[];
};

function PastDays({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [nightKey] = useState(() => stationNightKey());
  const [today, setToday] = useState<TodayVan[]>([]);
  const [boxes, setBoxes] = useState(() => vanBoxes(DEFAULT_FORM));
  const read = useCallback(async (): Promise<PastNight[]> => {
    const wire = (await (await postAuthed("/api/vans/last", {})).json()) as Wire;
    setToday(wire.today);
    setBoxes(wire.boxes);
    return wire.nights.map((night) => ({
      ...night,
      entries: night.entries.map((entry) => ({
        ...entry,
        clockOut: entry.clockOut === null ? null : Timestamp.fromMillis(entry.clockOut),
      })),
    }));
  }, []);
  const { vans, error, load } = useLastVans(nightKey, today, useVans(), read);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  return open ? (
    <LastVansSheet
      nightKey={nightKey}
      vans={vans}
      boxes={boxes}
      error={error}
      onRetry={load}
      onClose={onClose}
    />
  ) : null;
}
