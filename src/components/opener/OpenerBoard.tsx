"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { Segmented } from "@/components/ui/Segmented";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { OpenerAlertSheet } from "@/components/opener/OpenerAlertSheet";
import { OpenerRowSheet, type OpenerRowDraft } from "@/components/opener/OpenerRowSheet";
import type { SwapWith } from "@/components/opener/SwapDriversForm";
import { SwapSheet } from "@/components/opener/SwapSheet";
import type { VanSwapWith } from "@/components/opener/SwapVansForm";
import { VanSelect } from "@/components/opener/VanSelect";
import { WavePicker } from "@/components/ui/WavePicker";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { WaveBubble } from "@/components/ui/WaveBubble";
import {
  addOpenerRows,
  editOpenerRow,
  removeOpenerRow,
  clearOpenerRows,
  saveOpening,
  setLaunched,
  setOpenerAlert,
  setOpenerTask,
  swapOpenerRows,
  swapOpenerVans,
  useOpenerRows,
  saveTalkingPoints,
  useOpening,
} from "@/lib/db/openings";
import { runsOpening, useAuth } from "@/lib/auth/AuthProvider";
import { useEntries } from "@/lib/db/entries";
import { saveDriverNote, useDriverNotes } from "@/lib/db/driverNotes";
import { useLastVans } from "@/lib/db/lastVans";
import { useOpenerVanSync } from "@/lib/db/openerVans";
import { useTonightSession } from "@/lib/db/sessions";
import { useVans } from "@/lib/db/vans";
import { extraVans, vanOwners, vanReady, type ExtraVan, type PickableVan, type VanOwners } from "@/lib/vanChoices";
import { stationTimeLabel } from "@/lib/constants";
import { waitingNote } from "@/lib/driverNotes";
import { nameKey } from "@/lib/names";
import { findVan, vanKey } from "@/lib/vans";
import {
  BUD_WAVE,
  compareVans,
  normalizeWave,
  parseOpenerPaste,
  TRAINER_WAVE,
  waveCounts,
  waveRank,
  type OpenerLine,
} from "@/lib/waves";
import { SumPanel } from "@/components/opener/SumPanel";
import type { OpenerRow, WaveTime } from "@/lib/types";

/**
 * The morning's to-do list: everyone launching today, ticked off as they go.
 *
 * Pasted on the laptop, worked on the phone — the same live list on both. It
 * replaces the phone's own to-do app, so it reads the way that did: the wave
 * in a bubble, the name, the van. Ticked drivers drop into Launched at the
 * bottom, where one tap brings them back up.
 */

type SortKey = "name" | "wave" | "van";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "wave", label: "Wave" },
  { key: "name", label: "Name" },
  { key: "van", label: "Van" },
];

const NO_SIGNAL = "No signal, so nothing was swapped. Try again in a moment.";

/** Long enough to see the tick land, short enough not to read as stuck. */
const LINGER_MS = 1200;

/**
 * A laptop: a mouse and a screen wide enough to paste on. Building the list —
 * the paste box, start times and extra vans, notes — happens only here. The
 * phone or pad in the opener's hand gets just the list to work through.
 */
const LAPTOP = "(any-pointer: fine) and (min-width: 768px)";
function useLaptop(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const media = window.matchMedia(LAPTOP);
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    },
    () => window.matchMedia(LAPTOP).matches,
    () => false,
  );
}

function byName(a: OpenerRow, b: OpenerRow) {
  return a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" });
}

const COMPARE: Record<SortKey, (a: OpenerRow, b: OpenerRow) => number> = {
  name: byName,
  wave: (a, b) => waveRank(a.wave) - waveRank(b.wave) || byName(a, b),
  van: (a, b) => compareVans(a.van, b.van) || byName(a, b),
};

/** His task, while he is a BUD. Kept on the row but not shown otherwise. */
function taskOf(row: OpenerRow): string {
  return row.wave === BUD_WAVE ? row.task : "";
}

