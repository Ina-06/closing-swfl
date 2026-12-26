"use client";

import { None, Performance, Rescues, Tinted } from "@/components/closer/DispatchFacts";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { ErrorNote } from "@/components/ui/Field";
import { ScorecardBubble } from "@/components/ui/Scorecard";
import { METRICS } from "@/lib/constants";
import { useTrackRecord } from "@/lib/db/trackRecord";
import { dayLabel } from "@/lib/lastVans";
import { KEEP_SCORECARDS, type WeekCard } from "@/lib/scorecards";
import type { WorkedDay } from "@/lib/trackRecord";

/**
 * How a DA has been doing: the last six scorecards, then the last three days
 * worked. Opened from Before you start, and nothing in it is read until then.
 */
export function TrackRecordSheet({
  nightKey,
  driverId,
  fullName,
  names,
  scorecards,
  onClose,
}: {
  nightKey: string;
  driverId: string;
  fullName: string;
  names: readonly string[];
  /** Newest first. */
  scorecards: readonly WeekCard[];
  onClose: () => void;
}) {
  const { days, error } = useTrackRecord(nightKey, driverId, names);

  return (
    <BottomSheet title={fullName} hint="Track record" onClose={onClose}>
      <Heading>Last {KEEP_SCORECARDS} scorecards</Heading>
      {scorecards.length === 0 ? (
        <p className="mt-2 text-[15px] text-ink-muted">No scorecards yet.</p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-2">
          {scorecards.map((card, index) => (
            <li key={`${card.week}-${index}`}>
              <ScorecardBubble value={card.value} week={card.week} />
            </li>
          ))}
        </ul>
      )}

      <Heading>Last 3 days worked</Heading>
      {error ? (
        <div className="mt-2">
          <ErrorNote>
            Could not read the past days. Check the signal, then close this and open it again.
          </ErrorNote>
        </div>
      ) : days === null ? (
        <div
          className="mt-2 h-40 animate-pulse rounded-xl bg-sunken"
          aria-busy="true"
          aria-label="Loading the past days"
        />
      ) : days.length === 0 ? (
        <p className="mt-2 text-[15px] text-ink-muted">No days worked in the last 3 weeks.</p>
      ) : (
        <ul className="mt-2 space-y-3">
          {days.map((day) => (
            <Day key={day.nightKey} day={day} label={dayLabel(day.nightKey, nightKey)} />
          ))}
        </ul>
      )}
    </BottomSheet>
  );
}

function Day({ day, label }: { day: WorkedDay; label: string }) {
  const said = (field: "infractions" | "quality" | "returnsRaw") =>
    day.entries.map((entry) => entry[field].trim()).filter(Boolean).join(", ");
  const graded = day.entries.find((entry) => entry.performance || entry.metric);
  const rescues = day.entries.reduce((sum, entry) => sum + entry.rescues, 0);
  const vans = [...new Set(day.entries.map((entry) => entry.van.trim()).filter(Boolean))];
  const infractions = said("infractions");
  const quality = said("quality");

  return (
    <li className="rounded-xl border border-line">
      <div className="flex items-baseline justify-between gap-3 border-b border-line px-3.5 py-2.5">
        <h4 className="text-[15px] font-bold text-ink">{label}</h4>
        <span className="tnum font-mono text-[13px] text-ink-muted">{vans.join(", ")}</span>
      </div>
      <dl className="space-y-2.5 px-3.5 py-3">
        <Fact term="Productivity">
          {graded ? (
            <Performance
              direction={graded.performance}
              metric={METRICS.find((option) => option.value === graded.metric)}
            />
          ) : (
            <None>Not set</None>
          )}
        </Fact>
        <Fact term="Infractions">
          {infractions ? (
            <Tinted tone="border-warn-line bg-warn-soft font-semibold text-warn">{infractions}</Tinted>
          ) : (
            <None />
          )}
        </Fact>
        <Fact term="Quality">
          {quality ? (
            <Tinted tone="border-caution-line bg-caution-soft font-semibold text-caution">
              {quality}
            </Tinted>
          ) : (
            <None />
          )}
        </Fact>
        <Fact term="Returns">{said("returnsRaw") || <None />}</Fact>
        <Fact term="Rescues">
          <Rescues count={rescues} />
        </Fact>
        {day.faults.length > 0 ? <Fact term="Opening">{day.faults.join(", ")}</Fact> : null}
      </dl>
    </li>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mt-6 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
      {children}
    </h3>
  );
}

function Fact({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-[92px] shrink-0 text-[13px] leading-snug text-ink-muted">{term}</dt>
      <dd className="min-w-0 flex-1 break-words text-[15px] leading-snug text-ink">{children}</dd>
    </div>
  );
}
