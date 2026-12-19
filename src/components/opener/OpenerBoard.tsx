"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { OpenerAlertSheet } from "@/components/opener/OpenerAlertSheet";
import { OpenerRowSheet, type OpenerRowDraft } from "@/components/opener/OpenerRowSheet";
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
  useOpenerRows,
  useOpening,
} from "@/lib/db/openings";
import { setOpenerDoor } from "@/lib/door";
import { useAuth } from "@/lib/auth/AuthProvider";
import { useEntries } from "@/lib/db/entries";
import { useOpenerVanSync } from "@/lib/db/openerVans";
import { useTonightSession } from "@/lib/db/sessions";
import { nameKey } from "@/lib/names";
import {
  compareVans,
  parseOpenerPaste,
  TRAINER_WAVE,
  waveRank,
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
  { key: "name", label: "Name" },
  { key: "wave", label: "Wave" },
  { key: "van", label: "Van" },
];

/** Long enough to see the tick land, short enough not to read as stuck. */
const LINGER_MS = 1200;

/**
 * A laptop: a mouse and a screen wide enough to paste on. Building the list —
 * the paste box, cycle times and extra vans, notes — happens only here. The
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

/** Every word somewhere on the row: "w1", "rt.84", "84", "jennifer", "cx61". */
function matches(row: OpenerRow, words: string[]) {
  if (words.length === 0) return true;
  const haystack = `${row.wave ?? ""} ${row.fullName} ${row.van} ${row.route} ${row.notes.join(" ")} ${row.alert}`.toLowerCase();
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
   * than waiting for the closer's phone to open — on the closer's key only,
   * the one the sheet lets write a van. See lib/db/openerVans.
   */
  const auth = useAuth();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const canSyncVans = auth.status === "signedIn" && auth.role === "closer";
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

  const [sort, setSort] = useState<SortKey>("wave");
  const [query, setQuery] = useState("");
  /** The Stand Up Meeting notes, folded away until asked for. */
  const [sumOpen, setSumOpen] = useState(false);
  const [editing, setEditing] = useState<OpenerRow | "new" | null>(null);
  const [noting, setNoting] = useState(false);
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

  async function saveDraft(draft: OpenerRowDraft) {
    const target = editing;
    setEditing(null);
    setError(null);
    try {
      if (target === "new") {
        const added = await addOpenerRows(
          nightKey,
          [{ wave: draft.wave, name: draft.fullName, van: draft.van, route: draft.route }],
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
        cycleTimes={opening?.cycleTimes ?? ""}
        waveTimes={opening?.waveTimes ?? []}
        extraVans={opening?.extraVans ?? ""}
        ready={opening !== null}
        editable={laptop}
        onSave={(next) =>
          saveOpening(nightKey, next, uid).catch((err) =>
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

        <div className="flex items-center gap-2">
        <div
          role="radiogroup"
          aria-label="Sort by"
          className="flex min-w-0 flex-1 items-center gap-1.5"
        >
          <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
            Sort
          </span>
          {SORTS.map((option) => (
            <button
              key={option.key}
              type="button"
              role="radio"
              aria-checked={sort === option.key}
              onClick={() => setSort(option.key)}
              className={`min-h-9 rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${
                sort === option.key
                  ? "border-ink bg-ink text-ink-inverse"
                  : "border-line-strong bg-surface text-ink-muted hover:text-ink"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
          <button
            type="button"
            onClick={() => setSumOpen(!sumOpen)}
            aria-expanded={sumOpen}
            aria-controls="sum-panel"
            className={`flex min-h-9 shrink-0 items-center gap-1 rounded-full border px-3.5 text-[13px] font-bold tracking-wide transition-colors ${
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

        {sumOpen ? <SumPanel id="sum-panel" /> : null}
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
              {toLaunch.map((row) => (
                <OpenerItem
                  key={row.id}
                  row={row}
                  leaving={lingering.has(row.id)}
                  onTick={() => tick(row, true)}
                  onOpen={() => setEditing(row)}
                  onDelete={laptop ? () => remove(row) : undefined}
                />
              ))}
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

      <div className="pt-4">
        {/* Back to the main menu, where he picks the next screen — usually
            Repairs. Signs out: the main menu is the door picker, and the
            opener's key is the closer's, which is not the screen he wants. */}
        <button
          type="button"
          disabled={leaving}
          onClick={async () => {
            setLeaving(true);
            setOpenerDoor(false);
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
          Back to the main menu to pick where next. The list stays here until 4 AM.
        </p>
      </div>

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
          onSave={saveDraft}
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
  leaving,
  onTick,
  onOpen,
  onDelete,
}: {
  row: OpenerRow;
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
        <span className="w-9 shrink-0 sm:w-11">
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
          <Notes notes={row.notes} />
        </span>
        <VanTags van={row.van} route={row.route} trainer={row.wave === TRAINER_WAVE} />
      </button>
      {onDelete ? <DeleteRow name={row.fullName} onDelete={onDelete} /> : null}
    </li>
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
        <span className="w-9 shrink-0 sm:w-11">
          <WaveBubble wave={row.wave} />
        </span>
        <span className="min-w-0 flex-1">
          <AlertBubble alert={row.alert} muted />
          <span className="block break-words text-[15px] font-medium leading-snug text-ink-muted">
            {row.fullName}
          </span>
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
}: {
  van: string;
  route: string;
  /** A trainer has no van of his own, so no "No van" either. */
  trainer?: boolean;
  muted?: boolean;
}) {
  return (
    <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-1.5">
      {van ? (
        <span
          className={`tnum rounded-lg border border-line-strong px-2 py-1 font-mono text-[14px] font-bold leading-none sm:text-[15px] ${
            muted ? "bg-surface/70 text-ink-faint" : "bg-sunken text-ink"
          }`}
        >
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

/** The waves the cycle-times form has a box for, in launch order. */
const FORM_WAVES = ["C0", "W0", "W1", "W2", "W3"] as const;

/** One draft per form wave, filled from what is saved. */
function draftWaves(saved: WaveTime[]): WaveTime[] {
  return FORM_WAVES.map(
    (wave) =>
      saved.find((line) => line.wave === wave) ?? { wave, routes: "", time: "" },
  );
}

/**
 * Cycle times and spare vans — the line everybody needs before the first van
 * rolls. Read-only on the list with an Edit beside it, so a thumb on the
 * phone cannot change it by accident.
 *
 * The cycle times are a form: a routes box and a start box per wave. A wave
 * left empty is not running today and never shows. On the list each wave is
 * its own line — the bubble, the routes in brackets, @ the start.
 */
function OpeningNote({
  cycleTimes,
  waveTimes,
  extraVans,
  ready,
  editable,
  onSave,
}: {
  /** The old free-text line, for a night saved before the form. */
  cycleTimes: string;
  waveTimes: WaveTime[];
  extraVans: string;
  ready: boolean;
  /** Laptop only. Elsewhere it shows when filled in and is gone when not. */
  editable: boolean;
  onSave: (next: {
    cycleTimes: string;
    waveTimes: WaveTime[];
    extraVans: string;
  }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draftWaveTimes, setDraftWaveTimes] = useState<WaveTime[]>([]);
  const [draftVans, setDraftVans] = useState("");

  if (!ready) return null;
  const hasTimes = waveTimes.length > 0 || cycleTimes !== "";
  if (!editable && !hasTimes && !extraVans) return null;

  if (editing) {
    const setLine = (wave: string, patch: Partial<WaveTime>) =>
      setDraftWaveTimes((lines) =>
        lines.map((line) => (line.wave === wave ? { ...line, ...patch } : line)),
      );

    return (
      <form
        className="space-y-4 rounded-xl border border-brand-line bg-brand-soft/50 px-4 py-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            // The form replaces the old free-text line for good.
            cycleTimes: "",
            waveTimes: draftWaveTimes,
            extraVans: draftVans,
          });
          setEditing(false);
        }}
      >
        <fieldset>
          <legend className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
            Cycle times
            <span className="ml-2 font-medium normal-case tracking-normal text-ink-faint">
              Leave a wave empty if it is not running today
            </span>
          </legend>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {draftWaveTimes.map((line) => (
              <div
                key={line.wave}
                className="rounded-lg border border-line-strong bg-surface p-2.5"
              >
                <WaveBubble wave={line.wave} size="md" />
                <div className="mt-2 flex gap-1.5">
                  <label className="min-w-0 flex-1">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                      Routes
                    </span>
                    <input
                      value={line.routes}
                      onChange={(event) =>
                        setLine(line.wave, {
                          routes: event.target.value.replace(/\D/g, "").slice(0, 3),
                        })
                      }
                      inputMode="numeric"
                      placeholder="#"
                      autoComplete="off"
                      aria-label={`${line.wave} routes`}
                      className="tnum mt-0.5 w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-[16px] text-ink outline-none placeholder:text-ink-faint focus:border-brand"
                    />
                  </label>
                  <label className="min-w-0 flex-[1.4]">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
                      Starts
                    </span>
                    <input
                      value={line.time}
                      onChange={(event) =>
                        setLine(line.wave, {
                          time: event.target.value.replace(/[^\d:apmAPM ]/g, "").slice(0, 8),
                        })
                      }
                      placeholder="0:00"
                      autoComplete="off"
                      aria-label={`${line.wave} start time`}
                      className="tnum mt-0.5 w-full rounded-md border border-line-strong bg-surface px-2 py-1.5 text-[16px] text-ink outline-none placeholder:text-ink-faint focus:border-brand"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          {cycleTimes ? (
            <p className="mt-2 text-[12.5px] text-ink-muted">
              Was: <span className="font-semibold">{cycleTimes}</span> — saving
              the form replaces it.
            </p>
          ) : null}
        </fieldset>
        <NoteField
          id="extra-vans"
          label="Extra vans available"
          value={draftVans}
          onChange={setDraftVans}
          placeholder="RT.91, RS.07"
        />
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
    setDraftWaveTimes(draftWaves(waveTimes));
    setDraftVans(extraVans);
    setEditing(true);
  };

  if (!hasTimes && !extraVans) {
    return (
      <button
        type="button"
        onClick={startEditing}
        className="flex min-h-12 w-full items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 text-left text-[14px] font-semibold text-ink-muted transition-colors hover:text-ink"
      >
        + Add cycle times and extra vans
      </button>
    );
  }

  return (
    <section className="flex items-start gap-3 rounded-xl border border-brand-line bg-brand-soft px-4 py-3">
      <dl className="min-w-0 flex-1 space-y-2">
        {hasTimes ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brand">
              Cycle times
            </dt>
            {waveTimes.length > 0 ? (
              <dd>
                <ul className="mt-1 space-y-1.5">
                  {waveTimes.map((line) => (
                    <li
                      key={line.wave}
                      className="tnum flex items-center gap-2 text-[16px] font-semibold leading-none text-ink"
                    >
                      <WaveBubble wave={line.wave} size="md" />
                      {line.routes ? <span>({line.routes})</span> : null}
                      {line.time ? (
                        <span>
                          <span className="text-ink-muted">@</span>
                          {line.time}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </dd>
            ) : (
              <dd className="tnum whitespace-pre-wrap text-[15px] font-semibold leading-snug text-ink">
                {cycleTimes}
              </dd>
            )}
          </div>
        ) : null}
        {extraVans ? (
          <div>
            <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-brand">
              Extra vans
            </dt>
            <dd className="tnum whitespace-pre-wrap text-[15px] font-semibold leading-snug text-ink">
              {extraVans}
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

function NoteField({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
}) {
  return (
    <div>
      <label
        htmlFor={id}
        className="block text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted"
      >
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="mt-1 w-full rounded-lg border border-line-strong bg-surface px-3 py-2.5 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />
    </div>
  );
}

/**
 * The paste box. Open by default on a laptop, where the sheet is; one tap
 * away on the phone, where the list is worked rather than built.
 *
 * Shows exactly what each line became before anything is saved, and says
 * which names are already on the list — pasting the whole sheet again after
 * W1 was added to it adds W1 and nothing else.
 */
function PastePanel({
  defaultOpen,
  empty,
  existingKeys,
  onAdd,
}: {
  defaultOpen: boolean;
  empty: boolean;
  existingKeys: ReadonlySet<string>;
  onAdd: (lines: ReturnType<typeof parseOpenerPaste>) => Promise<number>;
}) {
  const [openChoice, setOpenChoice] = useState<boolean | null>(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const open = openChoice ?? (defaultOpen || empty);
  const parsed = useMemo(() => parseOpenerPaste(text), [text]);
  const fresh = parsed.filter((line) => !existingKeys.has(nameKey(line.name)));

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
        <span className="text-[12px] text-ink-faint">route · wave · name · van · faults</span>
      </div>
      <textarea
        id="opener-paste"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setDone(null);
        }}
        rows={text ? 6 : 4}
        spellCheck={false}
        placeholder={"CX61\tW0\tDominic Fantini\tRT.84 (XL)\nTX98\tCycle 0\tEric Bowyer\tBR.23 (XL)"}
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
          <ul className="max-h-64 divide-y divide-line overflow-y-auto rounded-lg border border-line">
            {parsed.map((line) => {
              const already = existingKeys.has(nameKey(line.name));
              return (
                <li
                  key={nameKey(line.name)}
                  className={`flex items-center gap-3 px-3 py-2 ${already ? "opacity-45" : ""}`}
                >
                  <span className="w-10 shrink-0">
                    {line.wave ? (
                      <WaveBubble wave={line.wave} />
                    ) : (
                      <span className="text-[11px] font-semibold text-warn">No wave</span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-medium">{line.name}</span>
                    {!already && line.notes && line.notes.length > 0 ? (
                      <span className="block truncate text-[12px] text-ink-muted">
                        {line.notes.join(" · ")}
                      </span>
                    ) : null}
                  </span>
                  <span className="tnum shrink-0 font-mono text-[12px] text-ink-muted">
                    {already ? "already on" : line.van || "no van"}
                  </span>
                  {!already && line.route ? (
                    <span className="tnum w-16 shrink-0 text-right font-mono text-[12px] font-semibold text-brand">
                      {line.route}
                    </span>
                  ) : null}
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
