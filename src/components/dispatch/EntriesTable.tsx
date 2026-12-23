"use client";

import { useMemo, useState } from "react";
import { CheckChips } from "@/components/ui/Checks";
import { FLAGS, FlagTag } from "@/components/ui/FlagToggle";
import { WaveBubble } from "@/components/ui/WaveBubble";
import {
  MetricSelect,
  PerformanceToggle,
  RescuesStepper,
} from "@/components/dispatch/EntryControls";
import { removeEntry, returnsFields, updateEntry } from "@/lib/db/entries";
import { VAN_CHECKS, stationTimeLabel } from "@/lib/constants";
import { boxValue, type FormBox } from "@/lib/formBoxes";
import { etaMinutes } from "@/lib/eta";
import { describeReturns, parseReturns } from "@/lib/returns";
import { openEditText } from "@/lib/timeEdits";
import { infractionsOn, returnsOn } from "@/lib/totals";
import { flagShownByWave, waveFor, waveRank } from "@/lib/waves";
import type { Entry, Session, TimeEdit } from "@/lib/types";

export type SheetSort = "eta" | "name" | "wave" | "returns" | "infractions";

/** The sort chips over dispatch's still-out names and the sheet below them. */
export const SHEET_SORTS: { key: SheetSort; label: string }[] = [
  { key: "wave", label: "Wave" },
  { key: "eta", label: "ETA" },
  { key: "name", label: "Name" },
  { key: "returns", label: "Returns" },
  { key: "infractions", label: "Infractions" },
];

function byName(a: Entry, b: Entry) {
  return a.fullName.localeCompare(b.fullName);
}

/**
 * Due soonest first, the same reading of an ETA the closer's list uses.
 *
 * A driver already off the road has no ETA worth reading — the cell shows a
 * dash — so he goes below everyone still out, whatever he once said. An ETA
 * that cannot be read sits under the readable ones, never on top.
 */
function byEta(a: Entry, b: Entry) {
  const offA = a.status !== "enroute";
  const offB = b.status !== "enroute";
  if (offA !== offB) return offA ? 1 : -1;
  const left = etaMinutes(a.eta);
  const right = etaMinutes(b.eta);
  if (left === null && right === null) return byName(a, b);
  if (left === null) return 1;
  if (right === null) return -1;
  return left - right || byName(a, b);
}

/** Most first; ties alphabetical so rows do not shuffle as snapshots land. */
const COMPARE: Record<
  Exclude<SheetSort, "wave">,
  (a: Entry, b: Entry) => number
> = {
  eta: byEta,
  name: byName,
  returns: (a, b) => returnsOn(b) - returnsOn(a) || byName(a, b),
  infractions: (a, b) => infractionsOn(b) - infractionsOn(a) || byName(a, b),
};

/**
 * Everything entered so far, editable in place.
 *
 * ETAs change constantly — a driver says 9:45 and calls back at 10:20 — so
 * every dispatcher-owned field is editable straight from the row. There is no
 * edit mode and no save button: text commits on blur or Enter, buttons commit
 * on click.
 */
