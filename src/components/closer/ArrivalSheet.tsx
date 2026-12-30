"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ClockPickerDialog,
  ClockWheels,
  clockFrom24,
  clockTo24,
  clockToInputValue,
  type ClockValue,
} from "@/components/closer/ClockPicker";
import { Button } from "@/components/ui/Button";
import { CheckBar, CheckCycle, type Check } from "@/components/ui/Checks";
import { ErrorNote } from "@/components/ui/Field";
import { FlagTag } from "@/components/ui/FlagToggle";
import { Fold } from "@/components/ui/Fold";
import { ScorecardBubble } from "@/components/ui/Scorecard";
import { None, Performance, Rescues, Tinted } from "@/components/closer/DispatchFacts";
import { flagsOn } from "@/components/closer/DriverCard";
import { DvicDamage } from "@/components/closer/DvicDamage";
import { DvicStrip } from "@/components/closer/DvicStrip";
import { PendingRepairs } from "@/components/closer/PendingRepairs";
import { RowRecord, ScorecardRecord } from "@/components/closer/RowRecord";
import type { RecordOf } from "@/components/closer/DayFact";
import { TrackRecordSheet } from "@/components/closer/TrackRecordSheet";
import type { DvicCheck } from "@/lib/db/dvic";
import {
  assumeBoxes,
  clockOut,
  correctClockOut,
  reopenEntry,
  saveYard,
  type YardFields,
} from "@/lib/db/closer";
import {
  METRICS,
  stationInstant,
  stationTimeInputValue,
  stationTimeLabel,
} from "@/lib/constants";
import {
  etaMinutes,
  etaOffset,
  nightMinutes,
  nightMinutesToInputValue,
  offsetLabel,
  stationNowMinutes,
} from "@/lib/eta";
import { DispatchReminder } from "@/components/closer/DispatchReminder";
import { TimeEditList } from "@/components/closer/TimeEditList";
import { boxPatch, boxValue, type FormBox, type FormLayout } from "@/lib/formBoxes";
import { boxSpan } from "@/components/ui/boxSpan";
import type { WeekCard } from "@/lib/scorecards";
import { addSentence, dropSentence, withNotes, type VanFlags } from "@/lib/vanIssues";
import { vanDigits } from "@/lib/vans";
import { setTimeEditSubmitted } from "@/lib/db/timeEdits";
import type { Entry, TimeEdit, VanRecord } from "@/lib/types";
import { VanDetailsSheet } from "@/components/closer/VanDetailsSheet";
import { lockScroll } from "@/lib/scrollLock";

/**
 * The sheet behind a card — one driver's whole record.
 *
 * Ordered the way the conversation goes. What dispatch already knows is at the
 * top, because the closer reads it before he says a word: three returns and an
 * infraction is a different hello. Then the arrival, then the van in front of
 * him, then the clock-out at the bottom, which is the last thing that happens
 * and the thing that finishes the record.
 */
