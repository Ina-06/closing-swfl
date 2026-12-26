"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { Segmented } from "@/components/ui/Segmented";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ErrorNote, Label, SoftWarning, TextArea, TextInput } from "@/components/ui/Field";
import { FLAGS, FLAG_TITLE } from "@/components/ui/FlagToggle";
import {
  RosterRow,
  withWave,
  type RosterDraft,
} from "@/components/dispatch/RosterRow";
import { addDriver } from "@/lib/db/drivers";
import { useOpenerRows } from "@/lib/db/openings";
import { createSession, saveRoster, syncRosterFlags } from "@/lib/db/sessions";
import { onlyDvic } from "@/lib/trackRecord";
import { findSuggestion, nameKey, parseRoster } from "@/lib/names";
import {
  compareVans,
  flagsForWave,
  missedPostDvic,
  parseOpenerPaste,
  TRAINER_WAVE,
  waveRank,
  type OpenerLine,
} from "@/lib/waves";
import type { Driver, OpenerRow, RosterEntry, Session } from "@/lib/types";

let draftCounter = 0;
function newDraft(
  name: string,
  flags: Partial<RosterDraft["flags"]> = {},
  wave: string | null = null,
  van = "",
  route = "",
  openerName = "",
  openerWave: string | null = wave,
  postDvicMissed = false,
  openerVan: string | null = null,
  openerRoute: string | null = null,
  dvic = "",
): RosterDraft {
  draftCounter += 1;
  return {
    id: `row-${draftCounter}`,
    name,
    flags: { bud: false, trn: false, res: false, ...flags },
    wave,
    openerWave,
    openerVan,
    openerRoute,
    van,
    route,
    openerName,
    postDvicMissed,
    dvic,
  };
}

/** TRN, RES and BUD in the wave column are the dispatch sheet's flags, ticked. */
function flagsFromWave(wave: string | null): Partial<RosterDraft["flags"]> {
  return flagsForWave(wave);
}

/**
 * What a paste into the roster box says, in either shape it arrives in.
 *
 * The opener's sheet — route, wave, name, van, faults, out of Excel — read by
 * the very same reader the opener's paste box uses, so TRN, BUD, routes and
 * vans come across the same way. That is used when most lines carry a wave
 * or a route; otherwise it is a plain list of names out of Cortex, read the
 * way it always has been. Most rather than any, so a Cortex line that happens
 * to start with something wave-like cannot turn a whole name list into vans.
 */
function readPaste(text: string): OpenerLine[] {
  const sheet = parseOpenerPaste(text);
  const structured = sheet.filter((line) => line.wave || line.route).length;
  if (sheet.length > 0 && structured * 2 >= sheet.length) {
    // Copied without the faults column, it has nothing to say about Post DVIC.
    return sheet.some((line) => line.notes?.length)
      ? sheet
      : sheet.map((line) => ({ ...line, notes: undefined }));
  }
  return parseRoster(text).map((name) => ({ name, wave: null, van: "" }));
}

/** Opener rows in the shape a paste reads as. */
function openingLines(opening: OpenerRow[]): OpenerLine[] {
  return opening.map((row) => ({
    name: row.fullName,
    wave: row.wave,
    van: row.van,
    route: row.route,
    notes: row.notes,
  }));
}

/** Every spelling a roster row answers to: its name, and the opener's. */
function rowKeys(row: RosterDraft): string[] {
  return [nameKey(row.name), nameKey(row.openerName)].filter(Boolean);
}

/**
 * The opener's list — or a sheet pasted by hand — folded into the roster
 * being edited.
 *
 * Everyone on the opening comes across, launched or not — a driver nobody
 * ticked may still have gone out, and one who never turned up is exactly the
 * name dispatch needs to see to find a replacement. Removing him is a tap in
 * the review list.
 *
 * Only names not already on the roster are added — under either spelling: a
 * name corrected to the database's ("Did you mean…") still remembers how the
 * opening wrote it, so pulling again cannot add him a second time. A name
 * already here keeps everything the dispatcher has done to it; it only gains
 * a wave, a van or a route if it had none — or follows the opener to a new one
 * after a swap, as long as nobody here had changed it (see followOpener).
 */
