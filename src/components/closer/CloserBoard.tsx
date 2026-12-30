"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { Segmented } from "@/components/ui/Segmented";
import Link from "next/link";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { AddDriverSheet } from "@/components/closer/AddDriverSheet";
import { AllReturningBanner } from "@/components/closer/AllReturningBanner";
import { ArrivalSheet } from "@/components/closer/ArrivalSheet";
import { AvailableDropdown } from "@/components/closer/AvailableDropdown";
import {
  DoneCard,
  RosterCard,
  WaitingCard,
  YardCard,
} from "@/components/closer/DriverCard";
import { Breakdown } from "@/components/closer/Breakdown";
import { splitFleet } from "@/components/repairs/Fleet";
import { EndDay } from "@/components/closer/EndDay";
import { RosterSheet } from "@/components/closer/RosterSheet";
import { Summary } from "@/components/closer/Summary";
import { BroadcastNote } from "@/components/BroadcastNote";
import { NoteSheet } from "@/components/NoteSheet";
import { ErrorNote } from "@/components/ui/Field";
import { addCloserEntry, saveNote } from "@/lib/db/closer";
import { giveDriverNote, useDriverNotes } from "@/lib/db/driverNotes";
import { entryWithNotes, sessionWithNotes, waitingNote } from "@/lib/driverNotes";
import { startedRows } from "@/lib/openedForms";
import { useDrivers, useScorecardWeek } from "@/lib/db/drivers";
import { useAvailable } from "@/lib/db/fleet";
import { useEntries } from "@/lib/db/entries";
import { useOpenerRows } from "@/lib/db/openings";
import {
  openerVanFor,
  openerVanForRoster,
  useOpenerVanSync,
} from "@/lib/db/openerVans";
import { runsOpening, useAuth } from "@/lib/auth/AuthProvider";
import { etaMinutes, minutesLate, stationNowMinutes } from "@/lib/eta";
import { pendingNote } from "@/lib/notes";
import { useClosingForm } from "@/lib/db/closingForm";
import { setTimeEditSubmitted, useTimeEdits } from "@/lib/db/timeEdits";
import { editsForCloser, openEditText } from "@/lib/timeEdits";
import { rosterNotEntered, waveFor, waveNoteFor, waveRank } from "@/lib/waves";
import {
  infractionsByDriver,
  nightTotals,
  rescuedPackages,
  rescuesByDriver,
  returnsByDriver,
} from "@/lib/totals";
import type { Entry, RosterEntry, Session } from "@/lib/types";
import { hiddenTonight } from "@/lib/boxStreaks";
import { useDvic } from "@/lib/db/dvic";
import { useHiddenBoxes } from "@/lib/db/boxStreaks";
import { allBoxes } from "@/lib/formBoxes";
import { returnsByType } from "@/lib/returnTypes";
import { cardHistory } from "@/lib/scorecards";
import { dvicNotes } from "@/lib/trackRecord";
import { useVans } from "@/lib/db/vans";
import { missedAt } from "@/lib/dvic";
import { findVan } from "@/lib/vans";

/**
 * The closer's screen for the night.
 *
 * Four lists, in the order a driver moves through them: returning, still
 * delivering, in the yard, clocked out. The split at the top is the one that
 * earns its place — a driver with an ETA is a van to watch the gate for, a
 * driver without one is still working, and they are nothing like each other
 * however alike they look on a roster.
 *
 * Then the summary, which is the same night read the other way round: not a
 * queue to work through but a grid to check before he signs it off.
 *
 * Everything is live — the dispatcher enters a driver on the laptop and the
 * card is here before the phone is back in a pocket.
 */

type SortKey = "wave" | "eta" | "name" | "arrival";

/** A driver still out with no time against him, with or without a row. */
type Delivering =
  | { kind: "entry"; key: string; fullName: string; entry: Entry }
  | { kind: "roster"; key: string; fullName: string; roster: RosterEntry };

const SORTS: { key: SortKey; label: string }[] = [
  { key: "eta", label: "ETA" },
  { key: "wave", label: "Wave" },
  { key: "name", label: "Name" },
  { key: "arrival", label: "Arrival" },
];

function byName(a: Entry, b: Entry) {
  return a.fullName.localeCompare(b.fullName);
}

/** Due soonest first. An ETA we could not read goes to the bottom, not the top. */
function byEta(a: Entry, b: Entry) {
  const left = etaMinutes(a.eta);
  const right = etaMinutes(b.eta);
  if (left === null && right === null) return byName(a, b);
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right || byName(a, b);
}

/** Most recent first — the last van in is the one he might have mis-stamped. */
function byArrival(a: Entry, b: Entry) {
  const left = a.clockOut?.toMillis() ?? null;
  const right = b.clockOut?.toMillis() ?? null;
  if (left === null && right === null) return byEta(a, b);
  if (left === null) return 1;
  if (right === null) return -1;
  return right - left;
}

function subscribe(onChange: () => void) {
  const timer = setInterval(onChange, 15_000);
  window.addEventListener("focus", onChange);
  return () => {
    clearInterval(timer);
    window.removeEventListener("focus", onChange);
  };
}