export function ArrivalSheet({
  nightKey,
  entry,
  timeEdits,
  postDvicMissed,
  form,
  broadcast,
  wave,
  waveNote,
  scorecards,
  dvic,
  names,
  hiddenBoxes,
  now,
  uid,
  openOnVan = false,
  lookupVan,
  postDvic,
  onClockedOut,
  onClose,
}: {
  /** The van's record in the vans database, for Details — null when it is not there. */
  lookupVan: (written: string) => VanRecord | null;
  /** Whether the van he saves had its Post DVIC tonight. */
  postDvic: DvicCheck;
  nightKey: string;
  /** Read live from the snapshot, so a correction on the laptop lands here. */
  entry: Entry;
  /**
   * HR's edits to his hours: still to submit, or submitted here tonight.
   *
   * Passed in rather than read off the entry, because they were never put on
   * one: they are about the driver, so a second trip carries the same ones and
   * a row removed in error does not take them away. See lib/timeEdits.
   */
  timeEdits: readonly TimeEdit[];
  /** Off tonight's roster: he did not do his post-trip DVIC last night. */
  postDvicMissed: boolean;
  /** Every box on the form, as the settings screen has them now. */
  form: FormLayout;
  /**
   * The one line the whole yard is being told tonight, or "".
   *
   * Passed in rather than read off the entry, for the same reason as the time
   * edit above: it was never written onto a row. It is a fact about the night,
   * so it lives on the night — see lib/types. Here as well as at the top of the
   * board because this sheet is the ninety seconds the closer is stood at a van with
   * a driver in front of him, which is when he has to remember to say it.
   */
  broadcast: string;
  /** His wave tonight, and what it is being told, or "". */
  wave: string | null;
  waveNote: string;
  /**
   * His scorecards, newest first, off the driver record. The first is his last.
   *
   * Passed in for the same reason again: it is about the person, not tonight's
   * row, so it lives on the driver and is looked up by the board.
   */
  scorecards: readonly WeekCard[];
  /** What the opening said about his DVIC this morning. */
  dvic: readonly string[];
  /** Every way his name is written, for finding him on past openings. */
  names: readonly string[];
  /** Trackable boxes he has had seven shifts running, off the form this week. */
  hiddenBoxes: readonly string[];
  /** Where we are on tonight's timeline, or null before the client hydrates. */
  now: number | null;
  uid: string;
  /**
   * He arrived on the tap that opened this, rather than on a press inside it.
   *
   * Add a driver and the Arrived button on a dashed name both put the driver in
   * the yard and then open this sheet, so the caret belongs in the van number
   * exactly as it would if he had pressed Arrived in here.
   */
  openOnVan?: boolean;
  /** He was just clocked out from here — not merely looked at. */
  onClockedOut: () => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingTime, setEditingTime] = useState(false);
  const [draft, setDraft] = useState("");
  /**
   * The custom clock-out wheel is open over this sheet.
   *
   * Separate from `editingTime`, which is the correction made afterwards on a
   * driver who is already clocked out. This one happens instead of the stamp,
   * with the driver still stood at the van — the closer wants him out at ten past
   * eleven when it is ten past midnight, because that is when the handover
   * actually finished and he only got to the phone now.
   */
  const [pickingClockOut, setPickingClockOut] = useState(false);
  const [showingRecord, setShowingRecord] = useState(false);
  const closeRecord = useCallback(() => setShowingRecord(false), []);
  /**
   * How many times Clock out was pressed on a van nobody saved. Each press
   * turns the van box red and brings it back on screen; the count is what
   * lets a second press scroll to it again.
   */
  const [vanNags, setVanNags] = useState(0);

  /**
   * The latest way out, without the effect below having to watch for it.
   *
   * The caller writes `onClose={() => setOpenId(null)}` inline, so it is a new
   * function on every render of the board — and the board re-renders every time
   * a snapshot lands, which during a handover is constantly. See below for why
   * that mattered.
   */
  const closer = useRef(onClose);
  useEffect(() => {
    closer.current = onClose;
  });

  /**
   * Once, when the sheet opens. Emphatically once.
   *
   * This used to list `onClose` as a dependency, which looked harmless and was
   * not: a new function identity every render meant this ran again on every
   * render, and `panel.focus()` took the caret out of whatever the closer was typing
   * in and closed his keyboard. In the yard that is the van number — he presses
   * Arrived, the caret lands in the box, Firestore echoes the write back a
   * moment later, the board re-renders, and the keyboard he was about to type
   * into drops. It looked like the phone had lost the tap.
   *
   * The handler reads through a ref instead, so Escape still calls whatever the
   * current one is while this effect never has a reason to run twice.
   */
  useEffect(() => {
    // Unless the van number already has the caret: it puts it there itself
    // when the sheet opens on a row just made, and taking it back to the panel
    // would leave the closer typing into nothing.
    if (!panel.current?.contains(document.activeElement)) {
      panel.current?.focus();
    }

    const onKeyDown = (event: KeyboardEvent) => {
      // Taken already by a sheet over this one — the van's Details.
      if (event.key === "Escape" && !event.defaultPrevented) closer.current();
    };
    window.addEventListener("keydown", onKeyDown);

    // Stop the list behind the sheet from scrolling under his thumb.
    const unlockScroll = lockScroll();

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlockScroll();
    };
  }, []);

  /**
   * Every write on this screen, fired and not waited on.
   *
   * Firestore applies the change to the device before it goes anywhere, so the
   * screen has already moved by the time this returns — and out in the yard on
   * one bar, awaiting the server would leave him holding a spinner over a van
   * that is already recorded. A write the rules turn down comes back through
   * the listener as the card returning to where it was, which is the honest
   * signal and the only one that survives the sheet being closed.
   */
  const write = useCallback((action: Promise<void>, whenItFails: string) => {
    setError(null);
    action.catch((err: unknown) => {
      setError(describeWriteError(err, whenItFails));
    });
  }, []);

  const writeYard = useCallback(
    (fields: YardFields) => {
      write(
        saveYard(nightKey, entry.id, fields, uid),
        "The van details did not save.",
      );
    },
    [write, nightKey, entry.id, uid],
  );

  const done = entry.status === "clockedOut";
  /**
   * The handover is open: one form, top to bottom — what dispatch knows, the
   * van, then the clock-out. There is no Arrived step any more; a driver goes
   * straight from on the road to clocked out, whatever the record said before.
   */
  const handover = !done;
  const stamped = entry.clockOut;

  /**
   * How he did against the time he gave, as a signed number of minutes.
   *
   * Measured against whatever the honest moment is. On the road and stood at
   * the van that is the clock, and it ticks — he is still accruing. Once the
   * handover is over it is the stamp, and it stops: a sheet reopened an hour
   * later must read what happened, not keep counting on a man who went home.
   *
   * A clock-out relayed over the phone has no stamp behind it, so there is
   * nothing to measure and this is null. Inventing one from the typed string
   * would be putting a figure on hearsay.
   */
  const offset = etaOffset(
    entry.eta,
    stamped ? stationNowMinutes(stamped.toDate()) : done ? null : now,
  );

  /** His ETA on tonight's timeline, or null when it cannot be read. */
  const due = etaMinutes(entry.eta);

  function startEditing() {
    setDraft(
      stamped
        ? stationTimeInputValue(stamped.toDate())
        : stationTimeInputValue(new Date()),
    );
    setEditingTime(true);
  }

  function saveTime() {
    const [hours, minutes] = draft.split(":").map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) {
      setError("That time did not read as a time.");
      return;
    }
    write(
      correctClockOut(
        nightKey,
        entry.id,
        stationInstant(nightKey, hours, minutes),
        uid,
      ),
      "That time did not save.",
    );
    setEditingTime(false);
  }

  /**
   * The van has to be saved as matching the DA's pouch before he goes.
   *
   * The opener's van arrives on its own, and a number nobody looked at is how
   * the wrong van ends up on the sheet. A trainer has no van of his own, and a
   * second trip has no Clock out button, so neither is asked.
   */
  const vanUnconfirmed =
    !entry.isTrainer &&
    !entry.secondTrip &&
    (entry.van.trim() === "" || entry.vanConfirmed !== entry.van.trim());

  /** Stops a clock-out on an unsaved van, and says so at the van. */
  function vanBlocks() {
    if (!vanUnconfirmed) return false;
    setVanNags((count) => count + 1);
    return true;
  }

  /** What was left off his form counts as a yes, unless somebody answered it. */
  function assumeHidden() {
    const unanswered = hiddenBoxes.filter((id) => boxValue(entry, id) === null);
    if (unanswered.length === 0) return;
    write(
      assumeBoxes(nightKey, entry.id, unanswered, uid),
      "The boxes counted as yes did not save.",
    );
  }

  /** The clock-out, and the way out. He is finished with this driver. */
  function finish() {
    if (vanBlocks()) return;
    assumeHidden();
    write(clockOut(nightKey, entry.id, uid), "The clock-out did not save.");
    onClockedOut();
    onClose();
  }

  /**
   * Clocked out at a time the closer chose rather than at this moment.
   *
   * Goes through correctClockOut rather than clockOut, because that is exactly
   * what this is: a real instant on tonight's clock, built by stationInstant so
   * a time picked after midnight lands on the night that started the evening
   * before. The ordinary button's serverTimestamp is the honest thing when the
   * handover is finishing now, and the wrong thing when it finished an hour ago.
   *
   * Same ending as the blue button either way — the record is closed and he is
   * back on the list, because he is finished with this driver.
   */
  function finishAt(value: ClockValue) {
    const { hours, minutes } = clockTo24(value);
    assumeHidden();
    write(
      correctClockOut(
        nightKey,
        entry.id,
        stationInstant(nightKey, hours, minutes),
        uid,
      ),
      "That clock-out did not save.",
    );
    setPickingClockOut(false);
    onClockedOut();
    onClose();
  }

  return (
    <>
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/45"
      />

      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={entry.fullName}
        tabIndex={-1}
        /* This element is the sheet's scrollport, and the van panel has to be
           able to find it to put itself at the top — see VanPanel. Marked
           rather than walked up to, so wrapping a div round the content later
           cannot silently break the jump. */
        data-sheet-scroll=""
        className="animate-sheet absolute inset-x-0 bottom-0 max-h-[88dvh] overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-safe outline-none"
      >
        <div className="mx-auto max-w-lg px-4 pb-6 pt-2.5">
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 rounded-full bg-line-strong"
          />

          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[22px] font-bold leading-tight tracking-tight">
                {entry.fullName}
              </h2>
              {/* The ETA used to live here. It is down by the clock-out now,
                  where it is the number he is about to compare against. */}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {/* First, and not a flag: it says which of this driver's two
                    rows he is looking at, which decides whether anything else
                    on the sheet is the one he meant to open. */}
                {entry.secondTrip ? (
                  <span className="rounded-full border border-brand-line bg-brand-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
                    2nd trip
                  </span>
                ) : null}
                {flagsOn(entry).map((flag) => (
                  <FlagTag key={flag} flag={flag} />
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint active:bg-sunken"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                className="size-5"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          {postDvicMissed ? <DispatchReminder /> : null}

          {/* First, because it is what he reads before he opens his mouth.
              The note, HR's time edit and the broadcast used to be three
              strips above this; they are the last three rows of it now, in
              the order the closer asked for, so the whole picture is one list. */}
          <FromDispatch
            entry={entry}
            nightKey={nightKey}
            names={names}
            scorecards={scorecards}
            dvic={dvic}
            onOpen={() => setShowingRecord(true)}
            timeEdits={timeEdits}
            onSubmitted={(edit, submitted) =>
              write(
                setTimeEditSubmitted(edit.id, submitted, "closer", nightKey, uid),
                "The time edit did not save.",
              )
            }
            broadcast={broadcast}
            wave={wave}
            waveNote={waveNote}
          />

          {entry.secondTrip || done ? (
          <div className="mt-6 space-y-3">
            {/* For a driver already finished the ETA sits over the stamped
                time beneath it. While the handover is open it lives down by
                the Clock out instead — see below. */}
            {entry.eta && done ? (
              <EtaPanel eta={entry.eta} offset={offset} />
            ) : null}

            {entry.secondTrip ? (
              /* His second turn of the night. There is no Arrived to press —
                 by the time the closer is filling this in the trip is already over
                 — so the whole state block collapses to the one thing that is
                 still missing, which is what time it was. */
              <TripTimePanel
                entry={entry}
                editing={editingTime}
                draft={draft}
                onDraft={setDraft}
                onStartEditing={startEditing}
                onCancelEditing={() => setEditingTime(false)}
                onSaveTime={saveTime}
              />
            ) : done ? (
              <ClockedOutPanel
                entry={entry}
                editing={editingTime}
                draft={draft}
                onDraft={setDraft}
                onStartEditing={startEditing}
                onCancelEditing={() => setEditingTime(false)}
                onSaveTime={saveTime}
                onStamp={() =>
                  write(
                    clockOut(nightKey, entry.id, uid),
                    "The clock-out did not save.",
                  )
                }
                onReopen={() =>
                  write(
                    reopenEntry(nightKey, entry.id, uid),
                    "That did not go through.",
                  )
                }
              />
            ) : null}
          </div>
          ) : null}

          {/* Straight under what dispatch knows: one form, no Arrived step. */}
          <VanPanel
              entry={entry}
              form={form}
              hiddenBoxes={hiddenBoxes}
              lookupVan={lookupVan}
              postDvic={postDvic}
              onSave={writeYard}
              /* Only for a row just made from the roster or Add driver.
                 Opening an existing driver must not throw a keyboard over the
                 record the closer came to read. */
              focusVan={openOnVan}
              nags={vanUnconfirmed ? vanNags : 0}
              onConfirmed={() => setVanNags(0)}
            />

          <div className="mt-6 space-y-3">
            {/* Directly above the button that stamps the real time, and set in
                the same figures at the same size, because the only thing this
                number is for now is being read against that one. */}
            {entry.eta && handover && !entry.secondTrip ? (
              <EtaPanel eta={entry.eta} offset={offset} />
            ) : null}

            {handover && !entry.secondTrip ? (
              <>
                {/* Two ways to finish, and they are not equals. The blue one is
                    every handover — the driver is stood here, the time is now,
                    and it is one press with a thumb. It keeps the weight and
                    most of the width it always had.

                    The green one is the exception: the handover finished a
                    while ago and the closer is only getting to his phone about it
                    now, or the driver is owed a time he did not sit and wait
                    for. Narrow and quiet, so it is there when it is wanted and
                    never in the way of the press that happens forty times a
                    night. */}
                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={finish}
                    className="min-h-16 flex-1 text-[17px]"
                  >
                    Clock out
                    <ArrowRight />
                  </Button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!vanBlocks()) setPickingClockOut(true);
                    }}
                    aria-label={`Clock ${entry.fullName} out at a time you pick`}
                    className="flex min-h-16 w-[94px] shrink-0 flex-col items-center justify-center gap-1 rounded-lg border border-arrived-line bg-arrived-soft text-arrived transition-colors active:brightness-[0.97]"
                  >
                    <ClockFace />
                    <span className="text-[12px] font-bold leading-none">
                      Custom
                    </span>
                  </button>
                </div>
                <p className="text-center text-[12px] leading-snug text-ink-faint">
                  Blue stamps the time now.{" "}
                  <span className="font-semibold text-arrived">Custom</span>{" "}
                  clocks him out at a time you pick.
                </p>
              </>
            ) : (
              <Button
                variant={done ? "primary" : "secondary"}
                size="lg"
                onClick={onClose}
                className="min-h-14 w-full text-[16px]"
              >
                {done ? "Done" : "Close"}
                {done ? <ArrowRight /> : null}
              </Button>
            )}
          </div>

          {/* Pinned to the bottom of the sheet rather than tucked under the
              header. The writes that fail are the checks and the van number,
              and by the time he is tapping those the top of the sheet is well
              off the screen — an explanation up there is an explanation he
              never sees. */}
          {error ? (
            <div className="sticky bottom-2 z-10 mt-4">
              <ErrorNote>{error}</ErrorNote>
            </div>
          ) : null}
        </div>
      </div>
    </div>

    {showingRecord ? (
      <TrackRecordSheet
        nightKey={nightKey}
        driverId={entry.driverId}
        fullName={entry.fullName}
        names={names}
        scorecards={scorecards}
        onClose={closeRecord}
      />
    ) : null}

    {/* Over the sheet rather than inside it. Opening it must not move the
        record underneath, because the blue button the closer might press instead is
        part of that record's layout. */}
    {pickingClockOut ? (
      <ClockPickerDialog
        title={`Clock out ${entry.fullName}`}
        blurb="Set the time the handover actually finished."
        /* Starts at his ETA. A custom clock-out is nearly always a driver
           who came in around the time he gave and is being put through
           later, so that is the closest place to begin spinning from. No
           readable ETA, and it starts at now. */
        initial={clockFrom24(
          due !== null
            ? nightMinutesToInputValue(due)
            : stationTimeInputValue(new Date()),
        )}
        /* The ETA with the same early/late bubble as the sheet, measured
           against the time on the wheels rather than the clock — it is
           the clock-out being chosen, so that is the honest reference. */
        summary={
          due !== null
            ? (value) => {
                const { hours, minutes } = clockTo24(value);
                return (
                  <EtaPanel
                    eta={entry.eta}
                    offset={etaOffset(entry.eta, nightMinutes(hours, minutes))}
                  />
                );
              }
            : undefined
        }
        confirmLabel="Clock out"
        onConfirm={finishAt}
        onClose={() => setPickingClockOut(false)}
      />
    ) : null}
    </>
  );
}