type ReviewSort = "name" | "wave" | "van" | "unmatched" | "added";

const REVIEW_SORTS: { key: ReviewSort; label: string }[] = [
  { key: "wave", label: "Wave" },
  { key: "name", label: "Name" },
  { key: "van", label: "Van" },
  { key: "unmatched", label: "Not matched" },
  { key: "added", label: "As added" },
];

/**
 * A van or route after a pull: the opener's, when this one is still what the
 * last pull brought or was never filled in. Anything typed here stays.
 */
function followOpener(here: string, lastPulled: string | null, now: string): string {
  const untouched = lastPulled !== null && here.trim() === lastPulled.trim();
  return untouched || !here.trim() ? now : here;
}

/**
 * `live` is the opening itself rather than a pasted sheet. Only the opening
 * can move a van or a route already here: a sheet often comes without vans,
 * and that says nothing about them.
 */
function mergeLines(rows: RosterDraft[], lines: OpenerLine[], live: boolean) {
  const linesByKey = new Map<string, OpenerLine>();
  for (const line of lines) {
    const key = nameKey(line.name);
    if (key && !linesByKey.has(key)) linesByKey.set(key, line);
  }

  let filled = 0;
  const updated = rows.map((row) => {
    const from = rowKeys(row)
      .map((key) => linesByKey.get(key))
      .find((line) => line !== undefined);
    if (!from) return row;
    // The opener changed his wave since the last pull: that wave comes across,
    // with its tag, over whatever was here. Changed only here, on the
    // dispatcher's side, it stays — the opener still saying the old wave is
    // not news. A blank wave on the opening never wipes one out.
    const openerMoved = from.wave !== null && from.wave !== row.openerWave;
    const followed =
      row.wave === null || openerMoved ? withWave(row, from.wave) : row;
    const wave = followed.wave;
    const van = followOpener(row.van, live ? row.openerVan : null, from.van);
    const route = followOpener(
      row.route,
      live ? row.openerRoute : null,
      from.route ?? "",
    );
    const openerVan = live ? from.van : row.openerVan;
    const openerRoute = live ? (from.route ?? "") : row.openerRoute;
    const openerName =
      row.openerName ||
      (nameKey(from.name) !== nameKey(row.name) ? from.name : "");
    // A trainer, rescuer or BUD on the opening is ticked as one here, even on
    // a name that was already on the roster. Ticks only ever go on: a box the
    // dispatcher unticked on a name the opening says nothing about stays off.
    // Only while the row follows the opener: a TRN the dispatcher moved to W0
    // must not have TRN ticked again by the next pull.
    const flags =
      wave === from.wave
        ? { ...followed.flags, ...flagsFromWave(from.wave) }
        : followed.flags;
    const openerWave = from.wave ?? row.openerWave;
    // The opening's word on it, on or off. A plain list of names has none, and
    // says nothing about a flag already here.
    const postDvicMissed = from.notes
      ? missedPostDvic(from.notes)
      : row.postDvicMissed;
    const dvic = from.notes ? onlyDvic(from.notes).join(", ") : row.dvic;
    const flagsChanged = FLAGS.some((flag) => flags[flag] !== row.flags[flag]);
    if (
      wave === row.wave &&
      van === row.van &&
      route === row.route &&
      openerName === row.openerName &&
      openerWave === row.openerWave &&
      openerVan === row.openerVan &&
      openerRoute === row.openerRoute &&
      postDvicMissed === row.postDvicMissed &&
      dvic === row.dvic &&
      !flagsChanged
    ) {
      return row;
    }
    if (
      wave !== row.wave ||
      van !== row.van ||
      route !== row.route ||
      postDvicMissed !== row.postDvicMissed ||
      flagsChanged
    ) {
      filled += 1;
    }
    return {
      ...row,
      wave,
      openerWave,
      openerVan,
      openerRoute,
      van,
      route,
      openerName,
      flags,
      postDvicMissed,
      dvic,
    };
  });

  const seen = new Set(updated.flatMap(rowKeys));
  const added = lines
    .filter((line) => {
      const key = nameKey(line.name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((line) =>
      newDraft(
        line.name,
        flagsFromWave(line.wave),
        line.wave,
        line.van,
        line.route ?? "",
        "",
        line.wave,
        missedPostDvic(line.notes ?? []),
        live ? line.van : null,
        live ? (line.route ?? "") : null,
        onlyDvic(line.notes ?? []).join(", "),
      ),
    );

  return { rows: [...updated, ...added], added: added.length, filled };
}

/** How many opener names are not on the roster yet, under either spelling. */
function newOnOpening(rows: RosterDraft[], opening: OpenerRow[]) {
  const have = new Set(rows.flatMap(rowKeys));
  return opening.filter((line) => line.nameKey && !have.has(line.nameKey)).length;
}

/**
 * The dispatcher's first screen of the night: paste the roster out of Cortex,
 * check what it matched, start the night.
 *
 * Nothing is written to Firestore until the last button. Up to that point the
 * whole roster is local state the dispatcher can edit freely.
 */
export function RosterSetup({
  nightKey,
  drivers,
  uid,
  existing,
  onDone,
  onCancel,
}: {
  nightKey: string;
  drivers: Driver[];
  uid: string;
  /** Present when re-opening the roster on a session that already exists. */
  existing?: Session;
  onDone: () => void;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState<"paste" | "review">(
    existing ? "review" : "paste",
  );
  const [pasted, setPasted] = useState("");
  const [managedBy, setManagedBy] = useState(existing?.managedBy ?? "");
  const [rows, setRows] = useState<RosterDraft[]>(() =>
    existing
      ? existing.roster.map((entry) =>
          newDraft(
            entry.fullName,
            {
              bud: entry.isBud,
              trn: entry.isTrainer,
              res: entry.isRescuer,
            },
            entry.wave,
            entry.van,
            entry.route,
            entry.openerName,
            entry.openerWave,
            entry.postDvicMissed,
            entry.openerVan,
            entry.openerRoute,
            entry.dvic,
          ),
        )
      : [],
  );
  const [addingId, setAddingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pulled, setPulled] = useState<string | null>(null);
  const [morePasted, setMorePasted] = useState("");
  const [pasteMoreOpen, setPasteMoreOpen] = useState(false);
  const { rows: opening, loading: openingLoading } = useOpenerRows(nightKey);

  function pullOpening(base: RosterDraft[]) {
    addLines(base, openingLines(opening), "the opening", true);
  }

  function addLines(
    base: RosterDraft[],
    lines: OpenerLine[],
    source: string,
    live = false,
  ) {
    const merged = mergeLines(base, lines, live);
    setRows(merged.rows);
    setError(null);
    setPulled(
      merged.added === 0 && merged.filled === 0
        ? `Nothing new from ${source}.`
        : [
            merged.added > 0
              ? `Added ${merged.added} from ${source}`
              : null,
            merged.filled > 0
              ? `filled in the wave, van, route, TRN/RES/BUD or Post DVIC on ${merged.filled}`
              : null,
          ]
            .filter(Boolean)
            .join(", ") + ".",
    );
  }

  const driverByKey = useMemo(() => {
    const map = new Map<string, Driver>();
    for (const driver of drivers) map.set(driver.nameKey, driver);
    return map;
  }, [drivers]);

  /**
   * Matching is derived, never stored. Adding a driver to the database or
   * fixing a spelling re-resolves the row on the next render, so there is no
   * stale "unrecognised" state to clear by hand.
   */
  const resolved = useMemo(
    () =>
      rows.map((row) => {
        const match = driverByKey.get(nameKey(row.name)) ?? null;
        return {
          row,
          match,
          suggestion: match ? null : findSuggestion(row.name, drivers),
          // Flags are whatever the dispatcher set on this row. Nothing on the
          // driver record overrides them — who is a BUD, training or on
          // rescues is a fact about tonight.
          flags: row.flags,
        };
      }),
    [rows, driverByKey, drivers],
  );

  const unmatched = resolved.filter((item) => !item.match);

  const [reviewSort, setReviewSort] = useState<ReviewSort>("wave");
  const [reviewQuery, setReviewQuery] = useState("");
  const shown = useMemo(() => {
    const words = reviewQuery.toLowerCase().split(/\s+/).filter(Boolean);
    const byName = (a: (typeof resolved)[number], b: (typeof resolved)[number]) =>
      a.row.name.localeCompare(b.row.name, undefined, { sensitivity: "base" });
    const compare: Record<
      ReviewSort,
      ((a: (typeof resolved)[number], b: (typeof resolved)[number]) => number) | null
    > = {
      added: null,
      name: byName,
      wave: (a, b) => waveRank(a.row.wave) - waveRank(b.row.wave) || byName(a, b),
      van: (a, b) => compareVans(a.row.van, b.row.van) || byName(a, b),
      // The ones still to sort out first.
      unmatched: (a, b) =>
        Number(Boolean(a.match)) - Number(Boolean(b.match)) || byName(a, b),
    };
    const list = resolved.filter((item) => {
      const haystack = `${item.row.name} ${item.row.openerName} ${item.row.van} ${item.row.route} ${item.row.wave ?? ""}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    });
    const by = compare[reviewSort];
    return by ? [...list].sort(by) : list;
  }, [resolved, reviewQuery, reviewSort]);
  const counts = {
    bud: resolved.filter((item) => item.flags.bud).length,
    trn: resolved.filter((item) => item.flags.trn).length,
    res: resolved.filter((item) => item.flags.res).length,
  };

  function updateRow(id: string, next: RosterDraft) {
    setRows((current) =>
      current.map((row) => {
        if (row.id !== id) return row;
        // A name off the opening or the sheet, being corrected: remember how
        // the sheet wrote it, so pulling again does not bring it back as new.
        const fromSheet = row.wave !== null || row.van !== "" || row.route !== "";
        if (fromSheet && !row.openerName && next.name !== row.name) {
          return { ...next, openerName: row.name };
        }
        return next;
      }),
    );
  }

  async function addRowToDatabase(id: string) {
    const item = resolved.find((candidate) => candidate.row.id === id);
    if (!item) return;

    setAddingId(id);
    setError(null);
    try {
      await addDriver(item.row.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add that driver.");
    } finally {
      setAddingId(null);
    }
  }

  async function addAllUnmatched() {
    setSaving(true);
    setError(null);
    try {
      for (const item of unmatched) {
        if (!item.row.name.trim()) continue;
        await addDriver(item.row.name);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add those drivers.");
    } finally {
      setSaving(false);
    }
  }

  async function submit() {
    const usable = resolved.filter((item) => item.row.name.trim());
    if (usable.length === 0) {
      setError("There is nobody on the roster yet.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const roster: RosterEntry[] = [];
      // Never the same driver twice: a second line for him (another spelling,
      // a pull after a paste) folds into the first.
      const onRoster = new Set<string>();
      for (const item of usable) {
        // Anything still unrecognised joins the database now — the dispatcher
        // pasted it out of Cortex, so it is a real driver either way.
        const driverId =
          item.match?.id ??
          (await addDriver(item.row.name));

        if (onRoster.has(driverId)) continue;
        onRoster.add(driverId);

        const fullName = item.match?.fullName ?? item.row.name.trim();
        roster.push({
          driverId,
          // The stored spelling wins, so the sheet stays consistent night to night.
          fullName,
          isBud: item.flags.bud,
          isTrainer: item.flags.trn,
          isRescuer: item.flags.res,
          wave: item.row.wave,
          openerWave: item.row.openerWave,
          openerVan: item.row.openerVan,
          openerRoute: item.row.openerRoute,
          // A trainer has no van of his own.
          van:
            item.flags.trn || item.row.wave === TRAINER_WAVE
              ? ""
              : item.row.van.trim(),
          route: item.row.route.trim(),
          postDvicMissed: item.row.postDvicMissed,
          dvic: item.row.dvic,
          // Only kept when it is a different spelling — see RosterEntry.
          openerName:
            item.row.openerName &&
            nameKey(item.row.openerName) !== nameKey(fullName)
              ? item.row.openerName.trim()
              : nameKey(item.row.name) !== nameKey(fullName)
                ? item.row.name.trim()
                : "",
        });
      }

      // Editing an existing night only touches the roster fields. Going
      // through createSession would reset the status and wipe the pdf url on a
      // session that has already had All Returning called.
      const write = existing ? saveRoster : createSession;
      await write({ nightKey, managedBy, roster, updatedBy: uid });
      // A wave or tag changed here reaches drivers already entered, so the
      // closer's card and sheet say the same thing as the roster.
      if (existing) await syncRosterFlags(nightKey, roster, uid);
      onDone();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save tonight's roster.",
      );
      setSaving(false);
    }
  }

  if (step === "paste") {
    return (
      <section className="overflow-hidden rounded-xl border border-line bg-surface">
        <header className="border-b border-line px-5 py-5 sm:px-7">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-brand">
            Start of the wave
          </p>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">
            Paste tonight&rsquo;s roster
          </h1>
        </header>

        <div className="space-y-5 px-5 py-5 sm:px-7">
          <div className="max-w-sm space-y-1.5">
            <Label htmlFor="managed-by">Managed by</Label>
            <TextInput
              id="managed-by"
              value={managedBy}
              onChange={(event) => setManagedBy(event.target.value)}
              placeholder="Who is running the wave"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="roster-paste" hint="names, or wave · name · van from Excel">
              Roster
            </Label>
            <TextArea
              id="roster-paste"
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              rows={12}
              spellCheck={false}
              className="font-mono text-[14px] leading-relaxed"
              placeholder={"Jordan Alvarez\nSam Whitfield\nPriya Raghunathan"}
            />
          </div>

          {error ? <ErrorNote>{error}</ErrorNote> : null}

          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                const lines = readPaste(pasted);
                if (lines.length === 0) {
                  setError("Nothing to read in there yet — paste the names first.");
                  return;
                }
                setError(null);
                setRows(
                  mergeLines([], lines, false).rows,
                );
                setPulled(null);
                setStep("review");
              }}
            >
              Match {readPaste(pasted).length || ""} names
            </Button>
            <Button
              variant="secondary"
              size="lg"
              disabled={openingLoading || opening.length === 0}
              onClick={() => {
                pullOpening([]);
                setStep("review");
              }}
            >
              {openingLoading
                ? "Get from opening"
                : opening.length === 0
                  ? "Nothing on the opening yet"
                  : `Get from opening · ${opening.length}`}
            </Button>
            {onCancel ? (
              <Button variant="ghost" onClick={onCancel}>
                Cancel
              </Button>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-surface">
      <header className="border-b border-line px-5 py-5 sm:px-7">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {existing ? "Edit the roster" : "Check the roster"}
          </h1>
          <p className="tnum font-mono text-[12px] text-ink-muted">
            {rows.length} drivers
            {FLAGS.filter((flag) => counts[flag] > 0)
              .map((flag) => ` · ${counts[flag]} ${flag.toUpperCase()}`)
              .join("")}
          </p>
        </div>
        {unmatched.length > 0 ? (
          <p className="mt-1.5 text-[14px] font-semibold text-warn">
            {unmatched.length}{" "}
            {unmatched.length === 1 ? "name is" : "names are"} not recognised
          </p>
        ) : (
          <p className="mt-1.5 text-[14px] text-ink-muted">
            Every name matched a driver in the database.
          </p>
        )}
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-faint">
          {FLAGS.map((flag) => (
            <span key={flag}>
              <span className="font-mono font-semibold">{flag.toUpperCase()}</span>{" "}
              {FLAG_TITLE[flag].toLowerCase()}
            </span>
          ))}
        </p>

        {/* Find and line up names to reconcile against the opening. Only the
            view: nothing about the roster that gets saved changes. */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="relative min-w-0 flex-1 basis-56 sm:max-w-sm">
            <input
              type="search"
              value={reviewQuery}
              onChange={(event) => setReviewQuery(event.target.value)}
              placeholder="Find a name, van or wave"
              aria-label="Search the roster"
              autoComplete="off"
              spellCheck={false}
              className="min-h-10 w-full rounded-lg border border-line-strong bg-surface py-2 pl-3 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand sm:text-[14px]"
            />
            <SearchClear show={reviewQuery !== ""} onClear={() => setReviewQuery("")} />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              Sort
            </span>
            <Segmented
              ariaLabel="Sort the roster by"
              tone="ink"
              size="sm"
              scroll
              className="min-w-0 max-w-full"
              value={reviewSort}
              onChange={setReviewSort}
              options={REVIEW_SORTS}
            />
          </div>
        </div>
      </header>

      <ul className="max-h-[55vh] overflow-y-auto">
        {shown.length === 0 ? (
          <li className="px-5 py-6 text-center text-[14px] text-ink-muted sm:px-7">
            Nobody on the roster matches &ldquo;{reviewQuery.trim()}&rdquo;.
          </li>
        ) : null}
        {shown.map((item, index) => (
          <RosterRow
            key={item.row.id}
            index={index}
            draft={{ ...item.row, flags: item.flags }}
            match={item.match}
            suggestion={item.suggestion}
            adding={addingId === item.row.id}
            onChange={(next) => updateRow(item.row.id, next)}
            onRemove={() =>
              setRows((current) =>
                current.filter((row) => row.id !== item.row.id),
              )
            }
            onAddToDatabase={() => addRowToDatabase(item.row.id)}
          />
        ))}
      </ul>

      <div className="space-y-4 border-t border-line px-5 py-5 sm:px-7">
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setRows((current) => [...current, newDraft("")])}
          >
            + Add a name
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={openingLoading || opening.length === 0}
            onClick={() => pullOpening(rows)}
          >
            {(() => {
              const fresh = newOnOpening(rows, opening);
              return fresh > 0
                ? `Pull new from opening · ${fresh} new`
                : "Pull from opening";
            })()}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={pasteMoreOpen}
            onClick={() => setPasteMoreOpen(!pasteMoreOpen)}
          >
            {pasteMoreOpen ? "Hide paste box" : "Paste more names"}
          </Button>
          {pulled ? (
            <span className="text-[12px] font-semibold text-arrived">{pulled}</span>
          ) : null}
        </div>

        {/* The just-in-case way in: the same Excel sheet the opener pastes,
            or a plain list of names, added to the roster without replacing
            anything on it. For the morning the opener list is not used. */}
        {pasteMoreOpen ? (
          <div className="space-y-2">
            <Label htmlFor="roster-paste-more" hint="names, or wave · name · van from Excel">
              Paste more names
            </Label>
            <TextArea
              id="roster-paste-more"
              value={morePasted}
              onChange={(event) => setMorePasted(event.target.value)}
              rows={5}
              spellCheck={false}
              className="font-mono text-[14px] leading-relaxed"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={readPaste(morePasted).length === 0}
              onClick={() => {
                addLines(rows, readPaste(morePasted), "the paste");
                setMorePasted("");
              }}
            >
              Add {readPaste(morePasted).length || ""} to the roster
            </Button>
          </div>
        ) : null}

        {unmatched.length > 1 ? (
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="secondary" onClick={addAllUnmatched}>
              Add all {unmatched.length} to database
            </Button>
          </div>
        ) : null}

        {unmatched.length > 0 ? (
          <SoftWarning>
            {unmatched.length === 1 ? "One name is" : `${unmatched.length} names are`}{" "}
            still unrecognised. You can start the night anyway — they will be
            added to the driver database as they are spelled here.
          </SoftWarning>
        ) : null}

        {!managedBy.trim() ? (
          <SoftWarning>
            Managed by is empty — that part of the PDF header will be blank. You
            can fill it in later.
          </SoftWarning>
        ) : null}

        {error ? <ErrorNote>{error}</ErrorNote> : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" size="lg" onClick={submit} loading={saving}>
            {existing ? "Save the roster" : `Start the night · ${rows.length} drivers`}
          </Button>
          <Button
            variant="ghost"
            onClick={() => (existing ? onCancel?.() : setStep("paste"))}
            disabled={saving}
          >
            {existing ? "Cancel" : "Back to the paste box"}
          </Button>
        </div>
      </div>
    </section>
  );
}