export function EntriesTable({
  nightKey,
  session,
  edits,
  boxes,
  entries,
  uid,
  query,
  sort,
}: {
  nightKey: string;
  session: Session;
  /** HR's time edits, which belong to the driver and not the row. */
  edits: readonly TimeEdit[];
  /** The boxes under Van issues, as the settings screen has them now. */
  boxes: readonly FormBox[];
  entries: Entry[];
  uid: string;
  /** The search over the board, shared with the still-out names above. */
  query: string;
  sort: SheetSort;
}) {
  const [error, setError] = useState<string | null>(null);

  /* The row number is where the driver sits on the sheet, which is the order
     entries arrive in (by seq). It is fixed before searching and sorting so a
     driver keeps his number however the table is being looked at. */
  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return entries
      .map((entry, index) => ({ entry, row: index + 1 }))
      .filter(({ entry }) => {
        const haystack = `${entry.fullName} ${entry.van}`.toLowerCase();
        return words.every((word) => haystack.includes(word));
      })
      .sort((a, b) =>
        sort === "wave"
          ? waveRank(waveFor(session, a.entry.driverId)) -
              waveRank(waveFor(session, b.entry.driverId)) ||
            byName(a.entry, b.entry)
          : COMPARE[sort](a.entry, b.entry),
      );
  }, [entries, query, sort, session]);

  if (entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-surface/50 px-5 py-12 text-center">
        <p className="text-[15px] font-semibold text-ink-muted">
          Nobody on the sheet yet
        </p>
        <p className="mt-1 text-[13px] text-ink-faint">
          The first driver you enter above lands here, and on the closer&rsquo;s
          phone at the same time.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="text-[13px] font-medium text-overdue">
          {error}
        </p>
      ) : null}

      {query.trim() ? (
        <p className="text-[12px] text-ink-faint" aria-live="polite">
          {rows.length} of {entries.length} on the sheet
        </p>
      ) : null}

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        {/* Sized to fit a laptop without sideways scrolling. The overflow is a
            fallback for genuinely narrow windows, not the normal case. */}
        <table className="w-full min-w-[1716px] table-fixed border-collapse text-left">
          <thead>
            <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
              <Th className="w-9 text-right">#</Th>
              <Th className="w-44">Name</Th>
              <Th className="w-20">ETA</Th>
              <Th className="w-44">Returns</Th>
              <Th className="w-20">Perf</Th>
              <Th className="w-24">Metric</Th>
              <Th className="w-32">Rescues</Th>
              <Th className="w-32">Infractions</Th>
              <Th className="w-32">Quality</Th>
              <Th className="w-40">Note</Th>
              {/* Beside the note rather than anywhere else, because the two are
                  read together and are the only things on this table that are
                  prose. Read-only: it is HR's, it belongs to the driver
                  rather than to this row, and the rules reject a dispatcher
                  write to it. */}
              <Th className="w-40">Time edit</Th>
              {/* Everything the closer owns, in one column. Read-only here — the
                  rules reject a dispatcher write to any of it. Wide enough for
                  every check on one line; wrapping them would break the order
                  they are read in, which is the order he walks the van. */}
              <Th className="w-72">Yard</Th>
              <Th className="w-20" />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ entry, row }) => (
              <EntryRow
                key={entry.id}
                nightKey={nightKey}
                entry={entry}
                timeEdit={openEditText(edits, entry.driverId)}
                boxes={boxes}
                wave={waveFor(session, entry.driverId)}
                /* Position on the sheet, not the stored seq. Removing a row and
                   re-adding the driver must not leave a hole in the numbering —
                   this column is the row number on the sheet, whatever order
                   the table is sorted in. */
                row={row}
                uid={uid}
                onError={setError}
              />
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-[14px] text-ink-muted">
            Nobody on the sheet matches &ldquo;{query.trim()}&rdquo;.
          </p>
        ) : null}
      </div>

      {/* The Yard letters, decoded once, here rather than in every row. Hover
          gives the same thing per box, but that is no use to someone scanning
          the column for a gap. */}
      <p className="px-1 text-[11px] text-ink-faint">
        <span className="font-semibold uppercase tracking-[0.1em]">Yard</span>{" "}
        {[...VAN_CHECKS, ...boxes].map((check) => check.label).join(" · ")} — a letter means the closer
        has not checked it yet.
      </p>
    </div>
  );
}

function Th({
  children,
  className = "",
}: {
  children?: React.ReactNode;
  className?: string;
}) {
  return <th className={`px-3 py-2.5 font-semibold ${className}`}>{children}</th>;
}

