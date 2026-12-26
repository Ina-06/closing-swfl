"use client";

import { DayFact, type RecordOf } from "@/components/closer/DayFact";
import { ErrorNote } from "@/components/ui/Field";
import { ScorecardBubble } from "@/components/ui/Scorecard";
import { useTrackRecord } from "@/lib/db/trackRecord";
import { dayLabel } from "@/lib/lastVans";
import { KEEP_SCORECARDS, type WeekCard } from "@/lib/scorecards";

/** One row's own track record, under the row. Nothing is read until it opens. */
export function RowRecord({
  nightKey,
  driverId,
  names,
  of,
}: {
  nightKey: string;
  driverId: string;
  names: readonly string[];
  of: RecordOf;
}) {
  const { days, error } = useTrackRecord(nightKey, driverId, names);

  return (
    <Panel title="Last 3 days worked">
      {error ? (
        <ErrorNote>
          Could not read the past days. Check the signal, then close this and open it again.
        </ErrorNote>
      ) : days === null ? (
        <div
          className="h-24 animate-pulse rounded-lg bg-sunken"
          aria-busy="true"
          aria-label="Loading the past days"
        />
      ) : days.length === 0 ? (
        <p className="text-[15px] text-ink-muted">No days worked in the last 3 weeks.</p>
      ) : (
        <ul className="space-y-3">
          {days.map((day) => (
            <li key={day.nightKey} className="flex items-baseline gap-3">
              <span className="w-[84px] shrink-0 text-[13px] leading-snug text-ink-muted">
                {dayLabel(day.nightKey, nightKey)}
              </span>
              <span className="min-w-0 flex-1 break-words text-[15px] leading-snug text-ink">
                <DayFact day={day} of={of} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** The last scorecard's, which goes by week rather than by day. */
export function ScorecardRecord({ scorecards }: { scorecards: readonly WeekCard[] }) {
  return (
    <Panel title={`Last ${KEEP_SCORECARDS} scorecards`}>
      {scorecards.length === 0 ? (
        <p className="text-[15px] text-ink-muted">No scorecards yet.</p>
      ) : (
        <ScorecardList scorecards={scorecards} />
      )}
    </Panel>
  );
}

export function ScorecardList({ scorecards }: { scorecards: readonly WeekCard[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {scorecards.map((card, index) => (
        <li key={`${card.week}-${index}`}>
          <ScorecardBubble value={card.value} week={card.week} />
        </li>
      ))}
    </ul>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="animate-fade rounded-xl border border-line bg-surface p-3">
      <h4 className="mb-2.5 text-[13px] font-semibold text-ink-muted">{title}</h4>
      {children}
    </div>
  );
}
