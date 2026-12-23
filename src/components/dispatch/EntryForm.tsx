"use client";

import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote, Label, SoftWarning, TextInput } from "@/components/ui/Field";
import { FLAGS, FlagTag } from "@/components/ui/FlagToggle";
import {
  MetricPicker,
  PerformanceToggle,
  RescuesStepper,
} from "@/components/dispatch/EntryControls";
import { DriverPicker, type PickerOption } from "@/components/dispatch/DriverPicker";
import { addDriver } from "@/lib/db/drivers";
import { addEntry, returnsFields } from "@/lib/db/entries";
import { useOpenerRows } from "@/lib/db/openings";
import { openerVanFor } from "@/lib/db/openerVans";
import { describeReturns, parseReturns } from "@/lib/returns";
import { nameKey } from "@/lib/names";
import { joinNotes, pendingNote } from "@/lib/notes";
import { openEditText } from "@/lib/timeEdits";
import type { Metric } from "@/lib/constants";
import type { Driver, Entry, Session, TimeEdit } from "@/lib/types";

const BLANK = {
  eta: "",
  clockOutManual: "",
  returns: "",
  performance: null as "up" | "down" | null,
  metric: null as Metric | null,
  infractions: "",
  quality: "",
  notes: "",
  rescues: 0,
};

/**
 * One driver, entered as he calls in.
 *
 * Built for a dispatcher on the phone with a driver, typing with one hand.
 * Enter submits from anywhere in the form and focus lands back on the name
 * field, so the next driver can be typed without touching the mouse.
 */
