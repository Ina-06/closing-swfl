"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { FlagTag } from "@/components/ui/FlagToggle";
import { Segmented } from "@/components/ui/Segmented";
import { WaveBubble } from "@/components/ui/WaveBubble";
import { saveNote } from "@/lib/db/closer";
import { saveDriverNote } from "@/lib/db/driverNotes";
import { useDrivers } from "@/lib/db/drivers";
import { saveBroadcastNote, saveRosterNote, saveWaveNote } from "@/lib/db/sessions";
import { waitingNote } from "@/lib/driverNotes";
import { nameKey } from "@/lib/names";
import { pendingNote } from "@/lib/notes";
import { useViewport } from "@/lib/viewport";
import { waveRank } from "@/lib/waves";
import type { DriverNote, Entry, RosterEntry, Session } from "@/lib/types";
import { lockScroll } from "@/lib/scrollLock";

/**
 * Every note anybody writes about tonight, or a driver's next shift.
 *
 * Opened from both sides, which is why it lives out here rather than under
 * closer/. First who it is for: one driver, one wave, or everyone. Then the
 * box, which opens with whatever is there already, so a second writer adds to
 * the note rather than over it.
 *
 *   - A driver on tonight: amber, on their card and at the top of their sheet.
 *   - A driver who is not: the same note the opener leaves for a next shift
 *     (lib/driverNotes). It waits, and shows the next night they are on.
 *   - A wave: blue, on every card in that wave. Kept once, on the night.
 *   - Everyone: the blue strip at the top of both screens.
 */
type Audience = "driver" | "wave" | "everyone";