/**
 * What to say when a write comes back refused.
 *
 * Worth the special case because of how this one fails. The write lands on the
 * device first, so the control moves — a check goes green, a van number
 * appears — and only then does the server turn it down and Firestore roll it
 * back. From where the closer is standing that is not an error, it is a button that
 * un-presses itself, and no amount of it being technically correct makes that
 * readable.
 *
 * It happens because the rules are the one part of this app that does not ship
 * with the deploy: publish a version of the phone that knows six checks against
 * a rule file that knows three and every tap on the new ones bounces. So the
 * message names that, rather than repeating Firestore's "Missing or
 * insufficient permissions" at someone holding a phone in a dark yard.
 */
function describeWriteError(error: unknown, fallback: string): string {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code: unknown }).code)
      : "";

  if (code === "permission-denied") {
    return "The station's security rules turned that down, so it has snapped back. They need publishing again in the Firebase console — nothing is wrong with this phone.";
  }

  return error instanceof Error ? error.message : fallback;
}

/**
 * What he said on the phone, sitting against what actually happened.
 *
 * On one line, label and figure together, because that is how it gets said out
 * loud — "ETA five twenty-five" — and because the two numbers this is here to
 * be read against are each one line high. Same typeface and same size as the
 * clock-out beneath it, so the pair reads as one comparison rather than as a
 * heading and a number.
 *
 * It is never far from that clock-out now. Whichever control is the clock for
 * this driver's state — Arrived, Clock out, or the stamped time itself — this
 * renders directly against it, which is the whole reason to show it at all:
 * eleven minutes late is a different handover to bang on time.
 *
 * The figure beside it is signed, and the sign is doing the reading: green and
 * a `+` is minutes early, red and a `-` is minutes late. It used to say "14m
 * late" and say nothing at all about a driver who came in ahead of himself,
 * which is half the sheet and the better half — the number the closer wants at the
 * top of a shift review is the one he can say out loud either way round.
 */