/** Every word somewhere on the row: "w1", "rt.84", "84", "jennifer", "cx61". */
function matches(row: OpenerRow, words: string[]) {
  if (words.length === 0) return true;
  const haystack = `${row.wave ?? ""} ${row.fullName} ${row.van} ${row.route} ${row.notes.join(" ")} ${row.alert} ${taskOf(row)}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function OpenerBoard({
  nightKey,
  uid,
}: {
  nightKey: string;
  uid: string;
}) {
  const { rows, loading, error: readError } = useOpenerRows(nightKey);
  /**
   * A van changed here reaches the closer's sheet from here, at once, rather
   * than waiting for the closer's phone to open — on the closer's key or an
   * opening code, the two the sheet lets write a van. See lib/db/openerVans.
   */
  const auth = useAuth();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const canSyncVans = runsOpening(auth);
  /** What Done with opening leads to: see the button at the bottom. */
  const codeAccess = auth.status === "signedIn" ? auth.codeAccess : null;
  const { entries } = useEntries(canSyncVans ? nightKey : null);
  const { session } = useTonightSession();
  useOpenerVanSync({
    nightKey,
    rows,
    entries,
    roster: session?.roster,
    uid,
    enabled: canSyncVans,
  });
  const opening = useOpening(nightKey);
  const laptop = useLaptop();
  /**
   * The vans database, for the van dropdowns: only Yes vans go out. Null when
   * it cannot be read, and the dropdowns fall back to typing the van.
   */
  const vansDb = useVans();
  const pickable: PickableVan[] | null = vansDb.error ? null : vansDb.vans;
  /** What to warn about on the phone's read-only row: the van is away, or its recall note. */
  const vanNoteOf = (van: string) => {
    const record = vansDb.byKey.get(vanKey(van));
    return record?.dealership ? "At a workshop. Pick another van." : (record?.note ?? "");
  };

  const [sort, setSort] = useState<SortKey>("wave");
  const [query, setQuery] = useState("");
  /** The Stand Up Meeting notes, folded away until asked for. */
  const [sumOpen, setSumOpen] = useState(false);
  const [editing, setEditing] = useState<OpenerRow | "new" | null>(null);
  const [noting, setNoting] = useState(false);
  /** Who had each van last, read the first time a driver is opened. */
  const lastVans = useLastVans(nightKey, rows, vansDb);
  const loadLastVans = lastVans.load;
  useEffect(() => {
    if (editing) void loadLastVans();
  }, [editing, loadLastVans]);
  const { notes: driverNotes } = useDriverNotes(nightKey);
  const [swapping, setSwapping] = useState(false);
  const closeSwap = useCallback(() => setSwapping(false), []);
  /** Clear list pressed, waiting on Are you sure. */
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lingering, setLingering] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  const { toLaunch, launched } = useMemo(() => {
    const visible = rows.filter((row) => matches(row, words)).sort(COMPARE[sort]);
    return {
      // A row just ticked stays where it was for a beat, struck through, so
      // the eye sees it go rather than the list jumping under the thumb.
      toLaunch: visible.filter((row) => !row.launched || lingering.has(row.id)),
      launched: visible.filter((row) => row.launched && !lingering.has(row.id)),
    };
    // `words` is derived from `query`; listing it would rebuild every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, query, sort, lingering]);

  const launchedCount = rows.filter((row) => row.launched).length;

  function fail(err: unknown, fallback: string) {
    setError(err instanceof Error ? err.message : fallback);
  }

  function tick(row: OpenerRow, next: boolean) {
    setError(null);
    if (next) {
      setLingering((current) => new Set(current).add(row.id));
      timers.current.push(
        window.setTimeout(() => {
          setLingering((current) => {
            const rest = new Set(current);
            rest.delete(row.id);
            return rest;
          });
        }, LINGER_MS),
      );
    }
    setLaunched(nightKey, row.id, next, uid).catch((err) =>
      fail(err, "Could not save that tick."),
    );
  }

  /** One driver changed in place, on the laptop's row. Saved at once. */
  function saveRow(row: OpenerRow, change: Partial<OpenerRowDraft>) {
    const draft: OpenerRowDraft = {
      wave: row.wave,
      fullName: row.fullName,
      van: row.van,
      route: row.route,
      ...change,
    };
    // A trainer rides in his trainee's van — none of his own.
    if (draft.wave === TRAINER_WAVE) draft.van = "";
    void saveDraft(draft, row);
  }

  async function saveDraft(draft: OpenerRowDraft, target: OpenerRow | "new" | null = editing) {
    if (target === editing) setEditing(null);
    setError(null);
    try {
      if (target === "new") {
        const added = await addOpenerRows(
          nightKey,
          [{ wave: draft.wave, name: draft.fullName, van: draft.van, route: draft.route, task: draft.task }],
          rows,
          uid,
        );
        if (added === 0) setError(`${draft.fullName} is already on the list.`);
      } else if (target) {
        const clash = rows.find(
          (row) => row.id !== target.id && row.nameKey === nameKey(draft.fullName),
        );
        if (clash) {
          setError(`${draft.fullName} is already on the list.`);
          return;
        }
        await editOpenerRow(nightKey, target.id, draft, uid);
      }
    } catch (err) {
      fail(err, "Could not save that driver.");
    }
  }

  /** Drivers or vans: both all or nothing, both need signal. */
  async function swap(write: () => Promise<void>) {
    setError(null);
    if (!navigator.onLine) throw new Error(NO_SIGNAL);
    try {
      await write();
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      throw code === "unavailable" ? new Error(NO_SIGNAL) : err;
    }
    setSwapping(false);
  }

  function remove(row: OpenerRow) {
    setError(null);
    removeOpenerRow(nightKey, row.id).catch((err) =>
      fail(err, "Could not delete that name."),
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <h1 className="text-[26px] font-bold leading-none tracking-tight">
          Launch list
        </h1>
        <div className="flex items-center gap-3">
          {rows.length > 0 ? (
            <p className="tnum font-mono text-[13px] font-semibold text-ink-muted">
              <span className="text-arrived">{launchedCount}</span> / {rows.length}{" "}
              launched
            </p>
          ) : null}
          {laptop && rows.length > 0 ? (
            <Button
              variant="secondary"
              onClick={() => setClearing(true)}
              className="min-h-10 rounded-xl"
            >
              Clear list
            </Button>
          ) : null}
          {laptop && rows.length > 0 ? (
            <Button
              variant="secondary"
              onClick={() => setNoting(true)}
              className="min-h-10 rounded-xl"
            >
              + Note
            </Button>
          ) : null}
        </div>
      </header>

      {clearing && rows.length > 0 ? (
        <div
          role="alertdialog"
          aria-label="Clear the whole list"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-overdue-line bg-overdue-soft px-4 py-3.5"
        >
          <p className="text-[14px] font-semibold text-overdue">
            Are you sure? This removes all {rows.length}{" "}
            {rows.length === 1 ? "name" : "names"} from the list.
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => setClearing(false)}
              className="min-h-10 rounded-xl"
            >
              Cancel
            </Button>
            <button
              type="button"
              onClick={() => {
                setClearing(false);
                setError(null);
                clearOpenerRows(nightKey, rows).catch((err) =>
                  fail(err, "Could not clear the list."),
                );
              }}
              className="min-h-10 rounded-xl bg-overdue px-4 text-[14px] font-bold text-ink-inverse transition-[filter] hover:brightness-110"
            >
              Yes, clear all
            </button>
          </div>
        </div>
      ) : null}

      <OpeningNote
        key={nightKey}
        waveTimes={opening?.waveTimes ?? []}
        added={opening?.extraVansAdded ?? []}
        removed={opening?.extraVansRemoved ?? []}
        vans={pickable}
        rows={rows}
        ready={opening !== null}
        editable={laptop}
        onSave={(next) =>
          saveOpening(nightKey, { ...next, extraVans: opening?.extraVans ?? "" }, uid).catch((err) =>
            fail(err, "Could not save the note."),
          )
        }
      />

      {laptop ? (
        <PastePanel
          key={`paste-${nightKey}`}
          defaultOpen
          empty={!loading && rows.length === 0}
          onAdd={async (lines) => {
            setError(null);
            try {
              return await addOpenerRows(nightKey, lines, rows, uid);
            } catch (err) {
              fail(err, "Could not add those drivers.");
              return 0;
            }
          }}
          existingKeys={new Set(rows.map((row) => row.nameKey))}
          rows={rows}
          vans={pickable}
        />
      ) : null}

      {readError ? (
        <ErrorNote>
          Could not read the list: {readError}. If this says permission denied,
          the Firestore rules may not be published yet.
        </ErrorNote>
      ) : null}
      {error ? <ErrorNote>{error}</ErrorNote> : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-56">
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
              placeholder="Name, van, wave or CX"
              aria-label="Search the launch list"
              className="min-h-11 w-full rounded-xl border border-line-strong bg-surface py-2 pl-9 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
            />
            <SearchClear show={query !== ""} onClear={() => setQuery("")} />
          </div>
          <Button
            variant="secondary"
            onClick={() => setEditing("new")}
            className="min-h-11 rounded-xl"
          >
            + Add a name
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 items-center gap-1.5">
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint max-sm:sr-only">
            Sort
          </span>
          <Segmented ariaLabel="Sort by" tone="ink" size="sm" value={sort} onChange={setSort} options={SORTS} />
        </div>
          {rows.length > 0 ? (
            <button
              type="button"
              onClick={() => setSwapping(true)}
              aria-label={laptop ? "Swap drivers or vans" : "Swap two vans"}
              className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-surface px-3.5 text-[13px] font-bold text-ink transition-colors hover:border-ink-faint active:bg-sunken sm:min-h-9"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="size-3.5"
                aria-hidden="true"
              >
                <path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4" />
              </svg>
              Swap
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setSumOpen(!sumOpen)}
            aria-expanded={sumOpen}
            aria-controls="sum-panel"
            className={`flex min-h-10 shrink-0 items-center gap-1 rounded-full sm:min-h-9 border px-3.5 text-[13px] font-bold tracking-wide transition-colors ${
              sumOpen
                ? "border-brand bg-brand text-ink-inverse"
                : "border-brand-line bg-brand-soft text-brand hover:brightness-[0.97]"
            }`}
          >
            SUM
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`size-3.5 transition-transform duration-200 ${sumOpen ? "rotate-180" : ""}`}
              aria-hidden="true"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
        </div>

        {sumOpen ? (
          <SumPanel
            key={nightKey}
            id="sum-panel"
            points={opening?.talkingPoints ?? null}
            onSavePoints={(text) => {
              setError(null);
              saveTalkingPoints(nightKey, text, uid).catch((err) =>
                fail(err, "Could not save the talking points."),
              );
            }}
          />
        ) : null}
      </section>

      {loading ? (
        <div
          className="h-48 animate-pulse rounded-xl border border-line bg-surface"
          aria-busy="true"
          aria-label="Loading the launch list"
        />
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-5 py-8 text-center text-[14px] leading-relaxed text-ink-muted">
          Nobody on the list yet. Paste the sheet from Excel, or add a name.
        </p>
      ) : (
        <>
          {toLaunch.length > 0 ? (
            <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
              {toLaunch.map((row) =>
                laptop ? (
                  <OpenerEditItem
                    key={row.id}
                    row={row}
                    leaving={lingering.has(row.id)}
                    vans={pickable}
                    owners={vanOwners(rows, row.id)}
                    onTick={() => tick(row, true)}
                    onChange={(change) => saveRow(row, change)}
                    onTask={(task) => {
                      setError(null);
                      setOpenerTask(nightKey, row.id, task, uid).catch((err) =>
                        fail(err, "Could not save that task."),
                      );
                    }}
                    onDelete={() => remove(row)}
                  />
                ) : (
                  <OpenerItem
                    key={row.id}
                    row={row}
                    vanNote={vanNoteOf(row.van)}
                    leaving={lingering.has(row.id)}
                    onTick={() => tick(row, true)}
                    onOpen={() => setEditing(row)}
                  />
                ),
              )}
            </ul>
          ) : words.length > 0 && launched.length === 0 ? (
            <p className="px-1 text-[14px] text-ink-muted">
              Nothing matches &ldquo;{query}&rdquo;.
            </p>
          ) : launched.length > 0 && words.length === 0 ? (
            <p className="rounded-xl border border-arrived-line bg-arrived-soft px-4 py-3.5 text-[14px] font-semibold text-arrived">
              Everyone on the list is launched.
            </p>
          ) : null}

          {launched.length > 0 ? (
            <section className="space-y-2">
              <h2 className="px-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-arrived">
                Launched · {launched.length}
              </h2>
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-sunken/60">
                {launched.map((row) => (
                  <LaunchedItem
                    key={row.id}
                    row={row}
                    onUndo={() => tick(row, false)}
                    onOpen={() => setEditing(row)}
                    onDelete={laptop ? () => remove(row) : undefined}
                  />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}

      {/* Only for a one-time code. The station key has the slider at the top. */}
      {codeAccess ? (
        <div className="pt-4">
          <button
            type="button"
            disabled={leaving}
            onClick={async () => {
              setLeaving(true);
              // A code for both goes on to the close, still signed in. A code
              // for opening only has no close to go to: it signs out below.
              if (codeAccess === "both") {
                router.push("/closer");
                return;
              }
              try {
                await auth.signOut();
              } finally {
                router.replace("/");
              }
            }}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-arrived px-5 text-[16px] font-bold text-ink-inverse transition-[filter] hover:brightness-110 active:brightness-95 disabled:opacity-60"
          >
            Done with opening
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.25"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-5"
              aria-hidden="true"
            >
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
          <p className="mt-2 text-center text-[12px] text-ink-faint">
            {codeAccess === "both" ? "Goes to Closing." : "Back to the main menu."}{" "}
            The list stays here until 4 AM.
          </p>
        </div>
      ) : null}

      {swapping ? (
        <SwapSheet
          rows={rows}
          vans={pickable}
          spares={
            pickable
              ? extraVans(
                  pickable,
                  rows,
                  opening?.extraVansAdded ?? [],
                  opening?.extraVansRemoved ?? [],
                )
              : []
          }
          onSwapDrivers={
            laptop
              ? (first: OpenerRow, second: SwapWith) =>
                  swap(() => swapOpenerRows(nightKey, first, second, uid))
              : undefined
          }
          onSwapVans={(first: OpenerRow, second: VanSwapWith) =>
            swap(() => swapOpenerVans(nightKey, first, second, uid))
          }
          onClose={closeSwap}
        />
      ) : null}

      {noting ? (
        <OpenerAlertSheet
          rows={rows}
          onClose={() => setNoting(false)}
          onSave={(row, alert) => {
            setNoting(false);
            setError(null);
            setOpenerAlert(nightKey, row.id, alert, uid).catch((err) =>
              fail(err, "Could not save that note."),
            );
          }}
        />
      ) : null}

      {editing ? (
        <OpenerRowSheet
          key={editing === "new" ? "new" : editing.id}
          row={editing === "new" ? null : editing}
          vans={pickable}
          owners={vanOwners(rows, editing === "new" ? null : editing.id)}
          nightKey={nightKey}
          lastDriven={(van) => {
            if (lastVans.error) return { state: "error" };
            if (!lastVans.vans) return { state: "loading" };
            const key = findVan(van, vansDb.byKey, vansDb.byNumber)?.key ?? vanKey(van);
            const use = lastVans.vans.find((known) => known.key === key)?.uses[0];
            return use ? { state: "found", use } : { state: "nobody" };
          }}
          noteFor={(driver) => waitingNote(driverNotes, driver)?.text ?? ""}
          onNote={(driver, text) => {
            setError(null);
            saveDriverNote(
              waitingNote(driverNotes, driver),
              driver,
              text,
              nightKey,
              uid,
            ).catch((err) => fail(err, `The note for ${driver.fullName} did not save.`));
          }}
          onSave={(draft) => void saveDraft(draft)}
          onDelete={
            editing === "new"
              ? undefined
              : () => {
                  const target = editing;
                  setEditing(null);
                  removeOpenerRow(nightKey, target.id).catch((err) =>
                    fail(err, "Could not remove that driver."),
                  );
                }
          }
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

/** One driver still to launch: tick on the left, the row itself opens him. */
function OpenerItem({
  row,
  vanNote,
  leaving,
  onTick,
  onOpen,
  onDelete,
}: {
  row: OpenerRow;
  /** The van's recall note, or "" — a soft yellow warning under the name. */
  vanNote: string;
  leaving: boolean;
  onTick: () => void;
  onOpen: () => void;
  /** Laptop only. */
  onDelete?: () => void;
}) {
  return (
    <li
      className={`flex items-stretch transition-opacity duration-300 ${
        leaving ? "opacity-50" : ""
      }`}
    >
      <button
        type="button"
        onClick={onTick}
        disabled={leaving}
        aria-label={`Mark ${row.fullName} launched`}
        className="grid w-12 shrink-0 place-items-center sm:w-14"
      >
        <span
          className={`grid size-7 place-items-center rounded-lg border-2 transition-colors ${
            leaving
              ? "border-arrived bg-arrived text-ink-inverse"
              : "border-line-strong bg-surface"
          }`}
        >
          {leaving ? <TickIcon /> : null}
        </span>
      </button>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-14 min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-3 text-left active:bg-sunken sm:gap-3 sm:pr-4"
      >
        <span className="w-10 shrink-0 sm:w-11">
          <WaveBubble wave={row.wave} />
        </span>
        <span className="min-w-0 flex-1">
          <AlertBubble alert={row.alert} />
          <span
            className={`block break-words text-[16px] font-semibold leading-snug ${
              leaving ? "text-ink-muted line-through" : "text-ink"
            }`}
          >
            {row.fullName}
          </span>
          {row.wave === BUD_WAVE ? <TaskBubble task={row.task} /> : null}
          <Notes notes={row.notes} />
          {vanNote && row.wave !== TRAINER_WAVE ? (
            <span
              role="status"
              className="mt-1 inline-flex max-w-full items-start gap-1 rounded-md border border-warn-line bg-warn-soft px-1.5 py-0.5 text-[12px] font-semibold leading-snug text-warn"
            >
              <span aria-hidden="true">⚠</span>
              <span className="min-w-0 break-words">
                <span className="sr-only">{row.van}: </span>
                {vanNote}
              </span>
            </span>
          ) : null}
        </span>
        <VanTags
          van={row.van}
          route={row.route}
          trainer={row.wave === TRAINER_WAVE}
          warn={vanNote !== "" && row.wave !== TRAINER_WAVE}
        />
      </button>
      {onDelete ? <DeleteRow name={row.fullName} onDelete={onDelete} /> : null}
    </li>
  );
}

/**
 * One driver still to launch, on the laptop: every field edited where it
 * sits, the way a repair job's title is — click, change, and it saves. The
 * wave and the van are dropdowns, the CX a box, the name a click away from a
 * box. Nothing to open and nothing to press Save on.
 */
function OpenerEditItem({
  row,
  leaving,
  vans,
  owners,
  onTick,
  onChange,
  onTask,
  onDelete,
}: {
  row: OpenerRow;
  leaving: boolean;
  vans: readonly PickableVan[] | null;
  owners: VanOwners;
  onTick: () => void;
  onChange: (change: Partial<OpenerRowDraft>) => void;
  onTask: (task: string) => void;
  onDelete: () => void;
}) {
  const [naming, setNaming] = useState(false);
  const trainer = row.wave === TRAINER_WAVE;
  return (
    <li
      className={`flex items-center transition-opacity duration-300 ${
        leaving ? "opacity-50" : ""
      }`}
    >
      <button
        type="button"
        onClick={onTick}
        disabled={leaving}
        aria-label={`Mark ${row.fullName} launched`}
        className="grid min-h-14 w-14 shrink-0 place-items-center self-stretch"
      >
        <span
          className={`grid size-7 place-items-center rounded-lg border-2 transition-colors ${
            leaving
              ? "border-arrived bg-arrived text-ink-inverse"
              : "border-line-strong bg-surface"
          }`}
        >
          {leaving ? <TickIcon /> : null}
        </span>
      </button>
      <span className="w-16 shrink-0">
        <WavePicker
          wave={row.wave}
          label={row.fullName}
          onChange={(wave) => onChange({ wave })}
        />
      </span>
      <span className="min-w-0 flex-1 py-2.5 pr-3">
        <AlertBubble alert={row.alert} />
        {naming ? (
          <InlineText
            value={row.fullName}
            label={`Name: ${row.fullName}`}
            className="text-[16px] font-semibold"
            onDone={(next) => {
              setNaming(false);
              if (next) onChange({ fullName: next });
            }}
          />
        ) : (
          <button
            type="button"
            onClick={() => setNaming(true)}
            title="Click to change the name"
            className={`-mx-1.5 block max-w-full break-words rounded-md px-1.5 text-left text-[16px] font-semibold leading-snug transition-colors hover:bg-sunken ${
              leaving ? "text-ink-muted line-through" : "text-ink"
            }`}
          >
            {row.fullName}
          </button>
        )}
        {row.wave === BUD_WAVE ? (
          <TaskBox key={row.task} task={row.task} driver={row.fullName} onDone={onTask} />
        ) : null}
        <Notes notes={row.notes} />
      </span>
      <span className="flex shrink-0 items-center gap-2 pr-1">
        <RouteBox
          key={row.route}
          route={row.route}
          driver={row.fullName}
          onDone={(route) => onChange({ route })}
        />
        {trainer ? (
          <span className="w-[9.5rem] text-center text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
            Trainer
          </span>
        ) : (
          <VanSelect
            value={row.van}
            vans={vans}
            owners={owners}
            driver={row.fullName}
            variant="tag"
            onChange={(van) => onChange({ van })}
          />
        )}
      </span>
      <DeleteRow name={row.fullName} onDelete={onDelete} />
    </li>
  );
}

/**
 * The CX, as a box that looks like the route tag: type, then Enter or click
 * away to save it; Esc puts it back.
 */
function RouteBox({
  route,
  driver,
  onDone,
}: {
  route: string;
  driver: string;
  onDone: (route: string) => void;
}) {
  const [draft, setDraft] = useState(route);
  const cancelled = useRef(false);
  return (
    <input
      value={draft}
      onChange={(event) => setDraft(event.target.value.toUpperCase())}
      onFocus={() => {
        cancelled.current = false;
      }}
      onBlur={() => {
        const next = draft.trim().toUpperCase();
        if (cancelled.current) {
          setDraft(route);
          return;
        }
        if (next !== route) onDone(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      aria-label={`Route for ${driver}`}
      placeholder="CX"
      autoComplete="off"
      spellCheck={false}
      className="tnum min-h-9 w-[4.75rem] rounded-md border border-brand-line bg-brand-soft px-2 font-mono text-[13px] font-semibold text-brand outline-none transition-colors placeholder:font-sans placeholder:font-medium placeholder:text-brand/45 hover:border-brand focus:border-brand focus:bg-surface"
    />
  );
}

/**
 * A BUD's task on the laptop, typed right under his name. Saves like the CX
 * box: Enter or click away, Esc puts it back. Grows with a long one.
 */
function TaskBox({
  task,
  driver,
  onDone,
}: {
  task: string;
  driver: string;
  onDone: (task: string) => void;
}) {
  const [draft, setDraft] = useState(task);
  const cancelled = useRef(false);
  return (
    <textarea
      value={draft}
      rows={1}
      maxLength={140}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={() => {
        cancelled.current = false;
      }}
      onBlur={() => {
        if (cancelled.current) {
          setDraft(task);
          return;
        }
        const next = draft.replace(/\s+/g, " ").trim();
        if (next !== task) onDone(next);
        else setDraft(task);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      aria-label={`Task for ${driver}`}
      placeholder="What is this BUD doing?"
      autoComplete="off"
      className="field-sizing-content mt-1 block w-full max-w-md resize-none rounded-lg border border-task-line bg-task-soft px-2.5 py-1.5 text-[14px] font-semibold leading-snug text-task outline-none transition-colors placeholder:font-medium placeholder:text-task/60 hover:border-task/60 focus:border-task"
    />
  );
}

/** A BUD's task, read-only: the phone's row and the launched list. */
function TaskBubble({ task, muted = false }: { task: string; muted?: boolean }) {
  return (
    <span
      className={`mt-1 block w-fit max-w-full break-words rounded-lg border px-2 py-1 text-[13px] leading-snug ${
        muted
          ? "border-line font-medium text-ink-muted"
          : task
            ? "border-task-line bg-task-soft font-semibold text-task"
            : "border-dashed border-task-line bg-task-soft/40 font-medium text-task/80"
      }`}
    >
      {task ? <span className="sr-only">Task: </span> : null}
      {task || "No task yet"}
    </span>
  );
}

/**
 * A line of text edited in place, like a repair job's title: opens focused,
 * saves on Enter or click-away, and Esc leaves it as it was. `onDone` gets the
 * new words, or null for nothing to save.
 */
function InlineText({
  value,
  label,
  className = "",
  onDone,
}: {
  value: string;
  label: string;
  className?: string;
  onDone: (next: string | null) => void;
}) {
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  return (
    <input
      // Opened by a click on the words, so straight into it.
      autoFocus
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const next = draft.replace(/\s+/g, " ").trim();
        onDone(cancelled.current || next === "" || next === value ? null : next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      className={`-mx-1.5 block w-[calc(100%+0.75rem)] rounded-md border border-brand bg-surface px-1.5 leading-snug text-ink outline-none ${className}`}
    />
  );
}

/**
 * The laptop's delete, on the row itself: a bin, then Are you sure in its
 * place. The second tap is the one that removes him.
 */
function DeleteRow({ name, onDelete }: { name: string; onDelete: () => void }) {
  const [asking, setAsking] = useState(false);
  if (asking) {
    return (
      <span className="my-auto mr-2 flex shrink-0 items-center gap-1.5">
        <span className="text-[12px] font-semibold text-overdue">Sure?</span>
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Yes, delete ${name}`}
          className="min-h-9 rounded-lg bg-overdue px-2.5 text-[13px] font-bold text-ink-inverse hover:brightness-110"
        >
          Delete
        </button>
        <button
          type="button"
          onClick={() => setAsking(false)}
          className="min-h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] font-semibold text-ink-muted hover:text-ink"
        >
          No
        </button>
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setAsking(true)}
      aria-label={`Delete ${name}`}
      title="Delete"
      className="my-auto mr-2 grid size-9 shrink-0 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-overdue-soft hover:text-overdue"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="size-[18px]"
        aria-hidden="true"
      >
        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
      </svg>
    </button>
  );
}

