"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ErrorNote } from "@/components/ui/Field";
import { SearchClear } from "@/components/ui/SearchClear";
import { Segmented } from "@/components/ui/Segmented";
import { stationTimeLabel } from "@/lib/constants";
import {
  checksThatAre,
  dayLabel,
  DAYS_BACK,
  hadProblem,
  leftUnchecked,
  type ClosedVan,
  type VanHistory,
  type VanUse,
} from "@/lib/lastVans";
import { boxValue, type FormBox } from "@/lib/formBoxes";
import { lockScroll } from "@/lib/scrollLock";
import { useViewport } from "@/lib/viewport";

type Show = "all" | "problems" | "unchecked";

/**
 * Who had each van last — for the morning a DA reports low coolant and the
 * station wants to know who brought it back that way. Opened from Fleet.
 *
 * Searched by whatever he has in hand: the van, the driver who had it, or the
 * driver standing in front of him, who has it today. A van opens to every
 * check made at closing and whoever had it on the days before.
 *
 * The checks are the closer's, at the van, that night. "Not checked" means
 * nobody tapped the box, which is not the same as the driver being at fault,
 * so it is always written as what happened at closing.
 */
export function LastVansSheet({
  nightKey,
  vans,
  boxes,
  error,
  onRetry,
  onClose,
}: {
  nightKey: string;
  /** Null while it is being read. */
  vans: VanHistory[] | null;
  /** The boxes about the van, as the closing form has them now. */
  boxes: readonly FormBox[];
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const [openKey, setOpenKey] = useState<string | null>(null);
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

  const viewport = useViewport();
  const keyboardUp = viewport.inset > 0;
  // One height whatever is found, so the list does not jump while he types.
  const panelStyle =
    viewport.height === null
      ? { height: "88dvh" }
      : {
          bottom: viewport.inset,
          height: keyboardUp ? viewport.height - 8 : Math.round(viewport.height * 0.88),
        };

  const found = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (vans ?? []).filter((van) => {
      const text = `${van.van} ${van.uses[0]?.driver ?? ""} ${van.today}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [vans, query]);
  const problems = found.filter((van) => van.uses[0] && hadProblem(van.uses[0].entry, boxes));
  const unchecked = found.filter((van) => van.uses[0] && leftUnchecked(van.uses[0].entry, boxes));
  const list = show === "problems" ? problems : show === "unchecked" ? unchecked : found;
  /** The only one it could be is opened for him. */
  const opened = list.length === 1 && query.trim() ? list[0].key : openKey;

  if (!mounted) return null;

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
        aria-label="Who had each van last"
        style={panelStyle}
        className="animate-sheet absolute inset-x-0 bottom-0 flex flex-col rounded-t-2xl border-t border-line bg-surface pb-safe"
      >
        <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col px-4 pt-2.5">
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 shrink-0 rounded-full bg-line-strong"
          />
          <div className="flex shrink-0 items-start justify-between gap-3">
            <div>
              <h2 className="text-[20px] font-bold leading-tight tracking-tight">
                Who had each van last
              </h2>
              {keyboardUp ? null : (
                <p className="mt-1 text-[13px] leading-snug text-ink-muted">
                  The last {DAYS_BACK} days, with the closing checks.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-sunken active:bg-sunken"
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

          <div className="relative mt-4 shrink-0">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Van or driver"
              aria-label="Find a van or driver"
              autoComplete="off"
              enterKeyHint="done"
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="min-h-12 w-full rounded-xl border border-line-strong bg-surface pl-3.5 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
            />
            <SearchClear show={query !== ""} onClear={() => setQuery("")} />
          </div>

          <div className="mt-3 flex shrink-0">
            <Segmented
              ariaLabel="Show"
              tone="ink"
              size="sm"
              value={show}
              onChange={setShow}
              options={[
                { key: "all", label: "All", count: vans ? found.length : undefined },
                { key: "problems", label: "Problems", count: vans ? problems.length : undefined },
                { key: "unchecked", label: "Not checked", count: vans ? unchecked.length : undefined },
              ]}
            />
          </div>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-5">
            {error ? (
              <div className="space-y-3">
                <ErrorNote>{error}</ErrorNote>
                <Button size="lg" onClick={onRetry} className="w-full">
                  Try again
                </Button>
              </div>
            ) : vans === null ? (
              <div
                className="h-48 animate-pulse rounded-xl border border-line bg-sunken/60"
                aria-busy="true"
                aria-label="Reading the past days"
              />
            ) : list.length === 0 ? (
              <p className="rounded-xl border border-dashed border-line-strong px-5 py-8 text-center text-[14px] leading-relaxed text-ink-muted">
                {query.trim()
                  ? `Nothing matches “${query.trim()}”.`
                  : show === "problems"
                    ? "No van was left with a problem."
                    : show === "unchecked"
                      ? "Every van was checked."
                      : `No vans on record in the last ${DAYS_BACK} days.`}
              </p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
                {list.map((van) => (
                  <VanLine
                    key={van.key}
                    van={van}
                    boxes={boxes}
                    nightKey={nightKey}
                    open={opened === van.key}
                    onToggle={() => setOpenKey(opened === van.key ? null : van.key)}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** When he finished, stamped by the closer or as he told dispatch. */
function timeOf(entry: ClosedVan | null): string {
  if (!entry) return "";
  return entry.clockOut ? stationTimeLabel(entry.clockOut.toDate()) : entry.clockOutManual.trim();
}

function VanLine({
  van,
  boxes,
  nightKey,
  open,
  onToggle,
}: {
  van: VanHistory;
  boxes: readonly FormBox[];
  nightKey: string;
  open: boolean;
  onToggle: () => void;
}) {
  const [last, ...before] = van.uses;
  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        disabled={!last}
        className="flex min-h-14 w-full items-start gap-3 px-3.5 py-3 text-left transition-colors enabled:hover:bg-sunken/60 enabled:active:bg-sunken"
      >
        <span className="tnum mt-px w-[5.75rem] shrink-0 break-words sm:w-[7rem] font-mono text-[15px] font-bold leading-snug text-ink">
          {van.van}
        </span>
        <span className="min-w-0 flex-1">
          {last ? (
            <>
              <span className="block break-words text-[16px] font-semibold leading-snug text-ink">
                {last.driver}
              </span>
              <span className="tnum block text-[13px] leading-snug text-ink-muted">
                {[dayLabel(last.nightKey, nightKey), timeOf(last.entry)].filter(Boolean).join(" · ")}
              </span>
              <Verdict entry={last.entry} boxes={boxes} />
            </>
          ) : (
            <span className="block text-[14px] leading-snug text-ink-muted">
              Nobody in the last {DAYS_BACK} days
            </span>
          )}
          {van.today ? (
            <span className="mt-1.5 block break-words text-[13px] leading-snug text-ink-muted">
              Today: <span className="font-semibold text-brand">{van.today}</span>
            </span>
          ) : null}
        </span>
        {last ? (
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`mt-1 size-4 shrink-0 text-ink-faint transition-transform duration-200 ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        ) : null}
      </button>
      {open && last ? <Details last={last} boxes={boxes} before={before} nightKey={nightKey} /> : null}
    </li>
  );
}