function EtaPanel({ eta, offset }: { eta: string; offset: number | null }) {
  return (
    <div className="flex flex-wrap items-baseline justify-center gap-x-2.5 gap-y-1 rounded-xl border border-line bg-sunken px-4 py-3">
      <span className="text-[15px] font-bold uppercase tracking-[0.08em] text-ink-faint">
        ETA:
      </span>
      <span className="tnum font-mono text-[30px] font-bold leading-none tracking-tight text-ink">
        {eta}
      </span>
      {offset !== null ? (
        <span
          className={`tnum rounded-full border px-2.5 py-0.5 text-[13px] font-bold ${
            offset > 0
              ? "border-arrived-line bg-arrived-soft text-arrived"
              : offset < 0
                ? "border-overdue-line bg-overdue-soft text-overdue"
                : "border-line-strong bg-surface text-ink-muted"
          }`}
        >
          {offsetLabel(offset)}
        </span>
      ) : null}
    </div>
  );
}

/** The face on the Custom button. A clock, because that is what it opens. */
function ClockFace() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

/** Excel's save button. The label for it is on the button itself. */
function FloppyDisk() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-8"
      aria-hidden="true"
    >
      <path d="M5 3h11l5 5v11a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2z" />
      <path d="M7 3v5h8V3M7 21v-8h10v8" />
    </svg>
  );
}

function ArrowRight() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5"
      aria-hidden="true"
    >
      <path d="M5 12h13M13 6l6 6-6 6" />
    </svg>
  );
}

/**
 * What the closer fills in at the van.
 *
 * Nothing here has a Save button. A field writes itself the moment he is done
 * with it — Enter, a tap elsewhere, or leaving the sheet — so there is no state
 * in which what is on the screen is not on its way to the database, and nothing
 * commits while he is still mid-number.
 */