export function EntryForm({
  nightKey,
  session,
  edits,
  entries,
  allEntries,
  drivers,
  uid,
}: {
  nightKey: string;
  session: Session;
  /** HR's time edits, open ones shown for whoever is being entered. */
  edits: readonly TimeEdit[];
  entries: Entry[];
  /** With the forms the closer has only opened, which `entries` leaves out. */
  allEntries: Entry[];
  drivers: Driver[];
  uid: string;
}) {
  const [name, setName] = useState("");
  const [picked, setPicked] = useState<PickerOption | null>(null);
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  /** The opener's vans: a new row starts on the one he launched in. */
  const { rows: openerRows } = useOpenerRows(nightKey);

  const nameRef = useRef<HTMLInputElement>(null);
  const etaRef = useRef<HTMLInputElement>(null);

  const enteredIds = useMemo(
    () => new Set(entries.map((entry) => entry.driverId)),
    [entries],
  );

  const rosterByDriver = useMemo(
    () => new Map(session.roster.map((row) => [row.driverId, row])),
    [session.roster],
  );

  /**
   * Everyone the dispatcher might type, roster or not. A driver who is not on
   * tonight's roster is still offered — people get added to a wave late, and
   * refusing the name would just mean it gets typed somewhere worse.
   */
  const options = useMemo<PickerOption[]>(
    () =>
      drivers.map((driver) => ({
        driverId: driver.id,
        fullName: driver.fullName,
        nameKey: driver.nameKey,
        roster: rosterByDriver.get(driver.id),
        entered: enteredIds.has(driver.id),
      })),
    [drivers, rosterByDriver, enteredIds],
  );

  const parsed = parseReturns(form.returns);
  const preview = describeReturns(parsed);
  /** A clock-out time has been typed, so this row is heading in as done. */
  const clockingOut = form.clockOutManual.trim().length > 0;

  /** The picker's selection, or an exact typed match if they never opened it. */
  const resolved =
    picked ?? options.find((option) => option.nameKey === nameKey(name)) ?? null;

  const duplicate = resolved ? enteredIds.has(resolved.driverId) : false;

  /** The closer's note about this driver, still waiting for a row to land on. */
  const waitingNote = resolved ? pendingNote(session, resolved.driverId) : "";

  /**
   * What HR has asked this driver to change about his hours.
   *
   * Unlike the note above, this one does not go away once he has a row — it
   * never lived on the row in the first place, it is a record
   * of its own, keyed by driver. So it shows here whether he is new to the sheet or already on it,
   * which is right: the question it answers is being asked on this call.
   */
  const waitingTimeEdit = resolved ? openEditText(edits, resolved.driverId) : "";

  function reset() {
    setName("");
    setPicked(null);
    setForm(BLANK);
    nameRef.current?.focus();
  }

  async function handleAddNew(fullName: string) {
    setError(null);
    try {
      const driverId = await addDriver(fullName);
      setName(fullName);
      setPicked({ driverId, fullName, nameKey: nameKey(fullName), entered: false });
      setNote(`${fullName} added to the driver database.`);
      etaRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that driver.");
    }
  }

  /**
   * A driver who phoned his own clock-out in lands on the closer's phone already
   * done, rather than as one more person he is waiting for.
   *
   * That is decided by the time being typed, not by which button sent the
   * form. Enter used to go through the plain path and silently drop both the
   * time and the arrived status, so the row turned up on the phone still
   * en route — with nothing on screen to say why.
   */
  async function submit(clockedOut = false) {
    if (saving) return;

    const done = clockedOut || clockingOut;

    if (!resolved) {
      setError(
        name.trim()
          ? `${name.trim()} is not in the database yet — pick "Add" from the list.`
          : "Which driver?",
      );
      nameRef.current?.focus();
      return;
    }

    setSaving(true);
    setError(null);
    setNote(null);
    try {
      await addEntry(
        nightKey,
        allEntries,
        {
          driverId: resolved.driverId,
          fullName: resolved.fullName,
          roster: resolved.roster,
          van: openerVanFor(
            openerRows,
            resolved.roster?.openerName || resolved.fullName,
            resolved.roster?.van ?? "",
          ),
          // A driver who has already clocked out has no ETA — he is not on his
          // way, he is done. Storing one would put a time on the sheet that
          // never meant anything.
          eta: done ? "" : form.eta.trim(),
          performance: form.performance,
          metric: form.metric,
          infractions: form.infractions.trim(),
          quality: form.quality.trim(),
          /**
           * The closer's note comes first, then whatever was typed here.
           *
           * He can write against a name before anybody has heard from the
           * driver, and that note has been waiting on the session for this
           * moment — this is the row it was always for. Both are kept: the
           * dispatcher cannot see his while typing, so picking one would
           * silently throw away a note somebody wrote on purpose.
           */
          notes: joinNotes(
            pendingNote(session, resolved.driverId),
            form.notes.trim(),
          ),
          rescues: form.rescues,
          clockOutManual: done ? form.clockOutManual.trim() : "",
          status: done ? "clockedOut" : "enroute",
          ...returnsFields(parsed),
        },
        uid,
      );
      reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That entry did not save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="rounded-xl border border-line bg-surface p-5 sm:p-6"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <div className="space-y-1.5">
          <Label>Driver</Label>
          <DriverPicker
            value={name}
            onChange={(next) => {
              setName(next);
              setPicked(null);
              setError(null);
            }}
            options={options}
            onPick={(option) => {
              setPicked(option);
              setName(option.fullName);
              setError(null);
              etaRef.current?.focus();
            }}
            onAddNew={handleAddNew}
            inputRef={nameRef}
          />
        </div>

        <div className="flex gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="eta">ETA</Label>
            <TextInput
              id="eta"
              ref={etaRef}
              value={form.eta}
              onChange={(event) => setForm({ ...form, eta: event.target.value })}
              placeholder="9:45"
              autoComplete="off"
              spellCheck={false}
              className={`tnum h-11 w-full py-0 font-mono sm:w-24 ${
                clockingOut ? "text-ink-faint line-through" : ""
              }`}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="clock-out" hint="optional">
              Clocked out
            </Label>
            <TextInput
              id="clock-out"
              value={form.clockOutManual}
              onChange={(event) =>
                setForm({ ...form, clockOutManual: event.target.value })
              }
              placeholder="10:15"
              autoComplete="off"
              spellCheck={false}
              className="tnum h-11 w-full py-0 font-mono sm:w-24"
            />
          </div>
        </div>
      </div>

      {/* The closer wrote this against the name before anyone had heard from the
          driver, and it is about to be carried onto the row. Shown rather than
          applied silently: the dispatcher is on the phone to this person, and a
          note saying "ask him about the third stop" is a thing to ask about
          now, not to read off the sheet afterwards. */}
      {waitingNote ? (
        <p className="mt-2 flex gap-2 rounded-md border border-warn-line bg-warn-soft px-2.5 py-2 text-[12px] leading-snug text-warn">
          <span className="shrink-0 font-bold uppercase tracking-wider">
            The closer&rsquo;s note
          </span>
          <span>{waitingNote}</span>
        </p>
      ) : null}

      {/* The same idea one step further on. The dispatcher has this driver on
          the phone right now, and if HR has moved his hours he is going to ask
          about it on this call — not tomorrow, off the sheet. It was only
          readable once the row existed, which is one keystroke too late.

          Mono and with its breaks kept, like everywhere else it appears: it is
          a paste out of a payroll system and half of it is clock times. */}
      {waitingTimeEdit ? (
        <p className="mt-2 flex gap-2 rounded-md border border-bud-line bg-bud-soft px-2.5 py-2 text-[12px] leading-snug text-bud">
          <span className="shrink-0 font-bold uppercase tracking-wider">
            HR&rsquo;s time edit
          </span>
          <span className="whitespace-pre-line font-mono text-[11.5px] leading-relaxed">
            {waitingTimeEdit}
          </span>
        </p>
      ) : null}

      {resolved ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-ink-muted">
          <span>{resolved.fullName}</span>
          {resolved.roster
            ? FLAGS.filter((flag) =>
                flag === "bud"
                  ? resolved.roster!.isBud
                  : flag === "trn"
                    ? resolved.roster!.isTrainer
                    : resolved.roster!.isRescuer,
              ).map((flag) => <FlagTag key={flag} flag={flag} />)
            : (
              <span className="rounded-full border border-line bg-sunken px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                Not on tonight&rsquo;s roster
              </span>
            )}
        </p>
      ) : null}

      <div className="mt-4 space-y-1.5">
        <Label htmlFor="returns" hint="2R 1 RNI 1 Can't find address">
          Returns
        </Label>
        <TextInput
          id="returns"
          value={form.returns}
          onChange={(event) => setForm({ ...form, returns: event.target.value })}
          placeholder="0R"
          autoComplete="off"
          spellCheck={false}
          className="h-11 py-0"
        />
        {preview ? (
          <p className="text-[13px] text-ink-muted">{preview}</p>
        ) : null}
      </div>

      {parsed.mismatch ? (
        <div className="mt-2">
          <SoftWarning>{parsed.warning}</SoftWarning>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-4">
        <div className="space-y-1.5">
          <Label>Performance</Label>
          <PerformanceToggle
            value={form.performance}
            onChange={(performance) => setForm({ ...form, performance })}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Metric</Label>
          <MetricPicker
            value={form.metric}
            onChange={(metric) => setForm({ ...form, metric })}
          />
        </div>

        <div className="space-y-1.5">
          <Label>Rescues</Label>
          <RescuesStepper
            value={form.rescues}
            onChange={(rescues) => setForm({ ...form, rescues })}
          />
        </div>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor="infractions">Infractions</Label>
          <TextInput
            id="infractions"
            value={form.infractions}
            onChange={(event) =>
              setForm({ ...form, infractions: event.target.value })
            }
            placeholder="None"
            autoComplete="off"
            className="h-11 py-0"
          />
        </div>

        {/* Beside infractions because it is the same kind of thing said the
            same way — what went wrong on the route, in the dispatcher's own
            words — and it lands under it on the closer's sheet. */}
        <div className="space-y-1.5">
          <Label htmlFor="quality">Quality</Label>
          <TextInput
            id="quality"
            value={form.quality}
            onChange={(event) => setForm({ ...form, quality: event.target.value })}
            placeholder="None"
            autoComplete="off"
            className="h-11 py-0"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="notes" hint="shows on the closer's phone">
            Note
          </Label>
          <TextInput
            id="notes"
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
            placeholder="Only if the closer needs to know something"
            autoComplete="off"
            className="h-11 py-0"
          />
        </div>
      </div>

      {duplicate ? (
        <div className="mt-4">
          <SoftWarning>
            {resolved?.fullName} is already on tonight&rsquo;s sheet. Adding
            again will make a second row — edit the existing one instead if you
            meant to change it.
          </SoftWarning>
        </div>
      ) : null}

      {note ? (
        <p className="mt-4 rounded-md border border-brand-line bg-brand-soft px-3 py-2 text-[13px] text-brand">
          {note}
        </p>
      ) : null}
      {error ? (
        <div className="mt-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" size="lg" loading={saving}>
          Add to sheet
        </Button>
        <Button
          type="button"
          variant="arrived"
          size="lg"
          loading={saving}
          disabled={!clockingOut}
          title={clockingOut ? undefined : "Fill in the clocked-out time first"}
          onClick={() => void submit(true)}
        >
          Add clocked out
        </Button>
        <span className="text-[12px] text-ink-faint">
          {clockingOut
            ? "Adding clocked out drops the ETA — he is already done."
            : "Enter saves and jumps back to the name."}
        </span>
      </div>
    </form>
  );
}
