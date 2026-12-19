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
import { saveNote } from "@/lib/db/closer";
import { saveBroadcastNote, saveRosterNote } from "@/lib/db/sessions";
import { nameKey } from "@/lib/names";
import { pendingNote } from "@/lib/notes";
import { useViewport } from "@/lib/viewport";
import type { Entry, RosterEntry, Session } from "@/lib/types";
import { lockScroll } from "@/lib/scrollLock";

/**
 * A note about a driver, for when the van pulls in.
 *
 * Opened from both screens, which is why it lives out here rather than under
 * closer/. One note per driver, one amber strip, whoever wrote it — the closer in
 * the yard at eleven at night, or the dispatcher at the desk hours before the
 * wave goes out. The editor opens with what is already there, so a second
 * writer adds to the note rather than over it.
 *
 * Each side reaches it from a different direction. The closer's is what he has just
 * been told at the van — take his badge off him, the ramp is jammed. Dispatch's
 * is what they already know and will not be awake to say: this one is on his
 * last warning, this one needs his route looked at. Both end up on the same
 * card at the same moment, which is the only moment either of them is any use.
 *
 * Two screens in one sheet, because that is the shape of the job: find the name,
 * then say the thing.
 *
 * Unless it is not about a driver at all, which is what `broadcast` is. Then
 * there is no name to find — the thing is true of everybody tonight — so the
 * picker is skipped and the sheet opens on the box. Same sheet, same editor,
 * same two buttons, because it is the same act: somebody has something to say
 * and wants it in front of the yard. Only who it lands on differs, and the
 * strip it turns into is blue rather than amber so nobody goes looking for
 * whose it was. See lib/db/sessions.
 */
export function NoteSheet({
  nightKey,
  session,
  entries,
  uid,
  broadcast = false,
  onClose,
}: {
  nightKey: string;
  session: Session;
  entries: Entry[];
  uid: string;
  /** Writing the one note that covers everyone, rather than one driver's. */
  broadcast?: boolean;
  onClose: () => void;
}) {
  /** The row he is writing about, or null while he is still looking for it. */
  const [picked, setPicked] = useState<Target | null>(null);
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
  /**
   * The box is on screen rather than the list of names.
   *
   * A broadcast is never anything else — there is nobody to pick — so it is in
   * this state from the moment the sheet opens.
   */
  const writing = broadcast || picked !== null;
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
          height: writing || !lifted ? undefined : Math.round(viewport.height * 0.86),
        };

  const key = nameKey(query);
  const matches = useMemo(
    () => everyone.filter((row) => !key || nameKey(row.fullName).includes(key)),
    [everyone, key],
  );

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
    if (!broadcast && !picked) return;
    setBusy(true);
    setError(null);

    try {
      // Which of the three places it goes is decided by who it is about and
      // whether he has a row, and by nothing else.
      if (broadcast) {
        await saveBroadcastNote(nightKey, text, uid);
      } else if (picked?.entry) {
        await saveNote(nightKey, picked.entry.id, text, uid);
      } else if (picked) {
        await saveRosterNote(nightKey, picked.driverId, text, uid);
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
          broadcast
            ? "Broadcast note for everyone tonight"
            : picked
              ? `Note for ${picked.fullName}`
              : "Add a note"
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
                {broadcast
                  ? "Note for everyone"
                  : picked
                    ? picked.fullName
                    : "Add a note"}
              </h2>
              <p className="mt-1 text-[13px] leading-snug text-ink-muted">
                {broadcast
                  ? "One line the whole yard sees tonight — dispatch and the closer both. It is not about any one driver."
                  : !picked
                    ? "Pick a driver. The note pops up on his card the moment he is back."
                    : picked.entry
                      ? "It shows on his card and at the top of his sheet when he comes in."
                      : "Nobody has entered him yet. The note sits on his card and stays with him when dispatch does."}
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

        {broadcast ? (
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
        ) : picked ? (
          <NoteEditor
            key={picked.key}
            who={picked.fullName}
            existing={picked.note}
            placeholder="What you need to remember when he pulls in"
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
              <div className="relative mt-4">
              <input
                id="note-search"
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
              <ul className="mx-auto w-full max-w-lg space-y-1.5 px-4 pb-5">
                {matches.map((row) => (
                  <li key={row.key}>
                    <button
                      type="button"
                      onClick={() => setPicked(row)}
                      className="flex min-h-14 w-full items-center gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-2.5 text-left transition-colors active:brightness-[0.97]"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="min-w-0 truncate text-[16px] font-semibold">
                            {row.fullName}
                          </span>
                          {/* Two rows under one name. Without this he cannot
                              tell which trip he is writing about. */}
                          {row.entry?.secondTrip ? (
                            <span className="shrink-0 rounded-full border border-brand-line bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
                              2nd
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-[11px] font-medium text-ink-faint">
                          {whereHeIs(row)}
                        </span>
                      </span>

                      {row.roster?.isBud ? <FlagTag flag="bud" /> : null}
                      {row.roster?.isTrainer ? <FlagTag flag="trn" /> : null}
                      {row.roster?.isRescuer ? <FlagTag flag="res" /> : null}

                      {/* He has one already. Tapping adds to it rather than
                          starting again, and this is what says so before he
                          taps. */}
                      {row.note.trim() ? (
                        <span className="shrink-0 rounded-full border border-warn-line bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warn">
                          Note
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}

                {matches.length === 0 ? (
                  <li className="px-1 py-6 text-center text-[13px] text-ink-faint">
                    {everyone.length === 0
                      ? "Nobody on tonight's sheet yet."
                      : "Nobody by that name tonight."}
                  </li>
                ) : null}
              </ul>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Somebody he can write a note about — a row on the sheet, or a name on the
 * roster that has not become one yet.
 *
 * Both are on this list because from where the closer is standing they are the same
 * thing: a driver who is out and coming back. Whether dispatch has typed him in
 * yet is not something he should have to know before he can leave himself a
 * note.
 */
type Target = {
  key: string;
  driverId: string;
  fullName: string;
  roster?: RosterEntry;
  /** Whatever is already written about him, from wherever it is stored. */
  note: string;
  /** Absent exactly when nobody has entered him yet. */
  entry?: Entry;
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
      })),
      ...session.roster
        .filter((row) => !entered.has(row.driverId))
        .map((row) => ({
          key: `roster:${row.driverId}`,
          driverId: row.driverId,
          fullName: row.fullName,
          roster: row,
          note: pendingNote(session, row.driverId),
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
 * Takes the text rather than the driver, so the broadcast uses the same box.
 * Whose note it is is the caller's business; from in here it is one string that
 * came from somewhere and goes back to it.
 */
function NoteEditor({
  who,
  existing,
  placeholder,
  busy,
  backLabel,
  onSave,
  onBack,
}: {
  /** Who it is about, for the label a screen reader reads out. */
  who: string;
  existing: string;
  placeholder: string;
  busy: boolean;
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