const PILL = "rounded-md border px-1.5 py-0.5 text-[12px] font-semibold leading-tight";

/** The short answer on the row: what was wrong, and what nobody looked at. */
function Verdict({
  entry,
  boxes,
}: {
  entry: ClosedVan | null;
  boxes: readonly FormBox[];
}) {
  if (!entry) {
    return (
      <span className="mt-1.5 flex">
        <span className={`${PILL} border-line-strong bg-sunken text-ink-muted`}>
          Launched, not on the closing sheet
        </span>
      </span>
    );
  }
  const wrong = checksThatAre(entry, false, boxes);
  const missed = checksThatAre(entry, null, boxes);
  const checked = checksThatAre(entry, true, boxes).length + wrong.length > 0;
  const written = entry.vanIssues.trim() !== "" || entry.vanOk === false;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1">
      {entry.grounded ? (
        <span className={`${PILL} border-overdue-line bg-overdue-soft text-overdue`}>Grounded</span>
      ) : null}
      {wrong.map((label) => (
        <span key={label} className={`${PILL} border-overdue-line bg-overdue-soft text-overdue`}>
          {label} ✕
        </span>
      ))}
      {written && !entry.grounded ? (
        <span className={`${PILL} border-warn-line bg-warn-soft text-warn`}>Van issue</span>
      ) : null}
      {missed.length > 0 ? (
        <span className={`${PILL} border-line-strong bg-sunken text-ink-muted`}>
          {checked ? `Not checked: ${missed.join(", ")}` : "Nothing checked at closing"}
        </span>
      ) : checked && wrong.length === 0 && !written && !entry.grounded ? (
        <span className={`${PILL} border-arrived-line bg-arrived-soft text-arrived`}>
          All checked, no problems
        </span>
      ) : null}
    </span>
  );
}