/** One driver already launched, with the way back up. */
function LaunchedItem({
  row,
  onUndo,
  onOpen,
  onDelete,
}: {
  row: OpenerRow;
  onUndo: () => void;
  onOpen: () => void;
  /** Laptop only. */
  onDelete?: () => void;
}) {
  return (
    <li className="flex items-stretch">
      <span className="grid w-12 shrink-0 place-items-center text-arrived sm:w-14" aria-hidden="true">
        <TickIcon />
      </span>
      <button
        type="button"
        onClick={onOpen}
        className="flex min-h-12 min-w-0 flex-1 items-center gap-2.5 py-2 text-left sm:gap-3"
      >
        <span className="w-10 shrink-0 sm:w-11">
          <WaveBubble wave={row.wave} />
        </span>
        <span className="min-w-0 flex-1">
          <AlertBubble alert={row.alert} muted />
          <span className="block break-words text-[15px] font-medium leading-snug text-ink-muted">
            {row.fullName}
          </span>
          {row.launchedAt ? (
            <span className="tnum block text-[12px] leading-snug text-ink-faint">
              <span className="sr-only">Ticked at </span>
              {stationTimeLabel(row.launchedAt.toDate())}
            </span>
          ) : null}
          {taskOf(row) ? <TaskBubble task={row.task} muted /> : null}
          <Notes notes={row.notes} muted />
        </span>
        <VanTags
          van={row.van}
          route={row.route}
          trainer={row.wave === TRAINER_WAVE}
          muted
        />
      </button>
      <button
        type="button"
        onClick={onUndo}
        aria-label={`Undo: bring ${row.fullName} back up`}
        className="mx-2 my-auto min-h-10 shrink-0 rounded-lg border border-line-strong bg-surface px-2.5 text-[13px] font-semibold text-ink-muted transition-colors hover:text-ink active:bg-sunken sm:px-3"
      >
        Undo
      </button>
      {onDelete ? <DeleteRow name={row.fullName} onDelete={onDelete} /> : null}
    </li>
  );
}