export function NoteSheet({
  nightKey,
  session,
  entries,
  driverNotes,
  uid,
  onClose,
}: {
  nightKey: string;
  /** The night and its rows, with the waiting notes on them — see lib/driverNotes. */
  session: Session;
  entries: Entry[];
  driverNotes: readonly DriverNote[];
  uid: string;
  onClose: () => void;
}) {
  /** The row he is writing about, or null while he is still looking for it. */
  const [picked, setPicked] = useState<Target | null>(null);
  const [audience, setAudience] = useState<Audience>("driver");
  const [wave, setWave] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * Whether we are in the browser yet, so the portal below has a body to go to.
   *
   * The same useSyncExternalStore shape the login screen reads localStorage
   * with: the server snapshot is false and the client's is true, so there is
   * no correct value to render before we are in the browser and no effect
   * setting state after the fact.
   *
   * This sheet only ever mounts on a click, so in practice it is true by the
   * time anything renders. It is here so a caller that renders it during SSR
   * gets nothing rather than a crash.
   */
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    const unlockScroll = lockScroll();

    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unlockScroll();
    };
  }, [onClose]);

  const everyone = useTonight(session, entries);
  const others = useNotOnToday(everyone, driverNotes);
  const waves = useMemo(() => wavesTonight(session), [session]);

  /**
   * The sheet sizes itself to the glass that is left, not to the whole screen.
   *
   * Two things were wrong at once while he was typing a name. The sheet is
   * anchored to the bottom of the screen, and with the keyboard up that bottom
   * is underneath the keyboard — so the list of matches was behind it. And the
   * sheet is only as tall as its contents, so filtering twenty names down to
   * one shrank the panel as he typed, dropping the answer further into the
   * keyboard the closer he got to it.
   *
   * Lifting it by the keyboard's height fixes the first. Holding the picker at
   * a fixed share of what is left fixes the second: the box stays where his
   * thumb left it and the matches appear underneath it, however many there are.
   */
  const viewport = useViewport();
  const lifted = viewport.height !== null && viewport.inset > 0;
  const choosingDriver = audience === "driver" && picked === null;
  const panelStyle =
    viewport.height === null
      ? undefined
      : {
          bottom: viewport.inset,
          // With the keyboard up, every pixel left is worth having. With it
          // down, the same 88% of the screen the stylesheet always gave it, so
          // the list behind is still visible over the top.
          maxHeight: lifted
            ? viewport.height - 8
            : Math.round(viewport.height * 0.88),
          // The editor is a textarea and two buttons and should stay the size
          // it is; only the list he searches is held open.
          height: !choosingDriver || !lifted ? undefined : Math.round(viewport.height * 0.86),
        };

  const key = nameKey(query);
  const named = (row: Target) => !key || nameKey(row.fullName).includes(key);
  const sections = [
    { title: "On today", rows: everyone.filter(named) },
    { title: "Not on today", rows: others.filter(named) },
  ].filter((section) => section.rows.length > 0);

  /**
   * Write it, whether or not there is a row to write it on.
   *
   * A name off tonight's roster that dispatch has not entered has no document
   * behind it, and that is exactly the driver the closer most wants to leave himself
   * a note about — nobody has heard from him yet.
   *
   * It does *not* make him a row. A row is what "dispatch has heard from him"
   * means: it takes his name off their still-to-call-in list, it stops him
   * being dashed on this screen, and when the dispatcher then enters him
   * properly it would put a second row on the sheet under one name. So the note
   * waits on the session instead, and moves onto his row the moment there is
   * one — see lib/notes.
   */
  async function save(text: string) {
    if (busy) return;
    setBusy(true);
    setError(null);

    try {
      if (audience === "everyone") {
        await saveBroadcastNote(nightKey, text, uid);
      } else if (audience === "wave") {
        if (wave) await saveWaveNote(nightKey, wave, text, uid);
      } else if (picked) {
        const waiting = waitingNote(driverNotes, picked);
        if (!picked.tonight) {
          await saveDriverNote(waiting, picked, text, nightKey, uid);
        } else {
          if (picked.entry) await saveNote(nightKey, picked.entry.id, text, uid);
          else await saveRosterNote(nightKey, picked.driverId, text, uid);
          // A note left for this shift is part of what was in the box. Taken
          // out of it, it is finished with, or it would come straight back.
          if (waiting && !text.includes(waiting.text.trim())) {
            await saveDriverNote(waiting, picked, "", nightKey, uid);
          }
        }
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "That note did not save.");
      setBusy(false);
    }
  }

  if (!mounted) return null;

  /**
   * Rendered into the body, not where it was called from.
   *
   * `fixed inset-0` means "the viewport" only while no ancestor has made
   * itself a containing block, and `backdrop-filter` does exactly that. The
   * dispatcher's Note button lives in the top bar, which is
   * `backdrop-blur-md`, so the sheet was being trapped inside a 56px-tall
   * header and there was nothing to see. The closer's copy was fine purely because
   * CloserBoard renders it from `<main>`, well away from the blur.
   *
   * Fixed here rather than by moving the button or dropping the blur, because
   * both of those are decisions somebody made on purpose — the button is in
   * the bar so it can be reached from the drivers list and the archive, and
   * the blur is the chrome. A sheet that claims the whole viewport should get
   * the whole viewport wherever it is opened from, and this is the only way to
   * promise that.
   */
  return createPortal(
    <div className="fixed inset-0 z-40">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-ink/45"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={
          picked ? `Note for ${picked.fullName}` : "Add a note"
        }
        style={panelStyle}
        className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-2xl border-t border-line bg-surface pb-safe"
      >
        <div className="mx-auto w-full max-w-lg px-4 pt-2.5">
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 rounded-full bg-line-strong"
          />

          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[20px] font-bold leading-tight tracking-tight">
                {audience === "driver" && picked
                  ? picked.fullName
                  : audience === "wave" && wave
                    ? `Note for ${wave}`
                    : "Add a note"}
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-ink-muted">
                {audience === "everyone"
                  ? "Shows at the top of closing and dispatch tonight."
                  : audience === "wave"
                    ? wave
                      ? `Shows on every driver in ${wave} tonight.`
                      : "Which wave is it for?"
                    : !picked
                      ? "Who is it for?"
                      : picked.tonight
                        ? "Shows on their card and at the top of their form tonight."
                        : "Not on today. It waits and shows at closing the next time they work."}
              </p>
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
          </div>

          {error ? (
            <div className="mt-3">
              <ErrorNote>{error}</ErrorNote>
            </div>
          ) : null}
        </div>

        {picked === null && wave === null ? (
          <div className="mx-auto w-full max-w-lg px-4 pt-4">
            <Segmented
              ariaLabel="Who the note is for"
              tone="brand"
              fill
              value={audience}
              onChange={(next) => {
                setError(null);
                setAudience(next);
              }}
              options={[
                { key: "driver", label: "Driver" },
                { key: "wave", label: "Wave" },
                { key: "everyone", label: "Everyone" },
              ]}
            />
          </div>
        ) : null}

        {audience === "everyone" ? (
          <NoteEditor
            who="everyone tonight"
            existing={session.broadcastNote}
            placeholder="What the whole yard needs to know tonight"
            busy={busy}
            onSave={(text) => void save(text)}
            /* Nothing behind it to go back to, so the second button is the way
               out rather than a step backwards. */
            backLabel="Cancel"
            onBack={onClose}
          />
        ) : audience === "wave" ? (
          wave ? (
            <NoteEditor
              key={wave}
              who={wave}
              existing={session.waveNotes[wave] ?? ""}
              placeholder={`What ${wave} needs to know tonight`}
              busy={busy}
              onSave={(text) => void save(text)}
              backLabel="Back"
              onBack={() => {
                setError(null);
                setWave(null);
              }}
            />
          ) : (
            <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6 pt-3">
              {waves.length > 0 ? (
                <ul className="space-y-1.5">
                  {waves.map(({ name, drivers }) => (
                    <li key={name}>
                      <button
                        type="button"
                        onClick={() => setWave(name)}
                        className={PICK}
                      >
                        <span className="w-14 shrink-0">
                          <WaveBubble wave={name} size="md" />
                        </span>
                        <span className="min-w-0 flex-1 text-[15px] font-semibold">
                          {drivers} {drivers === 1 ? "driver" : "drivers"}
                        </span>
                        {session.waveNotes[name] ? <HasNote /> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-1 py-6 text-center text-[13px] text-ink-faint">
                  Nobody has a wave tonight.
                </p>
              )}
            </div>
          )
        ) : picked ? (
          <NoteEditor
            key={picked.key}
            who={picked.fullName}
            existing={picked.note}
            max={picked.tonight ? undefined : 500}
            placeholder={
              picked.tonight
                ? "What to remember when they pull in"
                : "What to tell them next time they work"
            }
            busy={busy}
            onSave={(text) => void save(text)}
            backLabel="Back"
            onBack={() => {
              setError(null);
              setPicked(null);
            }}
          />
        ) : (
          <>
            <div className="mx-auto w-full max-w-lg px-4">
              <label htmlFor="note-search" className="sr-only">
                Find a driver
              </label>
              {/* Not focused on open. The list is tonight's wave and the name he
                  wants is usually on the first screen of it — raising the
                  keyboard would push it off. */}
              <div className="relative mt-3">
              <input
                id="note-search"
                data-finds=""
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find a name"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                className="w-full rounded-xl border border-line-strong bg-surface py-3 pl-4 pr-11 text-[17px] font-medium text-ink outline-none transition-colors placeholder:font-normal placeholder:text-ink-faint focus:border-brand"
              />
              <SearchClear show={query !== ""} onClear={() => setQuery("")} />
              </div>
            </div>

            <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-lg px-4 pb-5">
                {sections.map((section) => (
                  <section key={section.title} aria-label={section.title} className="mb-4">
                    <h3 className="px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                      {section.title}
                    </h3>
                    <ul className="space-y-1.5">
                      {section.rows.map((row) => (
                        <li key={row.key}>
                          <button type="button" onClick={() => setPicked(row)} className={PICK}>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-1.5">
                                <span className="min-w-0 truncate text-[16px] font-semibold">
                                  {row.fullName}
                                </span>
                                {/* Two rows under one name: which trip this is. */}
                                {row.entry?.secondTrip ? (
                                  <span className="shrink-0 rounded-full border border-brand-line bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
                                    2nd
                                  </span>
                                ) : null}
                              </span>
                              {row.tonight ? (
                                <span className="mt-0.5 block text-[11px] font-medium text-ink-faint">
                                  {whereHeIs(row)}
                                </span>
                              ) : null}
                            </span>

                            {row.roster?.wave ? (
                              <WaveBubble wave={row.roster.wave} />
                            ) : (
                              <>
                                {row.roster?.isBud ? <FlagTag flag="bud" /> : null}
                                {row.roster?.isTrainer ? <FlagTag flag="trn" /> : null}
                                {row.roster?.isRescuer ? <FlagTag flag="res" /> : null}
                              </>
                            )}
                            {row.note.trim() ? <HasNote /> : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}

                {sections.length === 0 ? (
                  <p className="px-1 py-6 text-center text-[13px] text-ink-faint">
                    {key ? "Nobody by that name." : "No drivers yet."}
                  </p>
                ) : null}
              </div>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

const PICK =
  "flex min-h-14 w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left transition-colors hover:border-line-strong active:brightness-[0.97]";

/** There is one already: tapping adds to it rather than starting again. */
function HasNote() {
  return (
    <span className="shrink-0 rounded-full border border-warn-line bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warn">
      Note
    </span>
  );
}

/** Every wave on tonight's roster, tags too, and any that still has a note. */
function wavesTonight(session: Session): { name: string; drivers: number }[] {
  const counts = new Map(Object.keys(session.waveNotes).map((wave) => [wave, 0]));
  for (const { wave } of session.roster) {
    if (wave) counts.set(wave, (counts.get(wave) ?? 0) + 1);
  }
  return [...counts]
    .map(([name, drivers]) => ({ name, drivers }))
    .sort((a, b) => waveRank(a.name) - waveRank(b.name));
}

/** Everybody in the drivers database who is not on tonight. */
function useNotOnToday(tonight: readonly Target[], notes: readonly DriverNote[]): Target[] {
  const { drivers } = useDrivers();
  return useMemo(() => {
    const ids = new Set(tonight.map((row) => row.driverId));
    const names = new Set(tonight.map((row) => nameKey(row.fullName)));
    return (drivers ?? [])
      .filter((driver) => !ids.has(driver.id) && !names.has(driver.nameKey))
      .map((driver) => ({
        key: `driver:${driver.id}`,
        driverId: driver.id,
        fullName: driver.fullName,
        note: waitingNote(notes, { driverId: driver.id, fullName: driver.fullName })?.text ?? "",
        tonight: false,
      }));
  }, [drivers, tonight, notes]);
}

/**
 * Somebody a note can be about: a row on the sheet, a name on the roster that
 * has not become one yet, or a driver who is not on tonight at all.
 */
type Target = {
  key: string;
  driverId: string;
  fullName: string;
  roster?: RosterEntry;
  /** Whatever is already written about him, from wherever it is stored. */
  note: string;
  /** Absent when nobody has entered him yet, or he is not on. */
  entry?: Entry;
  tonight: boolean;
};

/** Everyone on tonight, in one alphabet, rows and roster names together. */
function useTonight(session: Session, entries: Entry[]): Target[] {
  return useMemo(() => {
    const rosterByDriver = new Map(
      session.roster.map((row) => [row.driverId, row]),
    );
    const entered = new Set(entries.map((entry) => entry.driverId));

    const rows: Target[] = [
      ...entries.map((entry) => ({
        key: entry.id,
        driverId: entry.driverId,
        fullName: entry.fullName,
        roster: rosterByDriver.get(entry.driverId),
        note: entry.notes,
        entry,
        tonight: true,
      })),
      ...session.roster
        .filter((row) => !entered.has(row.driverId))
        .map((row) => ({
          key: `roster:${row.driverId}`,
          driverId: row.driverId,
          fullName: row.fullName,
          roster: row,
          note: pendingNote(session, row.driverId),
          tonight: true,
        })),
    ];

    return rows.sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [session, entries]);
}

/**
 * Where this driver is, in three words.
 *
 * On the row because the same name can be on this list twice — a second trip —
 * and because a note is worth different amounts depending: on a driver still
 * out it will be waiting for him, on one already clocked out it is a record
 * rather than a reminder.
 */
function whereHeIs(row: Target): string {
  const entry = row.entry;
  if (!entry) return "Still out · dispatch hasn't entered him";
  if (entry.status === "arrived") return "In the yard";
  if (entry.status === "clockedOut") return "Clocked out";
  return entry.eta.trim() ? `Returning · ${entry.eta}` : "Still out";
}

/**
 * The note itself.
 *
 * Opens with whatever is already on the record, caret at the end. That is what
 * makes one shared field safe: the dispatcher's line is in front of him, so
 * adding to it is the natural thing to do and wiping it has to be deliberate.
 *
 * Takes the text rather than the driver, so a wave and everyone use the same box.
 * Whose note it is is the caller's business; from in here it is one string that
 * came from somewhere and goes back to it.
 */
function NoteEditor({
  who,
  existing,
  placeholder,
  busy,
  max,
  backLabel,
  onSave,
  onBack,
}: {
  /** Who it is about, for the label a screen reader reads out. */
  who: string;
  existing: string;
  placeholder: string;
  busy: boolean;
  /** The longest it may be, where the rules hold it to one. */
  max?: number;
  backLabel: string;
  onSave: (text: string) => void;
  onBack: () => void;
}) {
  const [text, setText] = useState(existing);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const field = box.current;
    if (!field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, []);

  return (
    <div className="mx-auto w-full max-w-lg overflow-y-auto px-4 pb-6">
      <label htmlFor="driver-note" className="sr-only">
        Note for {who}
      </label>
      <textarea
        id="driver-note"
        ref={box}
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={3}
        maxLength={max}
        placeholder={placeholder}
        className="mt-4 w-full resize-y rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />

      {existing.trim() ? (
        <p className="mt-2 text-[12px] leading-relaxed text-ink-faint">
          There is one already. Add to it — clearing the box takes it off.
        </p>
      ) : null}

      <div className="mt-3 flex gap-2">
        <Button
          variant="primary"
          size="lg"
          loading={busy}
          onClick={() => onSave(text.trim())}
          className="min-h-14 flex-1 text-[16px]"
        >
          Save note
        </Button>
        <Button
          variant="secondary"
          size="lg"
          disabled={busy}
          onClick={onBack}
          className="min-h-14"
        >
          {backLabel}
        </Button>
      </div>
    </div>
  );
}