function Details({
  last,
  boxes,
  before,
  nightKey,
}: {
  last: VanUse;
  boxes: readonly FormBox[];
  before: VanUse[];
  nightKey: string;
}) {
  const { entry } = last;
  return (
    <div className="space-y-4 border-t border-line bg-sunken/40 px-3.5 py-3.5">
      {entry?.vanIssues.trim() ? (
        <section>
          <Heading>Van issues written at closing</Heading>
          <p className="mt-1.5 whitespace-pre-wrap break-words rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-[14px] font-medium leading-snug text-warn">
            {entry.vanIssues.trim()}
          </p>
        </section>
      ) : null}

      {entry ? (
        <section>
          <Heading>Checked at closing</Heading>
          <dl className="mt-1.5 grid grid-cols-2 gap-x-5">
            {boxes.map((box) => (
              <div
                key={box.id}
                className="flex min-h-8 items-center justify-between gap-2 border-b border-line text-[13px]"
              >
                <dt className="min-w-0 py-1 leading-tight text-ink">{box.label}</dt>
                <dd className="shrink-0">
                  <Mark value={boxValue(entry, box.id)} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : (
        <p className="text-[14px] leading-snug text-ink-muted">
          {last.driver} was ticked as launched in this van, but has no row on that night&rsquo;s
          closing sheet, so nothing was checked.
        </p>
      )}

      <section>
        <Heading>Before that</Heading>
        {before.length > 0 ? (
          <ul className="mt-1 divide-y divide-line">
            {before.map((use, index) => (
              <li
                key={`${use.nightKey}-${index}`}
                className="flex min-h-10 items-center justify-between gap-3 py-1.5"
              >
                <span className="min-w-0 break-words text-[14px] font-semibold leading-snug text-ink">
                  {use.driver}
                </span>
                <span className="flex shrink-0 items-center gap-2 text-[13px] text-ink-muted">
                  {hadProblem(use.entry) ? (
                    <span className={`${PILL} border-warn-line bg-warn-soft text-warn`}>
                      Problem
                    </span>
                  ) : null}
                  {dayLabel(use.nightKey, nightKey)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[14px] leading-snug text-ink-muted">
            Nobody else in the last {DAYS_BACK} days.
          </p>
        )}
      </section>
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
      {children}
    </h3>
  );
}

/** One check's answer. Words as well as colour, so neither has to be guessed. */
function Mark({ value }: { value: boolean | null }) {
  if (value === null) return <span className="text-ink-faint">Not checked</span>;
  return value ? (
    <span className="font-semibold text-arrived">OK</span>
  ) : (
    <span className="font-bold text-overdue">Problem</span>
  );
}