function VanPanel({
  entry,
  form,
  hiddenBoxes,
  lookupVan,
  postDvic,
  onSave,
  focusVan,
  nags,
  onConfirmed,
}: {
  entry: Entry;
  form: FormLayout;
  hiddenBoxes: readonly string[];
  lookupVan: (written: string) => VanRecord | null;
  postDvic: DvicCheck;
  onSave: (fields: YardFields) => void;
  /** Put the caret in the van number as this panel appears. See `arrive`. */
  focusVan: boolean;
  /**
   * Clock out was pressed this many times on an unsaved van — 0 once it is
   * saved. Above 0 the box goes red, and each new press scrolls back to it.
   */
  nags: number;
  /** Save went in: the red is over until the next unsaved Clock out. */
  onConfirmed: () => void;
}) {
  /**
   * A van he types himself is his own word for it, so it is saved as checked:
   * black, and nothing more to press. Only the opener's number, arriving on its
   * own, waits grey for Save.
   */
  const van = useSavedField(vanDigits(entry.van), (value) => {
    const full = fullVan(value);
    onSave({ van: full, vanConfirmed: full });
  });
  /**
   * What the box held before Clear, for Undo. Null when the button says Clear.
   */
  const [cleared, setCleared] = useState<{ van: string } | null>(null);
  /**
   * The box shows the number alone; the record keeps the whole name.
   *
   * "112" in the box is still RT.112 (XL) on the sheet: the van already there
   * (or just cleared) when the number is the same, else the one van in the
   * database with that number. Two vans sharing it, or none, and what he typed
   * is saved as he typed it.
   */
  function fullVan(value: string) {
    const typed = value.trim();
    if (!typed) return "";
    for (const known of [entry.van.trim(), cleared?.van ?? ""]) {
      if (known && vanDigits(known) === typed) return known;
    }
    return /^[0-9]+$/.test(typed) ? (lookupVan(typed)?.van.trim() ?? typed) : typed;
  }

  /** Done with the box: save it, and show what was saved as its number. */
  function leaveVan() {
    van.flush();
    van.replace(vanDigits(fullVan(van.value)));
  }

  /** The van's Details sheet is open. */
  const [details, setDetails] = useState(false);
  const issues = useSavedField(entry.vanIssues, (value) =>
    onSave({ vanIssues: value.trim() }),
  );

  const panel = useRef<HTMLElement>(null);
  const number = useRef<HTMLInputElement>(null);
  /** Once, on the render that brought the panel in with the tap still live. */
  const vanCaretDone = useRef(false);

  /**
   * He is here, so this is the top of the sheet now.
   *
   * The caret in the van number was only half of it. Everything above this
   * panel — the note, what dispatch typed, the Arrived button he has just
   * pressed — is read before the van pulls in, and once it has pulled in it is
   * nothing but the distance between the closer's thumb and the box he needs. With
   * the keyboard up that left the van issues field off the bottom of the
   * screen, and the whole handover stalled on a scroll he had to do one-handed.
   *
   * So the panel goes to the top of the scrollport and the caret goes in the
   * number, in that order: focus first with the browser's own scrolling held
   * off, then put it exactly where we want it. Letting focus scroll on its own
   * lands the field wherever "nearest" happens to be, which is usually the
   * bottom edge.
   */
  useLayoutEffect(() => {
    if (!focusVan || vanCaretDone.current) return;
    const field = number.current;
    const section = panel.current;
    if (!field || !section) return;
    vanCaretDone.current = true;

    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);

    const scroller = section.closest<HTMLElement>("[data-sheet-scroll]");
    if (!scroller) return;
    // Measured rather than read off offsetTop: the offset parent is whichever
    // ancestor happens to be positioned, and that is not this file's to know.
    const delta =
      section.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop += delta - 8;
  });

  /** Back to the van on every Clock out pressed before it was saved. */
  useEffect(() => {
    if (nags === 0) return;
    panel.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [nags]);

  const confirmed =
    entry.van.trim() !== "" && entry.vanConfirmed === entry.van.trim();

  /**
   * Grey until it is his: the opener's number, not yet saved. Black once
   * Saved, and black while he is typing one himself — that saves as checked.
   */
  const typing = van.value.trim() !== vanDigits(entry.van);
  const grey = !typing && van.value.trim() !== "" && !confirmed;

  /**
   * Save — this is the van in the DA's pouch. Saves whatever is in the box
   * with it, typed or not yet flushed, so the number checked is the number
   * saved.
   */
  function confirmVan() {
    const full = fullVan(van.value);
    if (!full) {
      number.current?.focus();
      return;
    }
    van.replace(vanDigits(full));
    onSave({ van: full, vanConfirmed: full });
    setCleared(null);
    onConfirmed();
  }

  /**
   * Clear — not his van. Blank, the caret in the box for the right one, and
   * the button turns to Undo with what was there kept for it.
   */
  function clearVan() {
    setCleared({ van: fullVan(van.value) });
    van.replace("");
    onSave({ van: "", vanConfirmed: "" });
    number.current?.focus();
  }

  /**
   * Undo — the van from before Clear comes back grey, not saved: he cleared
   * it because he doubted it, so it waits for Save like the opener's number.
   */
  function undoClear() {
    if (!cleared) return;
    van.replace(vanDigits(cleared.van));
    onSave({ van: cleared.van, vanConfirmed: "" });
    setCleared(null);
  }

  const box = useRef<HTMLTextAreaElement>(null);
  /** Set by the tap that crossed the van, read by the layout effect below. */
  const wantsCaret = useRef(false);
  /**
   * That the box was asked for on this tap, before the write has come back.
   *
   * Waiting for Firestore to echo the cross would put the textarea on screen a
   * frame or two after the finger left the glass, and on iOS a field focused
   * outside the gesture that asked for it gets no keyboard. So the cross is
   * believed here first and confirmed by the record afterwards.
   */
  const [crossedNow, setCrossedNow] = useState(false);

  /**
   * Whether there is anything to write in.
   *
   * Crossing the van opens it, which is the whole point of the control. The
   * other three are there so nothing already recorded can be hidden by it: text
   * on the record, or a grounded van, means there is something to read, and a
   * field the closer cannot see is a field he cannot correct.
   */
  const issuesOpen =
    crossedNow ||
    entry.vanOk === false ||
    entry.vanIssues.trim() !== "" ||
    entry.grounded;

  /**
   * Straight into the box, caret at the end, on the tap that opened it.
   *
   * A layout effect rather than a passive one because it has to run before the
   * browser hands control back — that is what keeps this inside the tap, and
   * the keyboard with it. No dependency list: the ref is the guard, so it fires
   * on the render that put the box on screen and on no other.
   */
  useLayoutEffect(() => {
    if (!wantsCaret.current) return;
    const field = box.current;
    if (!field) return;
    wantsCaret.current = false;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  });

  /**
   * Both self-writing controls go through here, and both rebuild the box.
   *
   * The note is composed from the draft rather than from the entry, so a
   * sentence he is half-way through typing when he crosses the fuel is carried
   * through the write instead of being lost to it. And the draft moves with it:
   * it is what the textarea is showing and what its own save would send, so
   * leaving it behind would mean the next thing he typed put the old text —
   * without the note — straight back over the top.
   */
  function writeNotes(patch: YardFields, flags: VanFlags) {
    const next = withNotes(issues.value, flags);
    issues.replace(next);
    patch.vanIssues = next;
  }

  /**
   * A check, and — for the fuel and the key — the sentence it writes underneath.
   *
   * Those two are the tiles that are also van issues, whatever they have been
   * renamed to and whichever side of the bar they are on. A van handed back empty,
   * or handed back without its key, is something the morning has to deal with
   * rather than a handover detail, so crossing one writes "No fuel" or "No key"
   * into the box, and it opens the box to say so: the sentence is no use
   * sitting in a field that is folded away, and a van with a written issue
   * against it that still shows a grey van-issues tick is the sheet
   * contradicting itself. So the gate is crossed too, and the closer can see both.
   *
   * Un-crossing takes the sentence back out but leaves the gate where it is.
   * Whether there is still something else wrong with the van is his answer to
   * give, not ours to assume.
   *
   * Both flags go into every one of these writes, not just the one that moved.
   * The sentences are rebuilt from scratch each time — see withNotes — so
   * sending only the tile he touched would take the other one's line straight
   * back out of the box.
   */
  function setBox(id: string, value: Check) {
    const patch: YardFields = boxPatch(id, value);

    if (id === "fuel" || id === "key") {
      writeNotes(patch, {
        fuel: id === "fuel" ? value : entry.fuel,
        key: id === "key" ? value : entry.key,
        grounded: entry.grounded,
      });

      if (value === false) {
        patch.vanOk = false;
        setCrossedNow(true);
      }
    }

    onSave(patch);
  }

  /** The van is off the road. One write: the flag and the sentence together. */
  function setGrounded(grounded: boolean) {
    const patch: YardFields = { grounded };
    writeNotes(patch, { fuel: entry.fuel, key: entry.key, grounded });
    onSave(patch);
  }

  /**
   * Is there anything wrong with the van.
   *
   * Crossing it is the only way into the box below, so this does that too
   * rather than leaving him to find it: the answer to "what is wrong with it"
   * is the next thing he was going to say, and he is holding the phone in one
   * hand.
   */
  function setVanOk(value: Check) {
    setCrossedNow(value === false);
    if (value === false) wantsCaret.current = true;
    onSave({ vanOk: value });
  }

  /**
   * What the photos showed, once he has said it is real: into the box after
   * anything he has typed, saved or not, and the van crossed with it. Taking
   * it back takes the words out and leaves the cross to him.
   */
  function answerDamage(text: string, decision: "real" | "no") {
    const real = decision === "real";
    const next = (real ? addSentence : dropSentence)(issues.value, text);
    if (!real && next === issues.value.trim()) return;
    issues.replace(next);
    if (real) setCrossedNow(true);
    onSave({ vanIssues: next, ...(real ? { vanOk: false } : {}) });
  }

  const dvic = postDvic.viewOf(entry);
  const damage = postDvic.damageOf(entry);
  const askDvic = useCallback(
    (again: boolean) => postDvic.ask(entry, again),
    [postDvic, entry],
  );

  /** A box he has already answered tonight is on the form, tracked or not. */
  const off = (box: FormBox) =>
    hiddenBoxes.includes(box.id) &&
    (boxValue(entry, box.id) === null || entry.assumedChecks.includes(box.id)) &&
    boxValue(entry, box.id) !== false;
  const above = form.above.filter((box) => !off(box));
  const below = form.below.filter((box) => !off(box));
  const assumed = [...form.above, ...form.below].filter(off);

  return (
    <section ref={panel} className="mt-6">
      {/* Details only once the van is his — saved, black — so what it opens is
          the van in the pouch, not the opener's guess. */}
      {/* The title and Details share one row, so pressing Save never moves
          the box under his thumb: Details sits centred over the van box (the
          first two of the three columns below), "The van" at the left. */}
      <div className="grid min-h-8 grid-cols-3 gap-2">
        <div className="relative col-span-2 flex min-h-8 items-end">
          <SectionTitle>The van</SectionTitle>
          {!entry.isTrainer && confirmed && !typing ? (
            <button
              type="button"
              onClick={() => setDetails(true)}
              aria-label={`Details for van ${entry.van.trim()}`}
              className="absolute bottom-0 left-1/2 inline-flex min-h-8 -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-lg border border-line-strong bg-surface px-2.5 text-[12px] font-semibold text-ink-muted transition-colors hover:bg-sunken hover:text-ink active:bg-sunken"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5.5M12 7.6v.1" />
              </svg>
              Details
            </button>
          ) : null}
        </div>
      </div>
      {details ? (
        <VanDetailsSheet
          written={entry.van.trim()}
          van={lookupVan(entry.van)}
          onClose={() => setDetails(false)}
        />
      ) : null}

      {/* A trainer rides in his trainee's van: there is no van of his own
          to write down, so there is no box for one. */}
      {entry.isTrainer ? (
        <p className="mt-2 rounded-xl border border-line bg-sunken px-4 py-3 text-center text-[14px] font-semibold text-ink-muted">
          Trainer — no van of his own
        </p>
      ) : (
        <>
          {/* Two thirds wide, so it sits over Fuel and Key, with Save and
              Clear stacked in the third column over Charger. */}
          <div className="mt-2 grid grid-cols-3 gap-2">
            <div className="col-span-2">
              <label htmlFor="van" className="sr-only">
                Van number for {entry.fullName}
              </label>
              <input
                id="van"
                ref={number}
                value={van.value}
                onChange={(event) => van.change(event.target.value)}
                onBlur={leaveVan}
                /* Enter closes the keyboard and saves, so the phone behaves the
                   way he expects a number field to. Prevented first because a
                   bare Enter in a lone text input would otherwise try to submit
                   something. */
                enterKeyHint="done"
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    event.currentTarget.blur();
                  }
                }}
                /* Van numbers carry letters as often as digits, so this stays a
                   full keyboard — but capitalised, because that is how they are
                   painted on the side of the van and how they end up on the
                   sheet. */
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                placeholder="Van number"
                aria-invalid={nags > 0}
                aria-describedby={nags > 0 ? "van-nag" : undefined}
                className={`tnum h-full min-h-[116px] w-full rounded-xl border-2 bg-surface px-3 py-3.5 text-center font-mono text-[26px] font-bold tracking-wide outline-none ${
                  grey ? "text-ink-faint" : "text-ink"
                } transition-colors placeholder:text-[17px] placeholder:font-sans placeholder:font-medium placeholder:tracking-normal placeholder:text-ink-faint ${
                  nags > 0
                    ? "border-overdue bg-overdue-soft focus:border-overdue"
                    : confirmed
                      ? "border-arrived-line focus:border-brand"
                      : "border-line-strong focus:border-brand"
                }`}
              />
            </div>
            {/* Save on top and bigger — it is the one he presses on nearly
                every van. Clear under it, plain, and Undo in its place once
                pressed. */}
            <div className="grid grid-rows-[3fr_2fr] gap-2">
              <button
                type="button"
                onClick={confirmVan}
                aria-pressed={confirmed && !typing}
                aria-label={
                  confirmed && !typing ? `Van ${entry.van} saved` : "Save the van"
                }
                className={`flex min-h-[64px] items-center justify-center gap-1.5 rounded-xl border-2 text-[18px] font-bold transition-colors active:brightness-[0.97] ${
                  nags > 0
                    ? "border-overdue bg-overdue-soft text-overdue"
                    : "border-arrived-line bg-arrived-soft text-arrived"
                }`}
              >
                {confirmed && !typing ? (
                  <>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="size-5"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                    Saved
                  </>
                ) : (
                  <FloppyDisk />
                )}
              </button>
              {cleared ? (
                <button
                  type="button"
                  onClick={undoClear}
                  aria-label={cleared.van ? `Undo: put ${cleared.van} back` : "Undo clear"}
                  className="grid min-h-[44px] place-items-center rounded-xl border border-line-strong bg-surface text-[15px] font-semibold text-ink-muted transition-colors hover:text-ink active:brightness-[0.97]"
                >
                  Undo
                </button>
              ) : (
                <button
                  type="button"
                  onClick={clearVan}
                  aria-label="Clear the van number"
                  className="grid min-h-[44px] place-items-center rounded-xl border border-line-strong bg-surface text-[15px] font-semibold text-ink-muted transition-colors hover:text-ink active:brightness-[0.97]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          {nags > 0 ? (
            <p
              id="van-nag"
              role="alert"
              className="mt-2 rounded-lg border border-overdue-line bg-overdue-soft px-3 py-2 text-[14px] font-semibold leading-snug text-overdue"
            >
              Make sure the van matches the DA&rsquo;s pouch, then tap the save button
            </p>
          ) : null}
        </>
      )}

      {/* Three across: six would put the last one past the reach of a thumb
          on the hand holding the phone. */}
      {above.length > 0 ? (
        <BoxGrid boxes={above} entry={entry} onChange={setBox} className="mt-2.5" />
      ) : null}

      {/* A rule, not a heading. "Van issues" was written twice here — once in
          grey above the bar and once inside it, where it is the instruction the
          control is waiting on — and the one on top was the one the closer read
          past. What the gap was actually for is separating the seven things
          that came back with the van from the one decision about the van, and a
          line does that without saying anything. */}
      <div
        aria-hidden="true"
        className="mt-5 border-t border-dashed border-line-strong"
      />

      {confirmed && !typing ? (
        <PendingRepairs van={entry.van} lookupVan={lookupVan} />
      ) : null}

      {/* The gate. Most vans come back with nothing wrong, and for those this
          is the whole of it — one tap, green, done, and the sheet stays as
          short as the night was. Crossing it is what opens the box, because a
          box is only worth a keyboard when there is something to put in it. */}
      <div className="mt-3">
        {confirmed && !typing && dvic ? (
          <DvicStrip
            key={entry.van}
            view={dvic}
            nightKey={postDvic.nightKey}
            van={entry.van}
            firstName={entry.fullName.trim().split(/\s+/)[0]}
            onAsk={askDvic}
          />
        ) : null}
        {confirmed && !typing && dvic && damage ? (
          <DvicDamage
            key={`damage ${entry.van}`}
            damage={damage}
            dvic={dvic}
            nightKey={postDvic.nightKey}
            van={entry.van}
            open={postDvic.open}
            onAnswer={answerDamage}
          />
        ) : null}
        <CheckBar
          label="Van issues"
          /* Grey says what the control is, not what state it is in. It is the
             one check on this screen that reads as an instruction — a bar
             saying "Not checked yet" was a status the closer scrolled past, and the
             thing it was waiting for went unasked. */
          words={{
            null: "Van issues",
            true: "None",
            false: "Write them below",
          }}
          value={entry.vanOk}
          onChange={setVanOk}
        />
      </div>

      {issuesOpen ? (
        <>
          <label htmlFor="van-issues" className="sr-only">
            What is wrong with the van
          </label>
          <textarea
            id="van-issues"
            ref={box}
            value={issues.value}
            onChange={(event) => issues.change(event.target.value)}
            onBlur={issues.flush}
            rows={2}
            placeholder="What is wrong with it"
            className="mt-2 w-full resize-y rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
          />

          {/* Under the box because it writes into it, and smaller than the
              checks because it is not one of them — those are things that came
              back with the van, this is a decision about the van. Two states
              only: a van nobody has grounded is not grounded, and there is no
              third thing it could be. */}
          <button
            type="button"
            onClick={() => setGrounded(!entry.grounded)}
            aria-pressed={entry.grounded}
            className={`mt-2 flex min-h-14 w-full items-center gap-2.5 rounded-xl border px-3.5 text-left transition-colors active:brightness-[0.97] ${
              entry.grounded
                ? "border-overdue-line bg-overdue-soft"
                : "border-line bg-surface"
            }`}
          >
            <span
              aria-hidden="true"
              className={`grid size-7 shrink-0 place-items-center rounded-md border text-[16px] font-bold ${
                entry.grounded
                  ? "border-overdue bg-overdue text-ink-inverse"
                  : "border-line-strong bg-surface text-transparent"
              }`}
            >
              ✓
            </span>
            <span
              className={`text-[15px] font-bold uppercase tracking-[0.06em] ${
                entry.grounded ? "text-overdue" : "text-ink-faint"
              }`}
            >
              Grounded
            </span>
          </button>
        </>
      ) : null}

      {/* Everything the settings screen has under the bar. Another dashed
          rule, because this is a different list rather than more of the same. */}
      {below.length > 0 ? (
        <>
          <div
            aria-hidden="true"
            className="mt-5 border-t border-dashed border-line-strong"
          />
          <BoxGrid boxes={below} entry={entry} onChange={setBox} className="mt-3" />
        </>
      ) : null}

      {/* Folded out of the way, and still there for the night he turns up
          without them. */}
      {assumed.length > 0 ? (
        <Fold
          className="mt-4"
          card={false}
          label="Counted as yes"
          note={assumed.map((box) => box.label).join(", ")}
        >
          <p className="mb-2 px-1 text-[13px] leading-snug text-ink-muted">
            Yes 7 shifts in a row, so not asked this week. Tap one to change it.
          </p>
          <BoxGrid boxes={assumed} entry={entry} onChange={setBox} assume className="" />
        </Fold>
      ) : null}
    </section>
  );
}

