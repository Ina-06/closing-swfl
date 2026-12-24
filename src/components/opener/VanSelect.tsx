"use client";

import { useState } from "react";
import { freeVans, vanProblem, type PickableVan, type VanOwners } from "@/lib/vanChoices";
import { vanKey } from "@/lib/vans";

/**
 * The opener's van, as a dropdown of the vans he may hand out: Yes in the vans
 * database and not already given to somebody else on the list.
 *
 * The van a driver already has always stays in the list, at the top, even
 * when it is not one of those — pasted off the sheet, or since marked with an
 * issue. It is then flagged ⚠ with why, so nothing is lost without a word.
 *
 * A van with a recall note still goes out — it is Yes — but it says so in
 * the list, and once picked its note shows underneath in soft yellow.
 *
 * `vans` null means the database could not be read: a plain text box then,
 * the way the van was typed before, rather than a dropdown with nothing in it.
 */
export function VanSelect({
  id,
  value,
  vans,
  owners,
  driver,
  variant,
  onChange,
}: {
  id?: string;
  value: string;
  vans: readonly PickableVan[] | null;
  owners: VanOwners;
  /** The driver's name, for the label. */
  driver: string;
  /** "tag" sits in a row, sized like the van tag; "field" fills a form. */
  variant: "tag" | "field";
  onChange: (van: string) => void;
}) {
  const current = value.trim();
  /**
   * In a row, the list of vans is filled in when somebody reaches for it. Every
   * row carrying every van was thousands of options, and drawing them and
   * taking them away again froze the switch to and from this screen.
   */
  const [reached, setReached] = useState(false);
  const reach = () => setReached(true);
  const label = driver ? `Van for ${driver}` : "Van";

  if (vans === null) {
    return (
      <input
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        placeholder="RT.84 (XL)"
        className={
          variant === "field"
            ? `${FIELD} tnum font-mono`
            : "tnum min-h-9 w-[7.5rem] rounded-lg border border-line-strong bg-surface px-2 font-mono text-[14px] font-bold text-ink outline-none focus:border-brand"
        }
      />
    );
  }

  // An empty database is one still loading: nothing to hold the van against yet.
  const problem = vans.length > 0 ? vanProblem(current, vans, owners) : null;
  const options =
    variant === "field" || reached ? freeVans(vans, owners, vanKey(current)) : [];
  /** The picked van's recall note — a warning, never a problem. */
  const currentKey = vanKey(current);
  const note =
    !problem && currentKey ? (vans.find((van) => van.key === currentKey)?.note ?? "") : "";

  const optionList = (
    <>
      <option value="">No van</option>
      {current ? (
        <option value={current}>
          {problem ? `⚠ ${current} — ${problem}` : note ? `${current} · ⚠ Recall` : current}
        </option>
      ) : null}
      {options.map((van) => (
        <option key={van.key} value={van.van}>
          {van.note ? `${van.van} · ⚠ Recall` : van.van}
        </option>
      ))}
    </>
  );

  const caret = (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-faint ${
        variant === "field" ? "right-3.5 mt-[3px] size-4" : "right-1.5 size-3"
      }`}
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );

  if (variant === "field") {
    return (
      <span className="relative block">
        <select
          id={id}
          value={current}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          className={`${FIELD} tnum cursor-pointer appearance-none pr-10 font-mono ${problem ? "border-overdue-line text-overdue" : ""}`}
        >
          {optionList}
        </select>
        {caret}
        {problem ? (
          <span role="status" className="mt-1.5 block text-[13px] font-semibold text-overdue">
            ⚠ {current}: {problem}. Pick another van.
          </span>
        ) : null}
        {note ? (
          <span
            role="status"
            className="mt-1.5 block rounded-lg border border-warn-line bg-warn-soft px-2.5 py-1.5 text-[13px] font-semibold leading-snug text-warn"
          >
            ⚠ {current}: <span className="font-medium text-ink">{note}</span>
          </span>
        ) : null}
      </span>
    );
  }

  // In a row: the van tag itself, with the phone's or the laptop's own picker
  // laid over it, invisible — so a long "⚠ … — issue: …" option never squeezes
  // the tag. Why a van is flagged is written under the tag.
  return (
    <span className="flex w-[9.5rem] shrink-0 flex-col items-stretch gap-0.5">
      <span
        className={`group relative flex min-h-9 items-center rounded-lg border pl-2 pr-6 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/30 ${
          problem
            ? "border-overdue-line bg-overdue-soft text-overdue"
            : note
              ? "border-warn-line bg-warn-soft text-ink hover:border-warn"
              : current
              ? "border-line-strong bg-sunken text-ink hover:border-ink-faint"
              : "border-dashed border-line-strong bg-surface text-ink-faint hover:border-ink-faint"
        }`}
      >
        <span
          className={`tnum truncate leading-none ${
            current ? "font-mono text-[14px] font-bold sm:text-[15px]" : "text-[12px] font-semibold"
          }`}
        >
          {problem ? "⚠ " : note ? <span className="text-warn">⚠ </span> : null}
          {current || "Pick van"}
        </span>
        {caret}
        <select
          id={id}
          value={current}
          onPointerEnter={reach}
          onPointerDown={reach}
          onFocus={reach}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
          aria-invalid={problem ? true : undefined}
          title={problem ? `${current}: ${problem}` : note ? `${current} — Recall: ${note}` : "Pick the van"}
          className="absolute -inset-px cursor-pointer opacity-0"
        >
          {optionList}
        </select>
      </span>
      {problem ? (
        <span className="text-[11px] font-semibold leading-tight text-overdue">{problem}</span>
      ) : note ? (
        <span role="status" className="rounded-md bg-warn-soft px-1.5 py-0.5 text-[11px] font-semibold leading-tight text-warn">
          {note}
        </span>
      ) : null}
    </span>
  );
}

const FIELD =
  "mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand";
