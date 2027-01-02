"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { FlagTag } from "@/components/ui/FlagToggle";
import { useEntries } from "@/lib/db/entries";
import {
  addTimeEdit,
  adoptOldEdits,
  changeTimeEdit,
  removeTimeEdit,
  setTimeEditSubmitted,
  useSubmittedSince,
  useTimeEdits,
} from "@/lib/db/timeEdits";
import { stationDateLabel } from "@/lib/constants";
import { nameKey } from "@/lib/names";
import { enteredRows } from "@/lib/openedForms";
import { byWritten, isOldEdit, timeEditTargets, type TimeEditTarget } from "@/lib/timeEdits";
import type { Session, TimeEdit } from "@/lib/types";

/** How far back "Submitted" looks. HR checks in the morning, not that night. */
const DAYS_BACK = 7;

function daysBefore(nightKey: string, days: number): string {
  const day = new Date(`${nightKey}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - days);
  return day.toISOString().slice(0, 10);
}

function dateLabel(nightKey: string): string {
  return stationDateLabel(new Date(`${nightKey}T12:00:00Z`));
}

/**
 * HR's time edits: what is still waiting, what was submitted, and tonight's
 * names to write new ones against.
 *
 * The open list comes first because it is the one that needs somebody. An edit
 * stays on it, night after night, until the closer or HR marks it submitted,
 * whether or not the driver is working tonight.
 */
export function TimeEditBoard({
  nightKey,
  session,
  uid,
}: {
  nightKey: string;
  /** Null until dispatch posts tonight's roster. */
  session: Session | null;
  uid: string;
}) {
  /** Read purely to add the drivers who turned up without being on the roster. */
  const { entries } = useEntries(nightKey);
  const { edits, loading, error: editsError } = useTimeEdits(nightKey, session);
  const { edits: submitted } = useSubmittedSince(daysBefore(nightKey, DAYS_BACK));
  const [query, setQuery] = useState("");
  /** What is being written: an edit's id, or a driver's for a new one. */
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const old = useMemo(() => edits.filter(isOldEdit), [edits]);
  useEffect(() => {
    // Refused or offline, they stay where they are and are tried next time.
    adoptOldEdits(old, uid).catch((err: unknown) =>
      console.warn("Could not move tonight's older time edits:", err),
    );
  }, [old, uid]);

  const everyone = useMemo(
    () => (session ? timeEditTargets(session, enteredRows(entries, session.roster)) : []),
    [session, entries],
  );

  const wanted = nameKey(query);
  const matches = (name: string) => wanted === "" || nameKey(name).includes(wanted);

  const open = edits
    .filter((edit) => !edit.submitted)
    .sort(
      (a, b) =>
        a.nightKey.localeCompare(b.nightKey) ||
        a.fullName.localeCompare(b.fullName) ||
        byWritten(a, b),
    );
  const openFor = new Map<string, number>();
  for (const edit of open) {
    openFor.set(edit.driverId, (openFor.get(edit.driverId) ?? 0) + 1);
  }
  const shownOpen = open.filter((edit) => matches(edit.fullName));
  const shownDrivers = everyone.filter((row) => matches(row.fullName));
  const shownSubmitted = [...submitted]
    .sort(
      (a, b) =>
        b.submittedNight.localeCompare(a.submittedNight) ||
        a.fullName.localeCompare(b.fullName),
    )
    .filter((edit) => matches(edit.fullName));

  /** Every write here. Throws on, so a box with text in it stays open. */
  async function run(action: Promise<void>, whenItFails: string) {
    setError(null);
    try {
      await action;
    } catch (err) {
      setError(err instanceof Error ? `${whenItFails} ${err.message}` : whenItFails);
      throw err;
    }
  }

  function mark(edit: TimeEdit, to: boolean) {
    void run(
      setTimeEditSubmitted(edit.id, to, "hr", nightKey, uid),
      "That did not save.",
    ).catch(() => {});
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">Time edits</h1>
          <p className="mt-1 max-w-md text-[14px] leading-relaxed text-ink-muted">
            An edit stays with the driver every night he works until the closer
            or you mark it submitted.
          </p>
        </div>
        <div className="flex items-center gap-5">
          <Count label="On tonight" value={everyone.length} />
          <Count label="Open" value={open.length} accent={open.length > 0} />
        </div>
      </header>

      {editsError ? (
        <ErrorNote>
          Could not read the time edits: {editsError}. If this says permission
          denied, the newest Firestore rules may not be published yet.
        </ErrorNote>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <div className="relative">
        <label htmlFor="hr-search" className="sr-only">
          Find a driver
        </label>
        <input
          id="hr-search"
          data-finds=""
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a name"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="w-full rounded-xl border border-line-strong bg-surface py-3 pl-4 pr-11 text-[16px] font-medium text-ink outline-none transition-colors placeholder:font-normal placeholder:text-ink-faint focus:border-bud"
        />
        <SearchClear show={query !== ""} onClear={() => setQuery("")} />
      </div>

      <section aria-labelledby="open-edits">
        <SectionHead id="open-edits" count={shownOpen.length}>
          Not submitted yet
        </SectionHead>
        {loading ? (
          <div className="mt-3 h-24 animate-pulse rounded-xl bg-sunken" aria-busy="true" />
        ) : shownOpen.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line-strong px-5 py-6 text-center text-[14px] text-ink-muted">
            {wanted ? "Nobody by that name has one open." : "Every time edit has been submitted."}
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {shownOpen.map((edit) => (
              <li key={edit.id}>
                {openId === edit.id ? (
                  <Editor
                    name={edit.fullName}
                    initial={edit.text}
                    onCancel={() => setOpenId(null)}
                    onSave={async (text) => {
                      await run(
                        text ? changeTimeEdit(edit.id, text, uid) : removeTimeEdit(edit.id),
                        "That time edit did not save.",
                      );
                      setOpenId(null);
                    }}
                  />
                ) : (
                  <article className="rounded-xl border border-bud-line bg-bud-soft/40 p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <h3 className="text-[16px] font-bold tracking-tight">
                        {edit.fullName}
                      </h3>
                      <p className="text-[13px] text-ink-muted">
                        {edit.nightKey === nightKey
                          ? "Added today"
                          : `Since ${dateLabel(edit.nightKey)}`}
                      </p>
                    </div>
                    <p className="mt-2 whitespace-pre-line break-words font-mono text-[13px] leading-relaxed text-ink">
                      {edit.text}
                    </p>
                    {/* The moment before an older one becomes a record. */}
                    {isOldEdit(edit) ? null : (
                      <div className="mt-3 flex gap-2">
                        <Button
                          variant="arrived"
                          className="min-h-11"
                          aria-label={`Submitted: ${edit.fullName}`}
                          onClick={() => mark(edit, true)}
                        >
                          Submitted
                        </Button>
                        <Button
                          variant="ghost"
                          className="min-h-11"
                          aria-label={`Change the time edit for ${edit.fullName}`}
                          onClick={() => {
                            setError(null);
                            setOpenId(edit.id);
                          }}
                        >
                          Change
                        </Button>
                      </div>
                    )}
                  </article>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {submitted.length > 0 ? (
        <section aria-labelledby="submitted-edits">
          <SectionHead id="submitted-edits" count={shownSubmitted.length}>
            Submitted in the last {DAYS_BACK} days
          </SectionHead>
          <ul className="mt-3 divide-y divide-line rounded-xl border border-line bg-surface">
            {shownSubmitted.map((edit) => (
              <li key={edit.id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold">{edit.fullName}</p>
                  <p className="mt-0.5 text-[13px] text-arrived">
                    ✓ Marked by {edit.submittedBy === "closer" ? "the closer" : "HR"},{" "}
                    {edit.submittedNight === nightKey
                      ? "today"
                      : dateLabel(edit.submittedNight)}
                  </p>
                  <p className="mt-1 whitespace-pre-line break-words font-mono text-[12.5px] leading-relaxed text-ink-muted">
                    {edit.text}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  className="min-h-11"
                  aria-label={`Undo submitted for ${edit.fullName}`}
                  onClick={() => mark(edit, false)}
                >
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="tonight-names">
        <SectionHead id="tonight-names" count={shownDrivers.length}>
          Add for a driver on tonight
        </SectionHead>
        {everyone.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-line-strong px-5 py-10 text-center text-[14px] leading-relaxed text-ink-muted">
            Dispatch hasn&rsquo;t posted tonight&rsquo;s roster. The names appear
            here by themselves when they do.
          </p>
        ) : shownDrivers.length === 0 ? (
          <p className="mt-3 rounded-xl border border-line bg-surface px-5 py-8 text-center text-[14px] text-ink-muted">
            Nobody by that name is on tonight.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {shownDrivers.map((row) => (
              <li key={row.driverId}>
                {openId === row.driverId ? (
                  <Editor
                    name={row.fullName}
                    initial=""
                    onCancel={() => setOpenId(null)}
                    onSave={async (text) => {
                      await run(
                        addTimeEdit(row, text, nightKey, uid),
                        "That time edit did not save.",
                      );
                      setOpenId(null);
                    }}
                  />
                ) : (
                  <DriverRow
                    row={row}
                    open={openFor.get(row.driverId) ?? 0}
                    onOpen={() => {
                      setError(null);
                      setOpenId(row.driverId);
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function SectionHead({
  id,
  count,
  children,
}: {
  id: string;
  count: number;
  children: React.ReactNode;
}) {
  return (
    <h2 id={id} className="flex items-baseline gap-2 text-[17px] font-bold tracking-tight">
      {children}
      <span className="tnum font-mono text-[14px] font-semibold text-ink-muted">
        {count}
      </span>
    </h2>
  );
}

/** One name on tonight. Pressing it writes a new edit, beside any already open. */
function DriverRow({
  row,
  open,
  onOpen,
}: {
  row: TimeEditTarget;
  open: number;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-12 w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-2.5 text-left transition-colors hover:border-line-strong hover:bg-sunken/60"
    >
      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
        {row.fullName}
      </span>
      {row.roster?.isBud ? <FlagTag flag="bud" /> : null}
      {row.roster?.isTrainer ? <FlagTag flag="trn" /> : null}
      {row.roster?.isRescuer ? <FlagTag flag="res" /> : null}
      {/* Not on the roster at all: he turned up and the closer added him. */}
      {!row.roster ? (
        <span className="shrink-0 rounded-full border border-warn-line bg-warn-soft px-2 py-0.5 text-[11px] font-bold text-warn">
          Unannounced
        </span>
      ) : null}
      {open > 0 ? (
        <span className="shrink-0 rounded-full border border-bud-line bg-bud-soft px-2 py-0.5 text-[11px] font-bold text-bud">
          {open} open
        </span>
      ) : null}
      <span className="shrink-0 text-[13px] font-semibold text-ink-muted">
        {open > 0 ? "Add another" : "Add"}
      </span>
    </button>
  );
}

/**
 * The box. Opens focused with the caret at the end, because the next thing HR
 * does is paste, and keeps the text if the save fails.
 */
function Editor({
  name,
  initial,
  onCancel,
  onSave,
}: {
  name: string;
  initial: string;
  onCancel: () => void;
  onSave: (text: string) => Promise<void>;
}) {
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const removing = initial !== "" && text.trim() === "";
  const ready = text !== initial && (removing || text.trim() !== "");

  return (
    <div className="rounded-xl border border-bud-line bg-surface p-4">
      <h3 className="text-[16px] font-bold tracking-tight">{name}</h3>
      <textarea
        ref={box}
        aria-label={`Time edit for ${name}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
        rows={4}
        maxLength={5000}
        placeholder="Paste the time edit"
        className="mt-3 min-h-28 w-full resize-y rounded-lg border border-line-strong bg-surface px-3.5 py-3 font-mono text-[16px] leading-relaxed text-ink outline-none transition-colors placeholder:font-sans placeholder:text-ink-faint focus:border-bud sm:text-[13px]"
      />
      <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">
        {removing
          ? "Saving an empty box removes this time edit completely."
          : "Saved exactly as you type it, line breaks and all."}
      </p>
      <div className="mt-3 flex gap-2">
        <Button
          variant={removing ? "secondary" : "primary"}
          className="min-h-11"
          loading={busy}
          disabled={!ready}
          onClick={async () => {
            setBusy(true);
            try {
              await onSave(text.trim());
            } catch {
              // The board is showing the reason. The box stays as it is.
              setBusy(false);
            }
          }}
        >
          {removing ? "Remove the time edit" : "Save"}
        </Button>
        <Button variant="ghost" className="min-h-11" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Count({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: number;
  accent?: boolean;
}) {
  return (
    <div>
      <p className={`text-[13px] font-semibold ${accent ? "text-bud" : "text-ink-muted"}`}>
        {label}
      </p>
      <p
        className={`tnum mt-0.5 font-mono text-[18px] font-bold tracking-tight ${
          accent ? "text-bud" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}