/** One side of Van issues, laid out on the settings screen, sizes and all. */
function BoxGrid({
  boxes,
  entry,
  onChange,
  assume = false,
  className,
}: {
  boxes: readonly FormBox[];
  entry: Entry;
  /** Shown as a yes where nobody has answered: one tap makes it an X. */
  assume?: boolean;
  onChange: (id: string, value: Check) => void;
  className: string;
}) {
  return (
    <div className={`grid auto-rows-[minmax(74px,1fr)] grid-cols-3 gap-2 ${className}`}>
      {boxes.map((box) => (
        <CheckCycle
          key={box.id}
          label={box.label}
          value={assume ? (boxValue(entry, box.id) ?? true) : boxValue(entry, box.id)}
          onChange={(value) => onChange(box.id, value)}
          className={boxSpan(box)}
        />
      ))}
    </div>
  );
}

/**
 * Everything known about him before the van stops, read-only.
 *
 * The closer needs to see it — a driver with three returns is a driver he is about
 * to have a conversation with — but it is not his to change here, and the
 * rules would refuse the write anyway. Showing it flat rather than as disabled
 * inputs is the honest rendering: these are facts, not controls someone
 * switched off.
 *
 * In the closer's order, which is the order the conversation goes: how the route
 * went (productivity), anything he did wrong (infractions, quality), what came
 * back and who helped (returns, rescues), where he stands overall (last
 * scorecard), then the three pieces of prose — the note about him, HR's edit
 * to his hours, and what the whole yard is being told.
 *
 * Every row is always there, so the list has one shape for every driver and
 * the eye learns where each answer sits. An empty one says "None" in grey; a
 * filled one carries its own colour, so the rows that need reading stand out
 * from the ones that do not.
 */