function EntryRow({
  nightKey,
  entry,
  timeEdit,
  boxes,
  wave,
  row,
  uid,
  onError,
}: {
  nightKey: string;
  entry: Entry;
  /** Off tonight's roster — see waveFor. */
  wave: string | null;
  /** HR's edit to his hours, or "". The text itself is in the panel above. */
  timeEdit: string;
  boxes: readonly FormBox[];
  /** 1-based position on the sheet. Always contiguous. */
  row: number;
  uid: string;
  onError: (message: string | null) => void;
}) {
  const [confirming, setConfirming] = useState(false);

  async function save(fields: Parameters<typeof updateEntry>[2]) {
    onError(null);
    try {
      await updateEntry(nightKey, entry.id, fields, uid);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : "That edit did not save.",
      );
    }
  }

  const parsed = parseReturns(entry.returnsRaw);
  const done = entry.status === "clockedOut";
  const inYard = entry.status === "arrived";
  const stamped = entry.clockOut !== null;

  return (
    <tr className="border-b border-line align-middle last:border-0">
      <td className="tnum px-3 py-2 text-right font-mono text-[12px] text-ink-faint">
        {row}
      </td>

      <td className="px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <WaveBubble wave={wave} />
          <span className="text-[14px] font-semibold">{entry.fullName}</span>
          {/* A TRN, RES or BUD bubble already says its flag. */}
          {FLAGS.filter(
            (flag) =>
              flag !== flagShownByWave(wave) &&
              (flag === "bud"
                ? entry.isBud
                : flag === "trn"
                  ? entry.isTrainer
                  : entry.isRescuer),
          ).map((flag) => (
            <FlagTag key={flag} flag={flag} />
          ))}
          {entry.addedByCloser ? (
            <span className="rounded-full border border-warn-line bg-warn-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warn">
              Unannounced
            </span>
          ) : null}
        </div>
      </td>

      <td className="px-3 py-2">
        {done || inYard ? (
          /* Once he is off the road the ETA is meaningless, so it comes off
             the sheet. The stored value is left alone rather than deleted —
             put him back on the list and it is there, as it was typed. */
          <span
            className="block px-2 text-[14px] text-ink-faint"
            title={entry.eta ? `ETA was ${entry.eta}` : undefined}
          >
            —
          </span>
        ) : (
          <CellInput
            value={entry.eta}
            onCommit={(eta) => save({ eta })}
            placeholder="9:45"
            ariaLabel={`ETA for ${entry.fullName}`}
            className="tnum font-mono"
          />
        )}
      </td>

      <td className="px-3 py-2">
        <CellInput
          value={entry.returnsRaw}
          onCommit={(raw) => save(returnsFields(parseReturns(raw)))}
          placeholder="0R"
          ariaLabel={`Returns for ${entry.fullName}`}
        />
        {entry.returnsMismatch ? (
          <p className="mt-1 text-[11px] font-medium text-warn">
            {parsed.warning ?? "Counts do not add up. Saved as typed."}
          </p>
        ) : parsed.reasons.length > 0 ? (
          <p className="mt-1 text-[11px] text-ink-faint">
            {describeReturns(parsed)}
          </p>
        ) : null}
      </td>

      <td className="px-3 py-2">
        <PerformanceToggle
          size="sm"
          value={entry.performance}
          onChange={(performance) => save({ performance })}
        />
      </td>

      <td className="px-3 py-2">
        <MetricSelect
          value={entry.metric}
          label={`Metric for ${entry.fullName}`}
          onChange={(metric) => save({ metric })}
        />
      </td>

      <td className="px-3 py-2">
        <RescuesStepper
          size="sm"
          value={entry.rescues}
          onChange={(rescues) => save({ rescues })}
        />
      </td>

      <td className="px-3 py-2">
        <CellInput
          value={entry.infractions}
          onCommit={(infractions) => save({ infractions })}
          placeholder="None"
          ariaLabel={`Infractions for ${entry.fullName}`}
        />
      </td>

      <td className="px-3 py-2">
        <CellInput
          value={entry.quality}
          onCommit={(quality) => save({ quality })}
          placeholder="None"
          ariaLabel={`Quality issues for ${entry.fullName}`}
        />
      </td>

      <td className="px-3 py-2">
        <CellInput
          value={entry.notes}
          onCommit={(notes) => save({ notes })}
          placeholder="—"
          ariaLabel={`Note for ${entry.fullName}, shown to the closer`}
        />
      </td>

      <td className="px-3 py-2 align-top">
        <TimeEditCell>{timeEdit}</TimeEditCell>
      </td>

      <td className="px-3 py-2">
        {stamped ? (
          // Stamped by the closer tapping Arrived. Not editable from here —
          // that time is the record, and it is his to correct.
          <span className="flex flex-col gap-0.5">
            <span className="tnum font-mono text-[13px] font-semibold text-arrived">
              {stationTimeLabel(entry.clockOut!.toDate())}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
              Stamped
            </span>
          </span>
        ) : (
          <>
            <CellInput
              value={entry.clockOutManual}
              onCommit={(clockOutManual) =>
                save({
                  clockOutManual,
                  // Typing a time here is what marks him done. Clearing it only
                  // undoes that — a driver the closer already has at the van stays
                  // where the closer put him.
                  status: clockOutManual.trim()
                    ? "clockedOut"
                    : done
                      ? "enroute"
                      : entry.status,
                })
              }
              placeholder="—"
              ariaLabel={`Clock-out reported for ${entry.fullName}`}
              className="tnum font-mono"
            />
            <span
              className={`mt-0.5 inline-block rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                done
                  ? "border-arrived-line bg-arrived-soft text-arrived"
                  : inYard
                    ? "border-brand-line bg-brand-soft text-brand"
                    : "border-line bg-sunken text-ink-faint"
              }`}
            >
              {done ? "Clocked out" : inYard ? "In the yard" : "En route"}
            </span>
          </>
        )}

        <VanReadout entry={entry} boxes={boxes} />
      </td>

      <td className="px-3 py-2 text-right">
        {confirming ? (
          <span className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={async () => {
                onError(null);
                try {
                  await removeEntry(nightKey, entry.id);
                } catch (err) {
                  onError(
                    err instanceof Error ? err.message : "Could not remove that row.",
                  );
                }
              }}
              className="rounded-md border border-overdue-line bg-overdue-soft px-2 py-1 text-[11px] font-bold text-overdue"
            >
              Remove
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md px-1.5 py-1 text-[11px] font-semibold text-ink-faint hover:text-ink"
            >
              Keep
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label={`Remove ${entry.fullName} from the sheet`}
            className="grid size-7 place-items-center rounded-md text-ink-faint transition-colors hover:bg-overdue-soft hover:text-overdue"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              className="size-4"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        )}
      </td>
    </tr>
  );
}