/**
 * The laptop's heads-up, above the name: ⚠️ then the words, in a plain
 * bubble with red writing. Untinted, so it stays apart from the filled
 * fault pills and wave bubbles; red, so a late driver is read first.
 */
function AlertBubble({ alert, muted = false }: { alert: string; muted?: boolean }) {
  if (!alert) return null;
  return (
    <span
      className={`mb-1 inline-flex max-w-full items-start gap-1.5 rounded-lg border bg-surface px-2 py-1 text-[13px] font-semibold leading-snug ${
        muted ? "border-line text-ink-faint" : "border-overdue-line text-overdue"
      }`}
    >
      <span aria-hidden="true">⚠️</span>
      <span className="min-w-0 break-words">{alert}</span>
    </span>
  );
}

/**
 * What the sheet says about him, under the name: "Trainee", then the faults
 * from the last three days exactly as written — "⏰DVIC 53 sec", "🚨 Safety".
 * One small pill each, wrapping, so three of them still fit a phone.
 */
function Notes({ notes, muted = false }: { notes: string[]; muted?: boolean }) {
  if (notes.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {notes.map((note, index) => (
        <span
          key={`${index}-${note}`}
          className={`rounded-md border px-1.5 py-0.5 text-[12px] font-medium leading-tight ${
            muted
              ? "border-line text-ink-faint"
              : note === "Trainee"
                ? "border-brand-line bg-brand-soft text-brand"
                : "border-warn-line bg-warn-soft text-warn"
          }`}
        >
          {note}
        </span>
      ))}
    </span>
  );
}