function FromDispatch({
  entry,
  nightKey,
  names,
  scorecards,
  dvic,
  onOpen,
  timeEdits,
  onSubmitted,
  broadcast,
  wave,
  waveNote,
}: {
  entry: Entry;
  nightKey: string;
  names: readonly string[];
  scorecards: readonly WeekCard[];
  dvic: readonly string[];
  /** His whole track record. Each row opens its own part of it. */
  onOpen: () => void;
  timeEdits: readonly TimeEdit[];
  onSubmitted: (edit: TimeEdit, submitted: boolean) => void;
  broadcast: string;
  wave: string | null;
  waveNote: string;
}) {
  /** The row whose past days are showing under it. One at a time. */
  const [shown, setShown] = useState<RecordOf | "scorecard" | null>(null);
  const scorecard = scorecards[0] ?? null;
  const metric = METRICS.find((option) => option.value === entry.metric);
  const infraction = entry.infractions.trim();
  const quality = entry.quality.trim();
  const note = entry.notes.trim();
  const told = broadcast.trim();

  const dispatchBlank =
    !entry.returnsRaw.trim() &&
    !infraction &&
    !quality &&
    entry.rescues === 0 &&
    entry.performance === null &&
    !metric;

  function past(of: RecordOf | "scorecard") {
    const open = shown === of;
    return {
      onToggle: () => setShown(open ? null : of),
      record: !open ? null : of === "scorecard" ? (
        <ScorecardRecord scorecards={scorecards} />
      ) : (
        <RowRecord nightKey={nightKey} driverId={entry.driverId} names={names} of={of} />
      ),
    };
  }

  return (
    <section className="mt-5">
      <div className="flex min-h-10 items-center justify-between gap-3">
        <SectionTitle>Before you start</SectionTitle>
        <button
          type="button"
          onClick={onOpen}
          className="-mr-2 inline-flex min-h-10 items-center gap-0.5 rounded-lg px-2 text-[13px] font-semibold text-brand transition-colors hover:bg-brand-soft active:bg-brand-soft"
        >
          Track record
          <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
            <path d="M7.5 5l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {entry.addedByCloser && dispatchBlank ? (
        <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-faint">
          You added him, so dispatch fills their half in afterwards.
        </p>
      ) : null}

      <dl className="mt-1 divide-y divide-line rounded-xl border border-line bg-sunken/50">
        <Row
          term="DVIC from opening"
          {...past("dvic")}
          value={
            dvic.length > 0 ? (
              <Tinted tone="border-warn-line bg-warn-soft font-semibold text-warn">
                {dvic.join(", ")}
              </Tinted>
            ) : (
              <None />
            )
          }
        />
        <Row
          term="Productivity"
          {...past("productivity")}
          value={<Performance direction={entry.performance} metric={metric} />}
        />
        <Row
          term="Infractions"
          {...past("infractions")}
          value={
            infraction ? (
              /* An infraction is the one thing on this sheet the closer has to
                 act on, so it does not sit in the list looking like the
                 rest of it. */
              <Tinted tone="border-warn-line bg-warn-soft font-semibold text-warn">
                {infraction}
              </Tinted>
            ) : (
              <None />
            )
          }
        />
        <Row
          term="Quality"
          {...past("quality")}
          value={
            quality ? (
              /* Orange rather than amber: a fault as well, but a different
                 one, and two rows in the same colour would read as one. */
              <Tinted tone="border-caution-line bg-caution-soft font-semibold text-caution">
                {quality}
              </Tinted>
            ) : (
              <None />
            )
          }
        />
        <Row term="Returns" {...past("returns")} value={entry.returnsRaw.trim() || <None />} />
        <Row term="Rescues" {...past("rescues")} value={<Rescues count={entry.rescues} />} />
        <Row
          term="Last scorecard"
          {...past("scorecard")}
          value={
            scorecard ? (
              <ScorecardBubble value={scorecard.value} week={scorecard.week} size="lg" />
            ) : (
              <None>Not set</None>
            )
          }
        />
        <Row
          term="Notes"
          {...past("notes")}
          value={
            note ? (
              /* The closer's and the dispatcher's, one field — see lib/notes. */
              <Tinted tone="border-warn-line bg-warn-soft text-warn">{note}</Tinted>
            ) : (
              <None />
            )
          }
        />
        <Row
          term="Time edits"
          {...past("timeEdits")}
          value={
            timeEdits.length > 0 ? (
              <TimeEditList edits={timeEdits} onSubmitted={onSubmitted} />
            ) : (
              <None />
            )
          }
        />
        {waveNote ? (
          <Row
            term={`${wave} note`}
            value={
              <Tinted tone="whitespace-pre-line border-brand-line bg-brand-soft text-brand">
                {waveNote}
              </Tinted>
            }
          />
        ) : null}
        <Row
          term="Broadcast"
          value={
            told ? (
              /* Blue, like the strip at the top of the board: this is the
                 station talking, not something about him. */
              <Tinted tone="whitespace-pre-line border-brand-line bg-brand-soft text-brand">
                {told}
              </Tinted>
            ) : (
              <None />
            )
          }
        />
      </dl>
    </section>
  );
}

/**
 * One fact about tonight. With `onToggle` a tap anywhere on it opens the same
 * fact on his last days underneath; the arrow is the way in for a keyboard,
 * and a control inside the row keeps its own tap.
 */