/**
 * The van, as it lands from the closer's phone.
 *
 * Nothing here is editable and nothing here is a placeholder: until he has been
 * at the van there is genuinely nothing to say, so the row stays quiet rather
 * than filling up with empty fields.
 */
function VanReadout({
  entry,
  boxes,
}: {
  entry: Entry;
  boxes: readonly FormBox[];
}) {
  /**
   * Whether the closer has actually had this driver in front of him.
   *
   * A stamp or a driver still at the van both mean yes. A clock-out typed on
   * this side does not — that one is a task driver who phoned his time in, and
   * six empty boxes against him would be describing a handover that never
   * happened.
   */
  const withKarim = entry.status === "arrived" || entry.clockOut !== null;
  const anything =
    entry.van !== "" ||
    entry.vanIssues !== "" ||
    VAN_CHECKS.some((check) => entry[check.field] !== null) ||
    boxes.some((box) => boxValue(entry, box.id) !== null);

  if (!withKarim && !anything) return null;

  return (
    <span className="mt-1.5 flex flex-col gap-1.5 border-t border-line pt-1.5">
      {entry.van ? (
        <span className="tnum font-mono text-[13px] font-bold tracking-wide">
          {entry.van}
        </span>
      ) : (
        <span className="text-[11px] font-medium text-ink-faint">No van</span>
      )}

      {/* All of them, always, in the order they are on his phone. One he has not
          looked at yet shows its letter rather than a tick or a cross — the
          gap is the thing worth seeing from this side, and it disappears if
          the boxes only turn up once they have been filled in. */}
      <CheckChips entry={entry} boxes={boxes} />

      {entry.vanIssues ? (
        <span
          title={entry.vanIssues}
          className="line-clamp-2 text-[11px] leading-snug text-warn"
        >
          {entry.vanIssues}
        </span>
      ) : null}
    </span>
  );
}

/**
 * HR's edit to this driver's hours, as it was pasted.
 *
 * Read-only, and not because it is awkward to make it editable — because it is
 * not the dispatcher's. It is a record of its own rather than on this row, and
 * firestore.rules rejects a dispatcher write to it. A box that looked typeable
 * and silently refused would be worse than a line of text.
 *
 * Wrapped rather than clipped, with its line breaks kept. It is two or three
 * lines of somebody's timecard, and the half of it that does not fit is as
 * likely to be the half that matters; a row that grows is the price of that,
 * and only the rows that have an edit pay it.
 *
 * Nothing at all when there is none, like the van block underneath. A dash in
 * every cell of this column would be forty pieces of punctuation saying
 * nothing.
 */
function TimeEditCell({ children }: { children: string }) {
  if (!children.trim()) return null;

  return (
    <span className="block rounded-md border border-bud-line bg-bud-soft px-2 py-1.5">
      <span className="block whitespace-pre-line font-mono text-[11.5px] leading-relaxed text-bud">
        {children}
      </span>
    </span>
  );
}

/**
 * A text cell that edits in place.
 *
 * The local draft exists so typing is never fighting a snapshot coming back
 * from Firestore, and it re-syncs whenever the stored value changes underneath
 * — which it does, because the closer is writing to the same document.
 */
function CellInput({
  value,
  onCommit,
  placeholder,
  ariaLabel,
  className = "",
}: {
  value: string;
  onCommit: (next: string) => void;
  placeholder?: string;
  ariaLabel: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [lastSeen, setLastSeen] = useState(value);

  // Adjust during render rather than in an effect: the stored value changed
  // underneath us and this field is not being typed in, so the draft follows.
  if (!editing && value !== lastSeen) {
    setLastSeen(value);
    setDraft(value);
  }

  return (
    <input
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={() => setEditing(true)}
      onBlur={() => {
        setEditing(false);
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(value);
          event.currentTarget.blur();
        }
      }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoComplete="off"
      spellCheck={false}
      className={`w-full rounded-md border border-transparent bg-transparent px-2 py-1.5 text-[14px] text-ink outline-none transition-colors placeholder:text-ink-faint hover:border-line focus:border-brand focus:bg-surface ${className}`}
    />
  );
}