/**
 * The van, then the route under it on a phone and beside it on a laptop —
 * van first, because the van is what he walks out to.
 */
function VanTags({
  van,
  route,
  trainer = false,
  muted = false,
  warn = false,
}: {
  van: string;
  route: string;
  /** The van has a recall note: tinted soft yellow with a ⚠. */
  warn?: boolean;
  /** A trainer has no van of his own, so no "No van" either. */
  trainer?: boolean;
  muted?: boolean;
}) {
  return (
    <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-1.5">
      {van ? (
        <span
          className={`tnum rounded-lg border px-2 py-1 font-mono text-[14px] font-bold leading-none sm:text-[15px] ${
            muted
              ? "border-line-strong bg-surface/70 text-ink-faint"
              : warn
                ? "border-warn-line bg-warn-soft text-ink"
                : "border-line-strong bg-sunken text-ink"
          }`}
        >
          {warn ? <span className="mr-1 text-warn" aria-hidden="true">⚠</span> : null}
          {van}
        </span>
      ) : trainer ? null : (
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
          No van
        </span>
      )}
      {route ? (
        <span
          className={`tnum rounded-md border px-1.5 py-0.5 font-mono text-[12px] font-semibold leading-none ${
            muted
              ? "border-line text-ink-faint"
              : "border-brand-line bg-brand-soft text-brand"
          }`}
        >
          {route}
        </span>
      ) : null}
    </span>
  );
}

function TickIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-4"
      aria-hidden="true"
    >
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

/**
 * The waves and spare vans — the line everybody needs before the first van
 * rolls. Read-only on the list with an Edit beside it, so a thumb on the
 * phone cannot change it by accident.
 *
 * The waves are not typed either. There is a card for each wave somebody on
 * the list is on, with how many — see waveCounts — and a wave with nobody on
 * it is not there. Only when it starts is typed, in Edit.
 *
 * The extra vans are not typed. Once names are on the list they are every Yes
 * van nobody has, kept up to date as vans are handed out (see extraVans). The
 * opener can still take one off or put one on by hand in Edit.
 */
function OpeningNote({
  waveTimes,
  added,
  removed,
  vans,
  rows,
  ready,
  editable,
  onSave,
}: {
  waveTimes: WaveTime[];
  /** The opener's own changes to the worked-out extra vans. */
  added: string[];
  removed: string[];
  /** The vans database; null when it could not be read. */
  vans: readonly PickableVan[] | null;
  /** The saved list — only names already added count, never the paste box. */
  rows: readonly OpenerRow[];
  ready: boolean;
  /** Laptop only: the phone just shows it. */
  editable: boolean;
  onSave: (next: {
    waveTimes: WaveTime[];
    extraVansAdded: string[];
    extraVansRemoved: string[];
  }) => void;
}) {
  const [editing, setEditing] = useState(false);
  /** Start times being typed, by wave. */
  const [draftTimes, setDraftTimes] = useState<Record<string, string>>({});
  const [draftAdded, setDraftAdded] = useState<string[]>([]);
  const [draftRemoved, setDraftRemoved] = useState<string[]>([]);

  if (!ready) return null;
  const waves = waveCounts(rows);
  const timeOf = (wave: string) => waveTimes.find((line) => line.wave === wave)?.time ?? "";
  /** Extra vans are worked out only once there is a list to work them out from. */
  const extrasLive = rows.length > 0 && vans !== null && vans.length > 0;
  const extras = extrasLive ? extraVans(vans, rows, added, removed) : [];
  if (waves.length === 0 && !extrasLive) return null;

  if (editing) {
    const draftExtras = vans ? extraVans(vans, rows, draftAdded, draftRemoved) : [];
    const listed = new Set(draftExtras.map((van) => van.key));
    const taken = new Set(rows.map((row) => vanKey(row.van)).filter(Boolean));
    const addable = (vans ?? []).filter(
      (van, index, all) =>
        van.key &&
        !van.dealership &&
        !listed.has(van.key) &&
        !taken.has(van.key) &&
        all.findIndex((other) => other.key === van.key) === index,
    );

    const takeOff = (van: ExtraVan) => {
      if (van.added) setDraftAdded((was) => was.filter((written) => vanKey(written) !== van.key));
      else setDraftRemoved((was) => [...was, van.key]);
    };
    const putOn = (written: string) => {
      const key = vanKey(written);
      if (!key) return;
      const wasRemoved = draftRemoved.includes(key);
      setDraftRemoved((was) => was.filter((other) => other !== key));
      // A Yes van he had taken off comes back on its own; anything else is his.
      const record = vans?.find((van) => van.key === key);
      if (wasRemoved && record && vanReady(record)) return;
      setDraftAdded((was) => [...was, written]);
    };

    return (
      <form
        className="space-y-4 rounded-xl border border-brand-line bg-brand-soft/50 px-4 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            waveTimes: waves.map(({ wave }) => ({ wave, time: draftTimes[wave] ?? "" })),
            extraVansAdded: draftAdded,
            extraVansRemoved: draftRemoved,
          });
          setEditing(false);
        }}
      >
        {waves.length > 0 ? (
          <fieldset>
            <legend className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
              Start times
              <span className="ml-2 font-medium normal-case tracking-normal text-ink-faint">
                The waves and driver counts come from the list
              </span>
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {waves.map(({ wave, drivers }) => (
                <label
                  key={wave}
                  className="rounded-lg border border-line-strong bg-surface p-2.5"
                >
                  <span className="tnum flex items-center gap-2 text-[15px] font-semibold text-ink">
                    <WaveBubble wave={wave} size="md" />({drivers})
                  </span>
                  <input
                    value={draftTimes[wave] ?? ""}
                    onChange={(event) => {
                      const time = event.target.value.replace(/[^\d:apmAPM ]/g, "").slice(0, 8);
                      setDraftTimes((was) => ({ ...was, [wave]: time }));
                    }}
                    placeholder="0:00"
                    autoComplete="off"
                    aria-label={`${wave} start time`}
                    className="tnum mt-2 w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-[16px] text-ink outline-none placeholder:text-ink-faint focus:border-brand"
                  />
                </label>
              ))}
            </div>
          </fieldset>
        ) : null}

        <fieldset>
          <legend className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
            Extra vans
            <span className="ml-2 font-medium normal-case tracking-normal text-ink-faint">
              {rows.length > 0
                ? "Every Yes van nobody has — fills itself in"
                : "Fills itself in once names are on the list"}
            </span>
          </legend>
          {vans === null ? (
            <p className="mt-2 text-[13px] text-ink-muted">
              The vans database could not be read, so the extra vans cannot be worked out.
            </p>
          ) : (
            <>
              {rows.length > 0 ? (
                draftExtras.length > 0 ? (
                  <ul aria-label="Extra vans" className="mt-2 flex flex-wrap gap-1.5">
                    {draftExtras.map((van) => (
                      <li key={van.key}>
                        <span
                          className={`tnum inline-flex min-h-10 items-center gap-1 rounded-lg border pl-2.5 font-mono text-[14px] font-bold ${
                            van.note
                              ? "border-warn-line bg-warn-soft text-ink"
                              : "border-line-strong bg-surface text-ink"
                          }`}
                          title={van.note ? `Recall: ${van.note}` : undefined}
                        >
                          {van.note ? <span className="text-warn" aria-hidden="true">⚠</span> : null}
                          {van.van}
                          <button
                            type="button"
                            onClick={() => takeOff(van)}
                            aria-label={`Take ${van.van} off the extra vans`}
                            className="grid min-h-10 w-9 place-items-center rounded-r-lg text-ink-faint transition-colors hover:bg-sunken hover:text-ink"
                          >
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" className="size-3.5" aria-hidden="true">
                              <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[13px] text-ink-muted">Every Yes van is given out.</p>
                )
              ) : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <span className="relative">
                  <select
                    value=""
                    onChange={(event) => {
                      if (event.target.value) putOn(event.target.value);
                    }}
                    aria-label="Add an extra van"
                    className="min-h-10 cursor-pointer appearance-none rounded-lg border border-dashed border-line-strong bg-surface pl-3 pr-8 text-[13px] font-semibold text-ink-muted outline-none transition-colors hover:border-ink-faint focus:border-brand"
                  >
                    <option value="">+ Add van</option>
                    {addable.map((van) => (
                      <option key={van.key} value={van.van}>
                        {van.van}
                        {!van.active ? " · returned (No)" : van.issue ? ` · issue: ${van.issue}` : ""}
                        {van.note ? " · ⚠ Recall" : ""}
                      </option>
                    ))}
                  </select>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none absolute right-2.5 top-1/2 size-3 -translate-y-1/2 text-ink-faint" aria-hidden="true">
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </span>
                {draftAdded.length > 0 || draftRemoved.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftAdded([]);
                      setDraftRemoved([]);
                    }}
                    className="min-h-10 rounded-lg px-2 text-[13px] font-semibold text-brand hover:underline"
                  >
                    Reset to automatic
                  </button>
                ) : null}
              </div>
            </>
          )}
        </fieldset>

        <div className="flex gap-2">
          <Button type="submit" variant="primary">
            Done
          </Button>
          <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  const startEditing = () => {
    setDraftTimes(Object.fromEntries(waveTimes.map((line) => [line.wave, line.time])));
    setDraftAdded(added);
    setDraftRemoved(removed);
    setEditing(true);
  };

  return (
    <section className="flex items-start gap-3 rounded-xl border border-brand-line bg-brand-soft px-4 py-3">
      <dl className="min-w-0 flex-1 space-y-2.5">
        {waves.length > 0 ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brand">
              Waves · {waves.length}
            </dt>
            <dd>
              <ul aria-label="Waves" className="mt-1.5 flex flex-wrap gap-1.5">
                {waves.map(({ wave, drivers }) => (
                  <li
                    key={wave}
                    className="tnum flex min-h-10 items-center gap-1.5 rounded-lg border border-brand-line bg-surface px-2.5 text-[16px] font-semibold leading-none text-ink"
                  >
                    <WaveBubble wave={wave} size="md" />
                    <span>
                      ({drivers}
                      <span className="sr-only"> drivers</span>)
                    </span>
                    {timeOf(wave) ? (
                      <span>
                        <span className="text-ink-muted">@ </span>
                        {timeOf(wave)}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </dd>
          </div>
        ) : null}
        {extrasLive ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brand">
              Extra vans{extras.length > 0 ? ` · ${extras.length}` : ""}
            </dt>
            <dd className="mt-1">
              {extras.length > 0 ? (
                <ul aria-label="Extra vans" className="flex flex-wrap gap-1.5">
                  {extras.map((van) => (
                    <li
                      key={van.key}
                      title={van.note ? `Recall: ${van.note}` : undefined}
                      className={`tnum inline-flex min-h-8 items-center gap-1 rounded-md border px-2 font-mono text-[14px] font-bold leading-none ${
                        van.note
                          ? "border-warn-line bg-warn-soft text-ink"
                          : "border-brand-line bg-surface text-ink"
                      }`}
                    >
                      {van.note ? (
                        <span className="text-warn" aria-label={`Recall: ${van.note}`}>⚠</span>
                      ) : null}
                      {van.van}
                    </li>
                  ))}
                </ul>
              ) : (
                <span className="text-[14px] font-semibold text-ink-muted">None — every Yes van is given out</span>
              )}
            </dd>
          </div>
        ) : null}
      </dl>
      {editable ? (
        <button
          type="button"
          onClick={startEditing}
          className="-mr-1 min-h-10 shrink-0 rounded-lg px-2.5 text-[13px] font-semibold text-brand hover:bg-brand-soft"
        >
          Edit
        </button>
      ) : null}
    </section>
  );
}

/**
 * The paste box. Open by default on a laptop, where the sheet is; one tap
 * away on the phone, where the list is worked rather than built.
 *
 * Shows exactly what each line became before anything is saved, and says
 * which names are already on the list — pasting the whole sheet again after
 * W1 was added to it adds W1 and nothing else.
 *
 * The sheet comes without vans now: each new line has a wave dropdown, a CX
 * box and a van dropdown to fill in before adding. A van that is in the paste
 * still comes across, flagged if it should not go out.
 */
function PastePanel({
  defaultOpen,
  empty,
  existingKeys,
  rows,
  vans,
  onAdd,
}: {
  defaultOpen: boolean;
  empty: boolean;
  existingKeys: ReadonlySet<string>;
  /** Who is on the list already, so a van they have is not offered twice. */
  rows: OpenerRow[];
  vans: readonly PickableVan[] | null;
  onAdd: (lines: OpenerLine[]) => Promise<number>;
}) {
  const [openChoice, setOpenChoice] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  /** What was changed in the preview, by name — kept while the paste is edited. */
  const [changes, setChanges] = useState<Record<string, Partial<OpenerLine>>>({});

  const open = openChoice ?? (defaultOpen || empty);
  const parsed = useMemo(
    () =>
      parseOpenerPaste(text).map((line) => {
        const line2 = { ...line, ...changes[nameKey(line.name)] };
        return line2.wave === TRAINER_WAVE ? { ...line2, van: "" } : line2;
      }),
    [text, changes],
  );
  const fresh = parsed.filter((line) => !existingKeys.has(nameKey(line.name)));

  /** Everyone's van — on the list and in this paste — with who has it. */
  const holders = useMemo(
    () => [
      ...rows.map((row) => ({ id: row.id, van: row.van, fullName: row.fullName })),
      ...fresh.map((line) => ({
        id: `paste:${nameKey(line.name)}`,
        van: line.van,
        fullName: line.name,
      })),
    ],
    [rows, fresh],
  );

  function change(line: OpenerLine, next: Partial<OpenerLine>) {
    const key = nameKey(line.name);
    setChanges((was) => ({ ...was, [key]: { ...was[key], ...next } }));
  }

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => setOpenChoice(true)} className="min-h-11 rounded-xl">
          Paste from Excel
        </Button>
        {done ? <span className="text-[13px] font-semibold text-arrived">{done}</span> : null}
      </div>
    );
  }

  return (
    <section className="space-y-3 rounded-xl border border-line bg-surface px-4 py-4 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <label
          htmlFor="opener-paste"
          className="text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
        >
          Paste from Excel
        </label>
        <span className="text-[12px] text-ink-faint">route · wave · name · faults (van optional)</span>
      </div>
      <textarea
        id="opener-paste"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setDone(null);
          if (!event.target.value.trim()) setChanges({});
        }}
        rows={text ? 6 : 4}
        spellCheck={false}
        placeholder={"CX61\tW0\tDominic Fantini\nTX98\tCycle 0\tEric Bowyer"}
        className="w-full rounded-lg border border-line-strong bg-surface px-3 py-2.5 font-mono text-[14px] leading-relaxed text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />

      {parsed.length > 0 ? (
        <div className="space-y-2">
          <p className="text-[13px] text-ink-muted">
            Read <strong className="text-ink">{parsed.length}</strong>{" "}
            {parsed.length === 1 ? "driver" : "drivers"}
            {parsed.length > fresh.length
              ? ` · ${parsed.length - fresh.length} already on the list`
              : ""}
          </p>
          <ul
            aria-label="What will be added"
            className="max-h-[28rem] divide-y divide-line overflow-y-auto rounded-lg border border-line"
          >
            {parsed.map((line) => {
              const key = nameKey(line.name);
              const already = existingKeys.has(key);
              if (already) {
                return (
                  <li key={key} className="flex items-center gap-3 px-3 py-2 opacity-45">
                    <span className="w-16 shrink-0">
                      {line.wave ? <WaveBubble wave={line.wave} /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium">{line.name}</span>
                    <span className="shrink-0 text-[12px] font-semibold text-ink-muted">already on</span>
                  </li>
                );
              }
              return (
                <li key={key} className="flex items-center gap-3 px-3 py-1.5">
                  <span className="w-16 shrink-0">
                    <WavePicker
                      wave={line.wave}
                      label={line.name}
                      onChange={(wave) =>
                        change(line, { wave: wave ? (normalizeWave(wave) ?? wave) : null })
                      }
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{line.name}</span>
                    {!line.wave ? (
                      <span className="block text-[11px] font-semibold text-warn">No wave</span>
                    ) : null}
                    {line.notes && line.notes.length > 0 ? (
                      <span className="block truncate text-[12px] text-ink-muted">
                        {line.notes.join(" · ")}
                      </span>
                    ) : null}
                  </span>
                  <input
                    value={line.route ?? ""}
                    onChange={(event) => change(line, { route: event.target.value.toUpperCase() })}
                    aria-label={`Route for ${line.name}`}
                    placeholder="CX"
                    autoComplete="off"
                    spellCheck={false}
                    className="tnum min-h-9 w-[4.75rem] shrink-0 rounded-md border border-brand-line bg-brand-soft px-2 font-mono text-[13px] font-semibold text-brand outline-none transition-colors placeholder:font-sans placeholder:font-medium placeholder:text-brand/45 hover:border-brand focus:border-brand focus:bg-surface"
                  />
                  {line.wave === TRAINER_WAVE ? (
                    <span className="w-[9.5rem] shrink-0 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-faint">
                      Trainer
                    </span>
                  ) : (
                    <VanSelect
                      value={line.van}
                      vans={vans}
                      owners={vanOwners(holders, `paste:${key}`)}
                      driver={line.name}
                      variant="tag"
                      onChange={(van) => change(line, { van })}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          size="lg"
          loading={saving}
          disabled={fresh.length === 0}
          onClick={async () => {
            setSaving(true);
            const added = await onAdd(fresh);
            setSaving(false);
            if (added > 0) {
              setText("");
              setChanges({});
              setDone(`Added ${added} to the list.`);
              setOpenChoice(defaultOpen ? null : false);
            }
          }}
        >
          {fresh.length > 0
            ? `Add ${fresh.length} to the list`
            : parsed.length > 0
              ? "Everyone is already on"
              : "Add to the list"}
        </Button>
        {!empty ? (
          <Button
            variant="ghost"
            onClick={() => {
              setText("");
              setChanges({});
              setOpenChoice(false);
            }}
          >
            Close
          </Button>
        ) : null}
        {done ? <span className="text-[13px] font-semibold text-arrived">{done}</span> : null}
      </div>
    </section>
  );
}