function Row({
  term,
  value,
  onToggle,
  record = null,
}: {
  term: string;
  value: React.ReactNode;
  onToggle?: () => void;
  record?: React.ReactNode;
}) {
  const open = record !== null;
  return (
    <div>
      <div
        onClick={
          onToggle &&
          ((event) => {
            if (!(event.target as Element).closest("button, a, input, label")) onToggle();
          })
        }
        className={`flex gap-3 py-3 pl-3.5 ${
          onToggle ? "cursor-pointer pr-1 transition-colors active:bg-sunken" : "pr-3.5"
        }`}
      >
        <dt className="w-[108px] shrink-0 pt-0.5 text-[13px] font-semibold uppercase leading-snug tracking-[0.08em] text-ink-faint">
          {term}
        </dt>
        <dd className="min-w-0 flex-1 text-[16px] leading-snug text-ink">{value}</dd>
        {onToggle ? (
          <dd className="-my-2 -ml-2 shrink-0">
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={open}
              aria-label={`${term}: track record`}
              className="grid size-10 place-items-center rounded-lg text-ink-faint transition-colors hover:text-ink"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                className={`size-4 transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
              >
                <path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </dd>
        ) : null}
      </div>
      {open ? <dd className="px-2 pb-2">{record}</dd> : null}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
      {children}
    </h3>
  );
}

/**
 * A text field that saves itself when he is finished with it.
 *
 * It used to write on a timer a beat after the last keystroke. That was wrong
 * for a van number: he is reading digits off the side of a van and glancing
 * back at the phone, and a field that commits itself mid-pause feels like it
 * has been taken off him. Now nothing happens until he leaves the box — Enter,
 * a tap somewhere else, or the clock-out.
 *
 * The unmount flush is what keeps "never lose typed text" true anyway: if the
 * sheet is dismissed with a half-typed number in the field, that number is
 * still written on the way out.
 *
 * Drafts start from the entry and are never re-synced, which is safe because
 * the sheet is keyed by driver — a different driver is a different component —
 * and because the rules make the closer the only writer of these fields.
 */
function useSavedField(initial: string, save: (next: string) => void) {
  const [value, setValue] = useState(initial);
  const state = useRef({ typed: initial, written: initial, save });

  useEffect(() => {
    state.current.save = save;
  });

  const flush = useCallback(() => {
    const current = state.current;
    if (current.typed.trim() === current.written.trim()) return;
    current.written = current.typed;
    current.save(current.typed);
  }, []);

  useEffect(() => flush, [flush]);

  /**
   * The saved value changed somewhere else — the opener swapped his van, or
   * another phone wrote it. The box follows, unless something typed here is
   * still on its way: what he is in the middle of typing is never overwritten.
   */
  useEffect(() => {
    const current = state.current;
    if (current.typed.trim() !== current.written.trim()) return;
    if (initial.trim() === current.written.trim()) return;
    current.typed = initial;
    current.written = initial;
    setValue(initial);
  }, [initial]);

  function change(next: string) {
    setValue(next);
    state.current.typed = next;
  }

  /**
   * Rewrite the draft from outside, for something already being saved.
   *
   * `written` moves with it on purpose: the checks put this text in the box
   * and into the same updateDoc, so the field has nothing left of its own to
   * flush and must not send a second write behind them.
   */
  function replace(next: string) {
    setValue(next);
    state.current.typed = next;
    state.current.written = next;
  }

  return { value, change, flush, replace };
}

/**
 * A time, picked.
 *
 * A wheel rather than a text box, because there is exactly one way to get a
 * time wrong on a keyboard in the dark and this removes it. Used for the two
 * times on this sheet that are chosen rather than stamped: a clock-out being
 * corrected, and a second trip being recorded after the fact.
 *
 * The same wheel the Custom clock-out button opens — see ClockPicker. It used
 * to be an `<input type="time">`, which is a proper wheel on the closer's phone and
 * a pair of spinner arrows on the laptop somebody checks the night from, and
 * two controls for one job is one of them being learned twice.
 *
 * The draft stays a 24-hour `HH:mm` string on the way through, so the save
 * path below is unchanged and knows nothing about AM or PM.
 */
function TimeEditor({
  label,
  draft,
  onDraft,
  onSave,
  onCancel,
}: {
  label: string;
  draft: string;
  onDraft: (next: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="rounded-xl border border-arrived-line bg-arrived-soft p-3.5">
      <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-arrived">
        {label}
      </p>
      <div className="mt-2 rounded-lg border border-arrived-line bg-surface px-2 py-1">
        <ClockWheels
          value={clockFrom24(draft)}
          onChange={(value) => onDraft(clockToInputValue(value))}
        />
      </div>
      <div className="mt-3 flex gap-2">
        <Button
          variant="arrived"
          size="lg"
          onClick={onSave}
          className="min-h-12 flex-1"
        >
          Save time
        </Button>
        <Button
          variant="secondary"
          size="lg"
          onClick={onCancel}
          className="min-h-12"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * The second trip's time, which the closer types.
 *
 * Nothing on this panel is stamped, and that is the honest rendering of what it
 * is: he is writing down a van that came and went, often after it has gone. So
 * there is no Arrived to press and no Clock out to press — one control, holding
 * the one thing the row is missing.
 *
 * Until it is set the row counts as still out, which is deliberate. A half-
 * written second trip would otherwise sit on the sheet with a blank time and
 * reach the PDF that way, and End Day is the last moment anybody could have
 * noticed.
 */
function TripTimePanel({
  entry,
  editing,
  draft,
  onDraft,
  onStartEditing,
  onCancelEditing,
  onSaveTime,
}: {
  entry: Entry;
  editing: boolean;
  draft: string;
  onDraft: (next: string) => void;
  onStartEditing: () => void;
  onCancelEditing: () => void;
  onSaveTime: () => void;
}) {
  if (editing) {
    return (
      <TimeEditor
        label="In / out time"
        draft={draft}
        onDraft={onDraft}
        onSave={onSaveTime}
        onCancel={onCancelEditing}
      />
    );
  }

  const stamped = entry.clockOut;

  return (
    <button
      type="button"
      onClick={onStartEditing}
      className={`block w-full rounded-xl border px-4 py-4 text-center transition-colors active:brightness-[0.97] ${
        stamped
          ? "border-arrived-line bg-arrived-soft"
          : "border-brand-line bg-brand-soft"
      }`}
    >
      <span
        className={`block text-[11px] font-semibold uppercase tracking-[0.1em] ${
          stamped ? "text-arrived" : "text-brand"
        }`}
      >
        In / out time
      </span>
      <span
        className={`tnum mt-1 block font-mono text-[30px] font-bold leading-none tracking-tight ${
          stamped ? "text-arrived" : "text-brand"
        }`}
      >
        {stamped ? stationTimeLabel(stamped.toDate()) : "—:—"}
      </span>
      <span
        className={`mt-2 block text-[12px] font-medium ${
          stamped ? "text-arrived/80" : "text-brand/80"
        }`}
      >
        {stamped ? "Tap to correct" : "Tap to set it"}
      </span>
    </button>
  );
}

/**
 * What the sheet becomes once he is clocked out.
 *
 * The time is a button because it is the thing most likely to be wrong — the
 * handover ran on while the closer was pulled away and he tapped it four minutes
 * later. Correcting it should not need a menu.
 */
function ClockedOutPanel({
  entry,
  editing,
  draft,
  onDraft,
  onStartEditing,
  onCancelEditing,
  onSaveTime,
  onStamp,
  onReopen,
}: {
  entry: Entry;
  editing: boolean;
  draft: string;
  onDraft: (next: string) => void;
  onStartEditing: () => void;
  onCancelEditing: () => void;
  onSaveTime: () => void;
  onStamp: () => void;
  onReopen: () => void;
}) {
  const stamped = entry.clockOut;

  if (editing) {
    return (
      <TimeEditor
        label="Clocked out at"
        draft={draft}
        onDraft={onDraft}
        onSave={onSaveTime}
        onCancel={onCancelEditing}
      />
    );
  }

  return (
    <>
      {stamped ? (
        <button
          type="button"
          onClick={onStartEditing}
          className="block w-full rounded-xl border border-arrived-line bg-arrived-soft px-4 py-4 text-center"
        >
          <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-arrived">
            Clocked out
          </span>
          <span className="tnum mt-1 block font-mono text-[30px] font-bold leading-none tracking-tight text-arrived">
            {stationTimeLabel(stamped.toDate())}
          </span>
          <span className="mt-2 block text-[12px] font-medium text-arrived/80">
            Tap to correct
          </span>
        </button>
      ) : (
        /* Marked done from the laptop — the driver phoned his own time in.
           There is no stamp behind it, so it is labelled as what it is. */
        <div className="rounded-xl border border-line bg-sunken px-4 py-4 text-center">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
            Reported to dispatch
          </span>
          <span className="tnum mt-1 block font-mono text-[30px] font-bold leading-none tracking-tight text-ink">
            {entry.clockOutManual || "—"}
          </span>
          <span className="mt-2 block text-[12px] text-ink-muted">
            Not stamped here
          </span>
        </div>
      )}

      {stamped ? null : (
        <Button
          variant="arrived"
          size="lg"
          onClick={onStamp}
          className="min-h-14 w-full text-[17px]"
        >
          Stamp the time here
        </Button>
      )}

      <Button
        variant="ghost"
        size="lg"
        onClick={onReopen}
        className="min-h-12 w-full"
      >
        Put back on the list
      </Button>
    </>
  );
}