/**
 * Where we are on tonight's timeline, or null until the client has hydrated.
 *
 * Null on the server on purpose: rendering "12m late" during SSR would mean
 * shipping a lateness calculated at build-adjacent time, and it would flicker
 * the moment the real clock arrived.
 */
function useStationClock(): number | null {
  const tick = useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / 30_000),
    () => null,
  );
  return tick === null ? null : stationNowMinutes();
}

export function CloserBoard({
  nightKey,
  session: night,
  uid,
}: {
  nightKey: string;
  session: Session;
  uid: string;
}) {
  const { entries: stored, error } = useEntries(nightKey);
  const { notes: driverNotes, error: notesError } = useDriverNotes(nightKey);
  /** The opener's notes for tonight's drivers, on the names and rows they are for. */
  const session = useMemo(
    () => sessionWithNotes(night, driverNotes),
    [night, driverNotes],
  );
  const allEntries = useMemo(
    () => stored.map((entry) => entryWithNotes(entry, driverNotes)),
    [stored, driverNotes],
  );
  /** Without the forms opened and left: those are still names on the roster. */
  const entries = useMemo(
    () => startedRows(allEntries, session.roster),
    [allEntries, session.roster],
  );
  /**
   * The opener's list, for the vans on it: a new row starts on the van the
   * opener launched him in, and the sheet follows when the opener changes it.
   * A code for closing only cannot read the list, so his rows start on the van
   * dispatch pulled with the roster instead.
   */
  const { rows: openerRows } = useOpenerRows(nightKey);
  const auth = useAuth();
  useOpenerVanSync({
    nightKey,
    rows: openerRows,
    entries: stored,
    roster: session.roster,
    uid,
    enabled: runsOpening(auth),
  });
  const { edits, error: editsError } = useTimeEdits(nightKey, session);
  const { form } = useClosingForm();
  /** The trackable boxes each driver has earned a week off. See lib/boxStreaks. */
  const hiddenBoxes = useHiddenBoxes();
  const trackedBoxes = useMemo(
    () => allBoxes(form).filter((box) => box.track).map((box) => box.id),
    [form],
  );
  const [sort, setSort] = useState<SortKey>("eta");
  /** The vans database, for the Details sheet on a saved van. */
  const vansDb = useVans();
  const lookupVan = useCallback(
    (written: string) => findVan(written, vansDb.byKey, vansDb.byNumber),
    [vansDb.byKey, vansDb.byNumber],
  );
  /** Whether each saved van's Post DVIC is done, off the dispatch laptop. */
  const dvicCheck = useDvic(nightKey, session.status !== "closed", lookupVan);
  /** Only once he is clocked out: until then the form is where it is said. */
  const dvicMissed = (entry: Entry) =>
    entry.status === "clockedOut" ? missedAt(dvicCheck.viewOf(entry)) : null;
  /**
   * Narrows what is on screen, never what is counted. End Day, the totals and
   * the headline figures all read the full lists; a search is only a way of
   * finding one card without scrolling past forty.
   */
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [noting, setNoting] = useState(false);
  const closeNotes = useCallback(() => setNoting(false), []);
  /** The dashed name whose sheet is open. Opening it writes nothing. */
  const [openRoster, setOpenRoster] = useState<RosterEntry | null>(null);
  const [arriving, setArriving] = useState(false);
  /**
   * The sheet about to open belongs to a driver who has just this second
   * arrived, so it should land on the van number the way pressing Arrived
   * inside the sheet does. Cleared when the sheet closes.
   */
  const [openOnVan, setOpenOnVan] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  /** A tick on the available vans and fuel cards that the server refused. */
  const [fleetError, setFleetError] = useState<string | null>(null);
  /**
   * Folded to begin with.
   *
   * Early in a wave this is the longest list on the screen and every name on it
   * is a driver the closer can do nothing about — he has no time for them and no van
   * to watch the gate for. Open, it pushed the vans that *are* coming in, and
   * the yard, and the clocked-out list, off the bottom of the phone. The count
   * beside the heading is the part he actually reads, and that is still there
   * folded.
   */
  const [deliveringOpen, setDeliveringOpen] = useState(false);
  /**
   * Which of the two figures has been tapped and is showing who it belongs to.
   *
   * Closed by default and closed again on the way out of anything else: it is
   * an answer to a question, not a panel, and it sits over the top of the list
   * the closer works down.
   *
   * One value rather than a flag each, because the two pills sit side by side
   * and two panels open at once would overlap. Tapping one closes the other,
   * which is also how it reads: he is asking about returns *instead of* asking
   * about infractions.
   */
  const [breakdown, setBreakdown] = useState<
    "returns" | "infractions" | "rescues" | "available" | null
  >(null);
  const now = useStationClock();

  const { returning, deliveringEntries, inYard, done } = useMemo(() => {
    /** By wave, the launch order — TRN, C0, W0, W1 … — then each list's own order. */
    const rank = (entry: Entry) => waveRank(waveFor(session, entry.driverId));
    const byWave =
      (then: (a: Entry, b: Entry) => number) => (a: Entry, b: Entry) =>
        rank(a) - rank(b) || then(a, b);
    const compare =
      sort === "name" ? byName : sort === "wave" ? byWave(byEta) : byEta;
    const out = entries.filter((entry) => entry.status === "enroute");

    return {
      /**
       * An ETA is dispatch saying he has turned round and is on his way in.
       * That is the whole difference between these two lists: one is drivers
       * the closer is waiting for, the other is drivers still working, and until now
       * they were one pile called "still out" that told him nothing about which
       * van to expect next.
       */
      returning: out.filter((entry) => entry.eta.trim() !== "").sort(compare),
      // No ETA, so there is nothing to sort them by but their names — which is
      // what byEta falls back to anyway. Merged with the roster names further
      // down, since to the closer those are the same thing.
      deliveringEntries: out.filter((entry) => entry.eta.trim() === "").sort(compare),
      inYard: entries
        .filter((entry) => entry.status === "arrived")
        .sort(compare),
      /**
       * Finished drivers go by when they finished, whichever way the chip is
       * set — except by name, which means by name everywhere.
       *
       * An ETA has stopped meaning anything to a man who is already home. It is
       * the time he clocked out that the closer is looking for down here, because
       * the one he wants is nearly always the one he has just done.
       */
      done: entries
        .filter((entry) => entry.status === "clockedOut")
        .sort(
          sort === "name" ? byName : sort === "wave" ? byWave(byArrival) : byArrival,
        ),
    };
  }, [entries, sort, session]);

  /**
   * Anyone whose night is not finished — out on the road or stood at the van.
   *
   * Names off the roster that were never entered are deliberately not in this.
   * The closer cannot clock out a driver who has no row, so counting them here would
   * hide End Day behind something he has no way of clearing. They get a soft
   * warning on that panel instead, which is the dispatcher's problem to fix.
   */
  const outstanding =
    returning.length + deliveringEntries.length + inYard.length;

  /**
   * On the roster, but dispatch has not heard from him yet.
   *
   * Entries are created as drivers call in, so until then a name exists only on
   * the session roster. Without this the count and the list disagreed — "5/6
   * arrived, 0 still out" is arithmetic the closer cannot act on, because the sixth
   * man was nowhere on his screen.
   */
  const notEntered = useMemo(() => {
    return rosterNotEntered(session.roster, entries);
  }, [session.roster, entries]);

  /**
   * Everyone still out with no time against him, whether he has a row or not.
   *
   * The two halves look identical from where the closer is standing — a driver on
   * tonight's roster that dispatch has not entered is a driver out delivering,
   * exactly like one who has been entered but has not phoned a time in. So they
   * are one list, in one alphabet, rather than a list and a footnote.
   */
  const delivering = useMemo<Delivering[]>(() => {
    const rows: Delivering[] = [
      ...deliveringEntries.map(
        (entry) =>
          ({ kind: "entry", key: entry.id, fullName: entry.fullName, entry }) as const,
      ),
      ...notEntered.map(
        (roster) =>
          ({
            kind: "roster",
            key: `roster:${roster.driverId}`,
            fullName: roster.fullName,
            roster,
          }) as const,
      ),
    ];

    const waveOf = (row: Delivering) =>
      waveRank(
        row.kind === "entry" ? waveFor(session, row.entry.driverId) : row.roster.wave,
      );
    return rows.sort(
      (a, b) =>
        (sort === "wave" ? waveOf(a) - waveOf(b) : 0) ||
        a.fullName.localeCompare(b.fullName),
    );
  }, [deliveringEntries, notEntered, sort, session]);

  // Counts everyone expected tonight, including anyone the closer added who was
  // never on the roster at all.
  const total = Math.max(
    session.totalExpected,
    entries.length + notEntered.length,
  );
  const open = openId ? (allEntries.find((e) => e.id === openId) ?? null) : null;

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  const hit = (fullName: string, van = "") => {
    const haystack = `${fullName} ${van}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  };
  const byEntry = (entry: Entry) => hit(entry.fullName, entry.van);
  const shownReturning = searching ? returning.filter(byEntry) : returning;
  const shownDelivering = searching
    ? delivering.filter((row) =>
        row.kind === "entry"
          ? byEntry(row.entry)
          : hit(row.fullName, openerVanForRoster(openerRows, row.roster)),
      )
    : delivering;
  const shownInYard = searching ? inYard.filter(byEntry) : inYard;
  const shownDone = searching ? done.filter(byEntry) : done;
  const nothingMatches =
    searching &&
    shownReturning.length +
      shownDelivering.length +
      shownInYard.length +
      shownDone.length ===
      0;
  // A folded list would hide the very driver being searched for.
  const deliveringShown = deliveringOpen || searching;

  /** Tonight's two figures. Counted in one place — see lib/totals. */
  const totals = useMemo(() => nightTotals(entries), [entries]);
  /** The same two figures, broken down by who they belong to. */
  const infractionLines = useMemo(
    () => infractionsByDriver(entries),
    [entries],
  );
  const returnsLines = useMemo(() => returnsByDriver(entries), [entries]);
  /** Rescues, split into who helped and who was helped. */
  const rescueLines = useMemo(() => rescuesByDriver(entries), [entries]);
  const rescueTotal = useMemo(() => rescuedPackages(entries), [entries]);
  const anyRescues =
    rescueLines.rescuing.length > 0 || rescueLines.rescued.length > 0;

  /**
   * Each driver's last scorecard, by driverId.
   *
   * The tier is about the person, so it lives on the driver record rather
   * than on tonight's rows, and this one listener is how the sheet reaches
   * it. Empty until it lands — the sheet says "Not set" for a moment rather
   * than waiting on it.
   */
  const { drivers } = useDrivers();
  /** Which week those scorecards are for — shown inside the bubble. */
  const { week: scorecardWeek } = useScorecardWeek();

  /**
   * Today's available vans and fuel cards, as fleet/repairs typed them on the repairs
   * board. Live, so a line he adds mid-evening is here without a refresh, and
   * gone with the rest of the list once the day is ended.
   */
  const available = useAvailable();
  const spareVans = splitFleet(available.items, "van").spare.length;
  const spareCards = splitFleet(available.items, "gasCard").spare.length;
  const scorecards = useMemo(
    () =>
      new Map(
        (drivers ?? []).map((driver) => [driver.id, cardHistory(driver, scorecardWeek)]),
      ),
    [drivers, scorecardWeek],
  );

  /** His name as dispatch has it, and as the opener's sheet does. */
  function namesOf(entry: Entry): string[] {
    const line = session.roster.find((row) => row.driverId === entry.driverId);
    return [entry.fullName, line?.openerName ?? ""].filter(Boolean);
  }

  /** Off the opening itself, or as dispatch pulled it for a code that cannot read one. */
  function dvicOf(entry: Entry): string[] {
    const live = dvicNotes(openerRows, namesOf(entry));
    if (live.length > 0) return live;
    const pulled = session.roster.find((row) => row.driverId === entry.driverId)?.dvic;
    return openerRows.length === 0 && pulled ? [pulled] : [];
  }

  /**
   * A sheet is over the list, so the list is not his screen at the moment.
   *
   * Read from what is actually rendered rather than from `openId`, which can
   * still be pointing at an entry the dispatcher has since removed.
   */
  const busyWithADriver =
    adding || noting !== null || openRoster !== null || open !== null;

  /**
   * A roster name becomes a real driver — but only once the closer has said so.
   *
   * This is the Arrived button on his dashed card's sheet, not the tap that
   * opened it. Tapping the card writes nothing: it is as often a thumb on the
   * wrong line as it is a van, and a tap that silently put a row on the sheet
   * had no way back to being a name on the roster.
   *
   * From here it is the ordinary write Add a driver does. He lands in the yard
   * with his sheet open on the van, which is where the next thing he types is.
   */
  async function addFromRoster(row: RosterEntry) {
    if (arriving) return;
    setArriving(true);
    setAddError(null);
    try {
      const entryId = await addCloserEntry(
        nightKey,
        allEntries,
        {
          driverId: row.driverId,
          fullName: row.fullName,
          roster: row,
          van: openerVanForRoster(openerRows, row),
          // Anything he wrote against this name while it was still dashed comes
          // with him onto the row, so it is on the sheet he is about to open.
          notes: pendingNote(session, row.driverId),
        },
        uid,
      );
      setOpenRoster(null);
      setOpenId(entryId);
      // He is in the yard and the sheet is opening on the van, so the caret
      // starts where the Arrived button leaves it for everybody else.
      setOpenOnVan(true);
    } catch (err) {
      setAddError(
        err instanceof Error ? err.message : "Could not add him to the sheet.",
      );
    } finally {
      setArriving(false);
    }
  }

  /**
   * Clocked out with the opener's note on the sheet, so it has been given. The
   * words stay on this row for the record, and the note stops waiting.
   */
  function giveNotes(entry: Entry) {
    const failed = (err: unknown) => console.warn("Could not finish a driver's note:", err);
    const mine = waitingNote(driverNotes, entry);
    if (!mine || entry.secondTrip) return;
    if (stored.find((row) => row.id === entry.id)?.notes !== entry.notes) {
      saveNote(nightKey, entry.id, entry.notes, uid).catch(failed);
    }
    giveDriverNote(mine.id, nightKey, uid).catch(failed);
  }

  return (
    <div className="space-y-4">
      <div className="sticky top-below-header z-10 -mx-4 border-b border-line bg-canvas/95 px-4 pb-3 pt-1 backdrop-blur-md">
        {/* Inside the sticky block, so "stays at the top" is literal — it does
            not scroll away while he works down the list. Held back entirely
            while a driver is open: this row of the screen is underneath the
            sheet then, so appearing there could only move the page behind a
            box he is typing in, for a banner he cannot see or dismiss. */}
        {session.status === "allReturning" ? (
          <AllReturningBanner
            nightKey={nightKey}
            expected={total}
            hold={busyWithADriver}
          />
        ) : null}

        <div className="flex items-center justify-between gap-3">
          <p className="tnum font-mono text-[26px] font-bold leading-none tracking-tight">
            {done.length}
            <span className="text-ink-faint">/{total}</span>
            <span className="ml-2 font-sans text-[13px] font-semibold tracking-normal text-ink-muted">
              clocked out
            </span>
          </p>

          {/* Both numbers, stacked, while anyone is still on the road. They
              answer different questions — how many vans to watch the gate
              for, and how many are not even heading back yet — and reading
              one without the other tells him half of where the night is.

              A zero stays on screen here, because during a wave "0 returning"
              is a fact worth having: nobody has phoned a time in. Once
              everyone is off the road both lines go, and the yard count takes
              their place rather than leaving a pair of noughts behind. */}
          {returning.length > 0 || delivering.length > 0 ? (
            <div className="text-right leading-tight">
              <p className="text-[12px] font-semibold text-ink">
                {returning.length} returning
              </p>
              <p className="text-[12px] font-semibold text-ink-muted">
                {delivering.length} still delivering
              </p>
            </div>
          ) : inYard.length > 0 ? (
            <p className="text-[12px] font-semibold text-arrived">
              {inYard.length} in the yard
            </p>
          ) : null}
        </div>

        {/* Wraps rather than squeezing. That is two lines: what the
            night has added up to, then the spares with the three buttons
            beside them. */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {/* The night's two figures. They are not about any one driver, which
              is why they are up here and not on a card: at End Day somebody
              always asks how many returns and how many infractions, and until
              now the only way to answer was to add up the sheet by eye.

              Both of them open. The figure and the answer to the question it
              provokes are one control: "seven returns" is what gets asked for
              at End Day, "whose" is what gets asked half a second later, and
              reading it off the sheet meant opening forty of them. */}
          <div className="flex flex-wrap items-start gap-1.5">
            <div className="relative">
              <Total
                label="Returns"
                value={totals.returns}
                oodt={totals.oodt}
                open={breakdown === "returns"}
                onClick={
                  returnsLines.length > 0
                    ? () =>
                        setBreakdown((was) =>
                          was === "returns" ? null : "returns",
                        )
                    : undefined
                }
              />

              {breakdown === "returns" && returnsLines.length > 0 ? (
                /* Plain rather than amber. Returns are a quantity, not a
                   fault, and a second warning-coloured panel would take the
                   colour out of the one beside it that is a warning. */
                <Breakdown
                  lines={returnsLines}
                  types={returnsByType(entries)}
                  tone="plain"
                  onClose={() => setBreakdown(null)}
                />
              ) : null}
            </div>

            <div className="relative">
              <Total
                label="Infractions"
                value={totals.infractions}
                warn
                open={breakdown === "infractions"}
                onClick={
                  infractionLines.length > 0
                    ? () =>
                        setBreakdown((was) =>
                          was === "infractions" ? null : "infractions",
                        )
                    : undefined
                }
              />

              {breakdown === "infractions" && infractionLines.length > 0 ? (
                <Breakdown
                  lines={infractionLines}
                  onClose={() => setBreakdown(null)}
                />
              ) : null}
            </div>

            {/* The third figure, and the same question again: how many
                packages moved on rescues tonight, then whose. Two lists
                behind it rather than one, because a rescue has two sides.
                Hangs leftwards — it is past the middle of the phone, and a
                panel growing right from here would leave it. */}
            <div className="relative">
              <Total
                label="Rescues"
                value={rescueTotal}
                open={breakdown === "rescues"}
                onClick={
                  anyRescues
                    ? () =>
                        setBreakdown((was) =>
                          was === "rescues" ? null : "rescues",
                        )
                    : undefined
                }
              />

              {breakdown === "rescues" && anyRescues ? (
                <Breakdown
                  tone="plain"
                  align="right"
                  groups={[
                    {
                      title: "Rescuing",
                      lines: rescueLines.rescuing,
                      bubble: "good",
                    },
                    {
                      title: "Being rescued",
                      lines: rescueLines.rescued,
                      bubble: "bad",
                    },
                  ]}
                  onClose={() => setBreakdown(null)}
                />
              ) : null}
            </div>
          </div>

          {/* The spares and the buttons stay together, so the buttons are never
              left on a line of their own under the pill. */}
          <div className="flex grow flex-wrap items-center gap-1 sm:gap-1.5">
            {/* The spares — what is left to reach for on a van switch or an
                emergency. A list he can tick rather than a count to read, so
                it opens even when every line is used. */}
            <div className="relative">
              {/* Vans and fuel cards counted apart — "2 V + 1 F" — because
                  a spare card is no help when what broke is a van. */}
              <Total
                label="Available"
                value={spareVans + spareCards}
                display={`${spareVans} V + ${spareCards} F`}
                spoken={`${spareVans} ${spareVans === 1 ? "van" : "vans"} and ${spareCards} fuel ${spareCards === 1 ? "card" : "cards"} available`}
                open={breakdown === "available"}
                onClick={
                  available.items.length > 0
                    ? () =>
                        setBreakdown((was) =>
                          was === "available" ? null : "available",
                        )
                    : undefined
                }
              />

              {breakdown === "available" && available.items.length > 0 ? (
                <AvailableDropdown
                  items={available.items}
                  uid={uid}
                  onError={setFleetError}
                  onClose={() => setBreakdown(null)}
                />
              ) : null}
            </div>

            {/* Both live in the sticky header rather than under the list. A
                van turns up unannounced, something worth writing down about a
                driver occurs to him, the gate code turns out to have changed —
                all at moments when there are still twenty names between the closer and
                the bottom of the screen. */}
            <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={() => setNoting(true)}
                aria-label="Add a note for a driver, a wave or everyone"
                className="flex min-h-11 items-center gap-0.5 whitespace-nowrap rounded-full border border-line-strong bg-surface px-2 text-[12px] font-bold sm:gap-1 sm:px-3 sm:text-[13px] text-ink active:brightness-[0.97]"
              >
                <span aria-hidden="true" className="text-[14px] leading-none max-[374px]:hidden sm:text-[16px]">
                  +
                </span>
                Note
              </button>
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex min-h-11 items-center gap-0.5 whitespace-nowrap rounded-full border border-brand-line bg-brand-soft px-2 text-[12px] font-bold sm:gap-1 sm:px-3 sm:text-[13px] text-brand active:brightness-[0.97]"
              >
                <span aria-hidden="true" className="text-[14px] leading-none max-[374px]:hidden sm:text-[16px]">
                  +
                </span>
                Driver
              </button>
            </div>
          </div>
        </div>

        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken"
          role="progressbar"
          aria-valuenow={done.length}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-label="Drivers arrived"
        >
          <div
            className="h-full rounded-full bg-arrived transition-[width] duration-500"
            style={{ width: `${total ? (done.length / total) * 100 : 0}%` }}
          />
        </div>
      </div>

      {error ? <ErrorNote>Lost the live feed: {error}</ErrorNote> : null}
      {editsError ? (
        <ErrorNote>Could not read HR&rsquo;s time edits: {editsError}</ErrorNote>
      ) : null}
      {notesError ? (
        <ErrorNote>Could not read the opener&rsquo;s notes: {notesError}</ErrorNote>
      ) : null}
      {addError ? <ErrorNote>{addError}</ErrorNote> : null}
      {fleetError ? <ErrorNote>{fleetError}</ErrorNote> : null}

      {/* Above the lists because it is not about anybody on them. It is the
          first thing on the screen under the counts, and it is on every
          driver's sheet as well — this is where he reads it once, that is
          where it is in front of him while he is stood at a van. */}
      {session.broadcastNote ? (
        <BroadcastNote>{session.broadcastNote}</BroadcastNote>
      ) : null}

      {entries.length === 0 && notEntered.length === 0 ? (
        <Empty
          title="Nobody on the sheet yet"
          blurb="Drivers appear here the moment dispatch enters one. Leave this open — it updates on its own."
        />
      ) : null}

      {entries.length > 0 || notEntered.length > 0 ? (
        <>
          <div className="relative">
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
              placeholder="Find a driver or van"
              aria-label="Search drivers"
              autoComplete="off"
              spellCheck={false}
              className="min-h-11 w-full rounded-xl border border-line-strong bg-surface py-2 pl-9 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
            />
            <SearchClear show={query !== ""} onClear={() => setQuery("")} />
          </div>

          {nothingMatches ? (
            <p className="px-1 text-[14px] text-ink-muted" aria-live="polite">
              Nobody matches &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Returning · {shownReturning.length}
            </h2>
            <Segmented
              ariaLabel="Sort drivers"
              tone="brand"
              size="compact"
              className="shrink-0"
              value={sort}
              onChange={setSort}
              options={SORTS}
            />
          </div>

          {shownReturning.length > 0 ? (
            <ul className="space-y-2">
              {shownReturning.map((entry) => (
                <li key={entry.id}>
                  <WaitingCard
                    entry={entry}
                    wave={waveFor(session, entry.driverId)}
                    waveNote={waveNoteFor(session, waveFor(session, entry.driverId))}
                    late={minutesLate(entry.eta, now)}
                    timeEdit={openEditText(edits, entry.driverId)}
                    onOpen={() => setOpenId(entry.id)}
                  />
                </li>
              ))}
            </ul>
          ) : searching ? null : delivering.length > 0 ? (
            /* Not the green strip: there are drivers out there, they just have
               not phoned a time in yet. Saying everyone is in would be wrong. */
            <p className="text-[13px] leading-relaxed text-ink-faint">
              Nobody has given dispatch a time yet.
            </p>
          ) : (
            <p className="rounded-xl border border-arrived-line bg-arrived-soft px-4 py-3.5 text-[14px] font-semibold text-arrived">
              {notEntered.length > 0
                ? "Everyone dispatch has entered is in."
                : "Everyone on the sheet is in."}
            </p>
          )}

          {/* Underneath, because they are further away. A driver with no time
              against him is one the closer can do nothing about yet — he is still
              on the road, and the van he should be watching for is in the list
              above this one. */}
          {shownDelivering.length > 0 ? (
            <section className="space-y-2 pt-2">
              {/* Foldable, because early on it is the longest list on the
                  screen and every name on it is a driver the closer can do nothing
                  about. Folded, the count is still there — he has not lost the
                  number, only the twenty rows between it and the vans that are
                  actually coming in. */}
              <button
                type="button"
                onClick={() => setDeliveringOpen(!deliveringOpen)}
                aria-expanded={deliveringShown}
                aria-controls="still-delivering"
                className="flex min-h-11 w-full items-center gap-1.5 text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
              >
                <Caret open={deliveringShown} />
                Still delivering · {shownDelivering.length}
                <span className="sr-only">
                  {deliveringShown ? "(tap to hide)" : "(tap to show)"}
                </span>
              </button>

              {deliveringShown ? (
                <div id="still-delivering" className="space-y-2">
                  <ul className="space-y-2">
                    {shownDelivering.map((row) =>
                      row.kind === "entry" ? (
                        <li key={row.key}>
                          <WaitingCard
                            entry={row.entry}
                            wave={waveFor(session, row.entry.driverId)}
                            waveNote={waveNoteFor(session, waveFor(session, row.entry.driverId))}
                            late={null}
                            timeEdit={openEditText(edits, row.entry.driverId)}
                            onOpen={() => setOpenId(row.entry.id)}
                          />
                        </li>
                      ) : (
                        <li key={row.key}>
                          <RosterCard
                            row={row.roster}
                            note={pendingNote(session, row.roster.driverId)}
                            waveNote={waveNoteFor(session, row.roster.wave)}
                            timeEdit={openEditText(edits, row.roster.driverId)}
                            van={openerVanForRoster(openerRows, row.roster)}
                            onOpen={() => {
                              setAddError(null);
                              setOpenRoster(row.roster);
                            }}
                          />
                        </li>
                      ),
                    )}
                  </ul>
                  {notEntered.length > 0 ? (
                    <p className="text-[12px] leading-relaxed text-ink-faint">
                      The dashed ones are on tonight&rsquo;s roster but dispatch
                      hasn&rsquo;t entered them. Tap one when the van pulls in
                      to open the form.
                    </p>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Between the two lists because that is where these drivers are:
              off the road, not yet finished with. */}
          {shownInYard.length > 0 ? (
            <section className="space-y-2 pt-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-arrived">
                In the yard · {shownInYard.length}
              </h2>
              <ul className="space-y-2">
                {shownInYard.map((entry) => (
                  <li key={entry.id}>
                    <YardCard
                      entry={entry}
                      wave={waveFor(session, entry.driverId)}
                      waveNote={waveNoteFor(session, waveFor(session, entry.driverId))}
                      timeEdit={openEditText(edits, entry.driverId)}
                      onOpen={() => setOpenId(entry.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {shownDone.length > 0 ? (
            <section className="space-y-2 pt-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                Clocked out · {shownDone.length}
              </h2>
              <ul className="space-y-1.5">
                {shownDone.map((entry) => (
                  <li key={entry.id}>
                    <DoneCard
                      entry={entry}
                      dvicMissed={dvicMissed(entry)}
                      damageLeft={dvicCheck.damageLeft(entry)}
                      wave={waveFor(session, entry.driverId)}
                      timeEdit={openEditText(edits, entry.driverId)}
                      onOpen={() => setOpenId(entry.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}

      {/* The last thing on the screen that is information rather than a
          decision. End Day is underneath it on purpose: this is what he reads
          before he presses that. */}
      <Summary nightKey={nightKey} entries={entries} uid={uid} dvicMissed={dvicMissed} />

      <EndDay
        nightKey={nightKey}
        session={session}
        entries={entries}
        outstanding={outstanding}
        pending={notEntered.length}
        uid={uid}
      />

      <p className="pt-1 text-center">
        <Link
          href="/closer/archive"
          className="inline-flex min-h-11 items-center px-4 text-[13px] font-semibold text-ink-muted"
        >
          Past nights
        </Link>
      </p>

      {adding ? (
        <AddDriverSheet
          nightKey={nightKey}
          session={session}
          entries={entries}
          allEntries={allEntries}
          uid={uid}
          vanFor={(fullName, fallback) =>
            openerVanFor(openerRows, fullName, fallback)
          }
          onAdded={(entryId) => {
            setAdding(false);
            // He is already in the yard, so this opens straight onto the van —
            // the number and the checks are the next thing, and the clock-out
            // is at the bottom where it is for everyone else.
            setOpenId(entryId);
            setOpenOnVan(true);
          }}
          onClose={() => setAdding(false)}
        />
      ) : null}

      {noting ? (
        <NoteSheet
          nightKey={nightKey}
          session={session}
          entries={entries}
          uid={uid}
          driverNotes={driverNotes}
          onClose={closeNotes}
        />
      ) : null}

      {openRoster ? (
        <RosterSheet
          row={openRoster}
          note={pendingNote(session, openRoster.driverId)}
          timeEdits={editsForCloser(edits, openRoster.driverId)}
          onSubmitted={(edit, submitted) => {
            setAddError(null);
            setTimeEditSubmitted(edit.id, submitted, "closer", nightKey, uid).catch(
              () => setAddError("The time edit did not save."),
            );
          }}
          broadcast={session.broadcastNote}
          waveNote={waveNoteFor(session, openRoster.wave)}
          busy={arriving}
          error={addError}
          onArrived={() => void addFromRoster(openRoster)}
          onClose={() => setOpenRoster(null)}
        />
      ) : null}

      {open ? (
        <ArrivalSheet
          /* Keyed by driver: the van number and issues are local drafts, and a
             different driver has to start from his own, not the last one's. */
          key={open.id}
          nightKey={nightKey}
          entry={open}
          timeEdits={editsForCloser(edits, open.driverId)}
          postDvicMissed={session.roster.some(
            (row) => row.driverId === open.driverId && row.postDvicMissed,
          )}
          form={form}
          broadcast={session.broadcastNote}
          wave={waveFor(session, open.driverId)}
          waveNote={waveNoteFor(session, waveFor(session, open.driverId))}
          scorecards={scorecards.get(open.driverId) ?? []}
          dvic={dvicOf(open)}
          names={namesOf(open)}
          hiddenBoxes={hiddenTonight(hiddenBoxes, open.driverId, trackedBoxes, nightKey)}
          /* The clock itself, not a lateness worked out from it. The sheet
             needs to compare the ETA against a different moment in each state —
             now while he is on the road or stood at the van, the stamp once he
             is clocked out — and only the sheet knows which state it is in. */
          now={now}
          uid={uid}
          openOnVan={openOnVan}
          lookupVan={lookupVan}
          postDvic={dvicCheck}
          /* Found, finished with: the next driver is somebody else, so the
             whole list comes back. Closing the sheet without clocking him out
             leaves the search alone. */
          onClockedOut={() => {
            setQuery("");
            giveNotes(open);
          }}
          onClose={() => {
            setOpenId(null);
            setOpenOnVan(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * One of the night's running totals.
 *
 * Label and figure on one line, because that is how it gets read out — "seven
 * returns" — and because two of these have to sit side by side across the
 * middle of a phone. Amber only once an infraction actually exists: a warning
 * colour on a nought is a warning about nothing, and it stops meaning anything
 * by the third night.
 *
 * A span until it is given something to do, and a real button the moment it is.
 * A figure that opens something has to look like it does — the caret is the
 * only thing on this row saying there is more behind it — and a figure with
 * nothing behind it must not be pressable at all, or the closer taps a nought and
 * learns the control does nothing.
 */
function Total({
  label,
  value,
  display,
  spoken,
  oodt = 0,
  warn = false,
  onClick,
  open = false,
}: {
  label: string;
  value: number;
  /** What the pill shows, when it is not simply the number. */
  display?: string;
  /** What a screen reader hears, when it is not "<value> <label>". */
  spoken?: string;
  /** Of the returns, how many were out of delivery time: "40/10". */
  oodt?: number;
  warn?: boolean;
  /** Omitted when there is nothing to break down. */
  onClick?: () => void;
  open?: boolean;
}) {
  const loud = warn && value > 0;
  const tone = loud
    ? "border-warn-line bg-warn-soft text-warn"
    : "border-line bg-surface text-ink-muted";

  const inside = (
    <>
      {/* Stacked, not side by side. "Infractions" beside its figure made a pill
          114px wide, and two of those plus the two buttons ran off the right of
          a 390px phone. Over the top it costs the width of the word alone. */}
      <span className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-[0.06em]">
        {label}
        {onClick ? <Caret open={open} /> : null}
      </span>
      <span
        className={`tnum mt-1 font-mono text-[17px] font-bold ${
          loud ? "text-warn" : "text-ink"
        }`}
      >
        {display ?? value}
        {oodt > 0 ? (
          <>
            <span className="text-ink-faint">/</span>
            <span className="text-warn">{oodt}</span>
          </>
        ) : null}
      </span>
    </>
  );

  if (!onClick) {
    return (
      <span
        className={`flex flex-col items-center rounded-lg border px-2.5 py-1 leading-none ${tone}`}
      >
        {inside}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-label={`${spoken ?? `${value} ${label.toLowerCase()}${oodt > 0 ? `, ${oodt} OODT` : ""}`} — ${open ? "hide" : "show"} who`}
      className={`flex flex-col items-center rounded-lg border px-2.5 py-1 leading-none transition-colors active:brightness-[0.97] ${tone} ${
        open ? (loud ? "ring-2 ring-warn/25" : "ring-2 ring-ink/10") : ""
      }`}
    >
      {inside}
    </button>
  );
}

/** Points down when the list is showing, right when it is folded away. */
function Caret({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`size-3 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
      aria-hidden="true"
    >
      <path d="M9 5l7 7-7 7" />
    </svg>
  );
}

export function Empty({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-12 text-center">
      <p className="text-[15px] font-semibold text-ink-muted">{title}</p>
      <p className="mx-auto mt-1.5 max-w-xs text-[13px] leading-relaxed text-ink-faint">
        {blurb}
      </p>
    </div>
  );
}
