"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { Segmented } from "@/components/ui/Segmented";
import { useMemo, useState } from "react";
import { BroadcastNote } from "@/components/BroadcastNote";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { WaveBubble } from "@/components/ui/WaveBubble";
import { AllReturning } from "@/components/dispatch/AllReturning";
import { DvicLaptopLine } from "@/components/dispatch/DvicLaptopLine";
import {
  EntriesTable,
  SHEET_SORTS,
  type SheetSort,
} from "@/components/dispatch/EntriesTable";
import { EntryForm } from "@/components/dispatch/EntryForm";
import { rosterNotEntered, waveRank } from "@/lib/waves";
import { TimeEdits } from "@/components/dispatch/TimeEdits";
import { useClosingForm } from "@/lib/db/closingForm";
import { useEntries } from "@/lib/db/entries";
import { useTimeEdits } from "@/lib/db/timeEdits";
import { reopenSession } from "@/lib/db/sessions";
import { stationDateLabel, stationTimeLabel } from "@/lib/constants";
import { enteredRows } from "@/lib/openedForms";
import { nightTotals } from "@/lib/totals";
import type { Driver, Session } from "@/lib/types";

const STATUS_LABEL: Record<Session["status"], string> = {
  open: "Open",
  allReturning: "All returning",
  closed: "Closed",
};

/**
 * The dispatcher's screen for the whole night: enter a driver as he calls in,
 * watch the sheet fill up, fix anything that changes.
 */
export function TonightBoard({
  nightKey,
  session,
  drivers,
  uid,
  onEditRoster,
}: {
  nightKey: string;
  session: Session;
  drivers: Driver[];
  uid: string;
  onEditRoster: () => void;
}) {
  /** Every row, and the ones that count: a form the closer only opened does not. */
  const { entries: allEntries, error } = useEntries(nightKey);
  const entries = useMemo(
    () => enteredRows(allEntries, session.roster),
    [allEntries, session.roster],
  );
  const { edits, error: editsError } = useTimeEdits(nightKey, session);
  const { form } = useClosingForm();
  const [reopening, setReopening] = useState(false);

  /**
   * One search and one sort for the whole board: the names still to call in
   * and the sheet under them, the way the closer's phone has it. Up here rather
   * than on the sheet, which stays hidden until the first driver is entered —
   * most of the afternoon everybody is still in the list above it.
   */
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SheetSort>("wave");
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  const waitingAll = rosterNotEntered(session.roster, entries);
  const waiting = waitingAll
    .filter((row) => {
      const haystack = `${row.fullName} ${row.openerName} ${row.van} ${row.route} ${row.wave ?? ""}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .sort((a, b) =>
      sort === "wave"
        ? waveRank(a.wave) - waveRank(b.wave) ||
          a.fullName.localeCompare(b.fullName)
        : // Nobody here has an ETA, returns or infractions yet: by name.
          a.fullName.localeCompare(b.fullName),
    );
  const arrived = entries.filter(
    (entry) => entry.status === "clockedOut",
  ).length;

  /** The same two figures the closer has at the top of his phone — see lib/totals. */
  const totals = useMemo(() => nightTotals(entries), [entries]);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div>
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-brand">
            {stationDateLabel(new Date(`${nightKey}T12:00:00Z`))}
          </p>
          <h1 className="mt-1.5 text-[26px] font-bold tracking-tight">
            Tonight&rsquo;s sheet
          </h1>
          <p className="mt-1 text-[13px] text-ink-muted">
            Managed by {session.managedBy || "—"}
          </p>
          {session.status === "closed" ? null : <DvicLaptopLine />}
        </div>

        {/* The middle of the header, between who the night belongs to and what
            state it is in. Two of these count drivers and two count what the
            drivers brought back with them, so a rule separates the pairs —
            they are read for different reasons and should not run together as
            four numbers in a row. */}
        <div className="flex flex-wrap items-center gap-4">
          <Count label="Entered" value={entries.length} of={session.totalExpected} />
          <Count label="Arrived" value={arrived} of={entries.length} />
          <span aria-hidden="true" className="h-8 w-px bg-line" />
          <Count label="Returns" value={totals.returns} oodt={totals.oodt} />
          <Count label="Infractions" value={totals.infractions} warn />
        </div>

        <span className="rounded-full border border-arrived-line bg-arrived-soft px-2.5 py-1 text-[11px] font-semibold text-arrived">
          {STATUS_LABEL[session.status]}
        </span>
      </header>

      {editsError ? (
        <ErrorNote>Could not read HR&rsquo;s time edits: {editsError}</ErrorNote>
      ) : null}
      {error ? (
        <ErrorNote>Could not reach tonight&rsquo;s sheet: {error}</ErrorNote>
      ) : null}

      {/* The same strip the closer has at the top of his phone, in the same blue,
          reading the same words. It is here rather than only on his screen so
          that whoever typed it can see it went out — a broadcast you cannot
          confirm is a broadcast you type twice. Written from + Note in the
          bar above; clearing that box takes this away. */}
      {session.broadcastNote ? (
        <BroadcastNote>{session.broadcastNote}</BroadcastNote>
      ) : null}
      {Object.entries(session.waveNotes)
        .sort(([a], [b]) => waveRank(a) - waveRank(b))
        .map(([wave, note]) => (
          <BroadcastNote key={wave} label={`${wave} note`}>
            {note}
          </BroadcastNote>
        ))}

      <EntryForm
        nightKey={nightKey}
        session={session}
        edits={edits}
        entries={entries}
        allEntries={allEntries}
        drivers={drivers}
        uid={uid}
      />

      {session.roster.length > 0 || entries.length > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="relative min-w-0 flex-1 basis-56 sm:max-w-sm">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setQuery("");
              }}
              placeholder="Find a driver, van or wave"
              aria-label="Search tonight's drivers"
              autoComplete="off"
              spellCheck={false}
              className="min-h-10 w-full rounded-lg border border-line-strong bg-surface py-2 pl-9 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand sm:text-[14px]"
            />
            <SearchClear show={query !== ""} onClear={() => setQuery("")} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Sort
            </span>
            <Segmented ariaLabel="Sort by" tone="ink" size="sm" value={sort} onChange={setSort} options={SHEET_SORTS} />
          </div>
        </div>
      ) : null}

      {waitingAll.length > 0 ? (
        <section className="rounded-xl border border-line bg-surface px-5 py-4">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
            Still to call in ·{" "}
            {words.length > 0
              ? `${waiting.length} of ${waitingAll.length}`
              : waitingAll.length}
          </h2>
          {waiting.length === 0 ? (
            <p className="mt-2 text-[13px] text-ink-muted">
              Nobody still to call in matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : null}
          <ul className="mt-2.5 flex flex-wrap gap-1.5">
            {waiting.map((row) => (
              <li
                key={row.driverId}
                className="flex items-center gap-1.5 rounded-full border border-line bg-sunken py-1 pl-1 pr-2.5 text-[12px] font-medium text-ink-muted"
              >
                {row.wave ? <WaveBubble wave={row.wave} /> : <span className="w-1" />}
                {row.fullName}
              </li>
            ))}
          </ul>
        </section>
      ) : session.roster.length > 0 ? (
        <p className="rounded-xl border border-arrived-line bg-arrived-soft px-5 py-3 text-[13px] font-semibold text-arrived">
          Everyone on the roster is on the sheet.
        </p>
      ) : null}

      {/* Directly above the sheet it annotates, and below the still-to-call-in
          list — an edit can land against a name in either of them. */}
      <TimeEdits session={session} edits={edits} entries={entries} />

      <EntriesTable
        nightKey={nightKey}
        session={session}
        edits={edits}
        form={form}
        entries={entries}
        uid={uid}
        query={query}
        sort={sort}
      />

      <AllReturning
        nightKey={nightKey}
        session={session}
        entries={entries}
        uid={uid}
      />

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <Button variant="secondary" onClick={onEditRoster}>
          Edit the roster
        </Button>

        {session.status === "closed" ? (
          <>
            {/* The closer closed it, and he is not in the room. A driver turning up
                after End Day should not mean the night is finished with him. */}
            <Button
              variant="ghost"
              loading={reopening}
              onClick={async () => {
                setReopening(true);
                try {
                  await reopenSession(nightKey, uid);
                } finally {
                  setReopening(false);
                }
              }}
            >
              Reopen the night
            </Button>
            <span className="text-[12px] text-ink-faint">
              Closed at{" "}
              {session.closedAt
                ? stationTimeLabel(session.closedAt.toDate())
                : "—"}
              . Reopening keeps everything on it.
            </span>
          </>
        ) : null}
      </div>
    </div>
  );
}

/**
 * One figure in the header.
 *
 * `of` is optional because the two kinds of number here are genuinely
 * different. Entered and Arrived are fractions of a known total — the
 * denominator is the point of them. Returns and infractions are counts of
 * things that happened, and there is no number they are out of.
 */
function Count({
  label,
  value,
  of,
  oodt = 0,
  warn = false,
}: {
  label: string;
  value: number;
  of?: number;
  /** Of the returns, how many were out of delivery time. */
  oodt?: number;
  /** Amber once it is above nought. A warning colour on a nought is noise. */
  warn?: boolean;
}) {
  const loud = warn && value > 0;

  return (
    <div>
      <p
        className={`text-[11px] font-semibold uppercase tracking-[0.1em] ${
          loud ? "text-warn" : "text-ink-faint"
        }`}
      >
        {label}
      </p>
      <p
        className={`tnum mt-0.5 font-mono text-[18px] font-bold tracking-tight ${
          loud ? "text-warn" : ""
        }`}
      >
        {value}
        {of === undefined ? null : <span className="text-ink-faint">/{of}</span>}
        {oodt > 0 ? (
          <span title={`${oodt} OODT`}>
            <span className="text-ink-faint">/</span>
            <span className="text-warn">{oodt}</span>
            <span className="sr-only"> OODT</span>
          </span>
        ) : null}
      </p>
    </div>
  );
}
