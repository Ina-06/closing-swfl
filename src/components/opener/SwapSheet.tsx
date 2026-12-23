"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { ErrorNote, SoftWarning } from "@/components/ui/Field";
import { WaveBubble } from "@/components/ui/WaveBubble";
import { useDrivers } from "@/lib/db/drivers";
import { cleanRosterLine, nameKey, suggestNames } from "@/lib/names";
import { lockScroll } from "@/lib/scrollLock";
import { replacementSpot, swapSpots, type Spot } from "@/lib/swap";
import { useViewport } from "@/lib/viewport";
import { BUD_WAVE, TRAINER_WAVE } from "@/lib/waves";
import type { OpenerRow } from "@/lib/types";

/** Who the second name turned out to be. */
export type SwapWith = OpenerRow | { newName: string };

/** A name offered under a box: on today's list, or only in the database. */
type Choice = { nameKey: string; fullName: string; row: OpenerRow | null };

/**
 * Swapping two drivers: two names, what each ends up with, and one button.
 *
 * The first is always on the list. The second usually is too, and the two
 * trade spots. When he is not — a call-out, and somebody else is coming in —
 * it says so in yellow and still lets it through: he takes the spot and the
 * first driver comes off the list.
 */
export function SwapSheet({
  rows,
  onSwap,
  onClose,
}: {
  rows: readonly OpenerRow[];
  /** Resolves when it is saved; throws words to show here when it is not. */
  onSwap: (first: OpenerRow, second: SwapWith) => Promise<void>;
  onClose: () => void;
}) {
  const { drivers } = useDrivers();
  const [firstName, setFirstName] = useState("");
  const [secondName, setSecondName] = useState("");
  /** The name, by key, he said to use although it is nobody we know. */
  const [usingTyped, setUsingTyped] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstBox = useRef<HTMLInputElement>(null);
  const secondBox = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

  useEffect(() => {
    firstBox.current?.focus();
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
  const panelStyle =
    viewport.height === null
      ? undefined
      : {
          bottom: viewport.inset,
          maxHeight:
            viewport.inset > 0 ? viewport.height - 8 : Math.round(viewport.height * 0.9),
        };

  /**
   * With the keyboard up there is room for one box and its names, so the one
   * being typed in goes to the top of the sheet. Again as the sheet changes
   * size, because it is still moving when the keyboard arrives.
   */
  const keyboardUp = viewport.inset > 0;
  const shown = namesThatFit(viewport.height, keyboardUp);
  useEffect(() => {
    const sheet = panel.current;
    if (!sheet || !keyboardUp) return;
    const bringUp = () => {
      const box = document.activeElement?.closest("[data-name-box]");
      if (!box || !sheet.contains(box)) return;
      sheet.scrollTop +=
        box.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 10;
    };
    bringUp();
    const watch = new ResizeObserver(bringUp);
    watch.observe(sheet);
    sheet.addEventListener("focusin", bringUp);
    return () => {
      watch.disconnect();
      sheet.removeEventListener("focusin", bringUp);
    };
  }, [keyboardUp, firstName, secondName]);

  const onList = useMemo<Choice[]>(
    () =>
      rows
        .map((row) => ({ nameKey: row.nameKey, fullName: row.fullName, row }))
        .sort((a, b) =>
          a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" }),
        ),
    [rows],
  );
  const offList = useMemo<Choice[]>(() => {
    const listed = new Set(rows.map((row) => row.nameKey));
    return (drivers ?? [])
      .filter((driver) => driver.nameKey && !listed.has(driver.nameKey))
      .map((driver) => ({ nameKey: driver.nameKey, fullName: driver.fullName, row: null }));
  }, [drivers, rows]);

  const firstKey = nameKey(firstName);
  const secondKey = nameKey(secondName);
  const first = onList.find((choice) => choice.nameKey === firstKey)?.row ?? null;
  const secondRow = onList.find((choice) => choice.nameKey === secondKey)?.row ?? null;
  const known = offList.find((choice) => choice.nameKey === secondKey) ?? null;
  const samePerson = firstKey !== "" && firstKey === secondKey;

  /**
   * A half-typed or misspelled name is not somebody new. While there are names
   * to offer he has to pick one, or say the typed one is right — otherwise one
   * tap on Swap would take a driver off for a typo.
   */
  const undecided =
    !secondRow &&
    !known &&
    usingTyped !== secondKey &&
    hasSuggestions(secondName, [...onList, ...offList]);
  const second: SwapWith | null =
    secondRow ??
    (secondKey.length > 1 && !undecided
      ? { newName: known?.fullName ?? cleanRosterLine(secondName) }
      : null);
  const ready = first !== null && second !== null && !samePerson && !saving;

  async function swap() {
    if (!ready || !first || !second) return;
    setSaving(true);
    setError(null);
    try {
      await onSwap(first, second);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not swap those two.");
      setSaving(false);
    }
  }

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
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label="Swap two drivers"
        style={panelStyle}
        className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[90dvh] flex-col overflow-y-auto rounded-t-2xl border-t border-line bg-surface pb-safe"
      >
        <form
          className="mx-auto w-full max-w-lg px-4 pb-6 pt-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            void swap();
          }}
        >
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 rounded-full bg-line-strong"
          />
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-[20px] font-bold leading-tight tracking-tight">
              Swap two drivers
            </h2>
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

          <div className="mt-4 space-y-4">
            <NameBox
              label="Driver"
              value={firstName}
              onChange={setFirstName}
              onDone={() => {
                if (second) putKeyboardAway(firstBox.current);
                else secondBox.current?.focus();
              }}
              inputRef={firstBox}
              shown={shown}
              pools={[onList]}
              resolved={first !== null}
            />
            {firstKey.length > 1 && !first && !hasSuggestions(firstName, onList) ? (
              <p className="text-[13px] font-medium text-ink-muted">
                The first driver has to be on today&rsquo;s list.
              </p>
            ) : null}
            <NameBox
              label="Swap with"
              value={secondName}
              onChange={setSecondName}
              onDone={() => putKeyboardAway(secondBox.current)}
              inputRef={secondBox}
              shown={shown}
              pools={[onList.filter((choice) => choice.nameKey !== first?.nameKey), offList]}
              resolved={secondRow !== null || known !== null || usingTyped === secondKey}
              onUseTyped={() => setUsingTyped(secondKey)}
            />
          </div>

          {samePerson ? (
            <p role="status" className="mt-3 text-[13px] font-medium text-overdue">
              That is the same driver twice.
            </p>
          ) : second && !secondRow ? (
            <div role="status" className="mt-3">
              <SoftWarning>
                ⚠ <strong>{"newName" in second ? second.newName : ""}</strong> is not on
                today&rsquo;s list{known ? "" : " or in the drivers database"}.{" "}
                {first
                  ? `You can still swap: ${first.fullName} comes off the list.`
                  : "You can still swap."}
              </SoftWarning>
            </div>
          ) : null}

          {first && second && !samePerson ? <Preview first={first} second={second} /> : null}

          {error ? (
            <div className="mt-3">
              <ErrorNote>{error}</ErrorNote>
            </div>
          ) : null}

          <div className="mt-5 flex gap-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={saving}
              disabled={!ready}
              className="min-h-14 flex-1 text-[16px]"
            >
              Swap
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={onClose}
              className="min-h-14"
            >
              Cancel
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

/** On a phone or pad: a laptop keeps the caret, so Enter can go on to swap. */
function onTouch(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}

function putKeyboardAway(box: HTMLInputElement | null) {
  if (onTouch()) box?.blur();
}

/** Whether a box still has names to offer for what is typed. */
function hasSuggestions(typed: string, choices: readonly Choice[]): boolean {
  return suggestNames(typed, choices, 1).names.length > 0;
}

/** Who ends up with what, before anything is saved. */
function Preview({ first, second }: { first: OpenerRow; second: SwapWith }) {
  const lines: { name: string; spot: Spot | null }[] =
    "newName" in second
      ? [
          { name: second.newName, spot: replacementSpot(first) },
          { name: first.fullName, spot: null },
        ]
      : (() => {
          const [forFirst, forSecond] = swapSpots(first, second);
          return [
            { name: first.fullName, spot: forFirst },
            { name: second.fullName, spot: forSecond },
          ];
        })();

  return (
    <section aria-label="After the swap" className="mt-4">
      <h3 className="text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint">
        After the swap
      </h3>
      <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
        {lines.map(({ name, spot }) => (
          <li key={name} className="flex min-h-12 items-center gap-3 px-3.5 py-2.5">
            {spot ? (
              <span className="w-10 shrink-0">
                <WaveBubble wave={spot.wave} />
              </span>
            ) : null}
            <span className="min-w-0 flex-1">
              <span
                className={`block break-words text-[15px] font-semibold leading-snug ${
                  spot ? "text-ink" : "text-ink-muted line-through"
                }`}
              >
                {name}
              </span>
              {spot?.wave === BUD_WAVE && spot.task ? (
                <span className="block text-[13px] leading-snug text-ink-muted">{spot.task}</span>
              ) : null}
            </span>
            <span className="tnum shrink-0 text-right font-mono text-[14px] font-bold text-ink">
              {spot === null ? (
                <span className="font-sans text-[13px] font-semibold text-ink-muted">
                  Off the list
                </span>
              ) : (
                <>
                  {spot.van ||
                    (spot.wave === TRAINER_WAVE ? null : (
                      <span className="font-sans text-[13px] font-semibold text-ink-faint">
                        No van
                      </span>
                    ))}
                  {spot.route ? (
                    <span className="block text-[12px] font-semibold text-brand">{spot.route}</span>
                  ) : null}
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SHOWN = 5;

/** How many names fit above the keyboard, under the box itself. */
function namesThatFit(height: number | null, keyboardUp: boolean): number {
  if (!keyboardUp || height === null) return SHOWN;
  const box = 116;
  // On the narrowest phones a long name takes two lines.
  const row = window.innerWidth < 360 ? 58 : 49;
  return Math.min(SHOWN, Math.max(3, Math.floor((height - box) / row)));
}

/**
 * A name box that finishes the name. The matches sit in the form under the
 * box rather than floating over it, so a phone keyboard cannot hide them.
 * Arrows and Enter work on the laptop.
 */
function NameBox({
  label,
  value,
  onChange,
  onDone,
  inputRef,
  shown,
  pools,
  resolved,
  onUseTyped,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  /** The name is settled: on to the next box, or the keyboard goes away. */
  onDone: () => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** The most names to offer at once. */
  shown: number;
  /** Searched in order: a later pool's names go under an earlier one's. */
  pools: readonly (readonly Choice[])[];
  /** What is typed is already somebody's whole name. */
  resolved: boolean;
  /** Offered under the names: the typed one is right, and he is new. */
  onUseTyped?: () => void;
}) {
  const id = useId();
  const [active, setActive] = useState(0);

  // Real matches from any pool come before near misses from any pool.
  const found = pools.map((pool) => suggestNames(value, pool, shown));
  const exact = found.filter((result) => !result.guess).flatMap((result) => result.names);
  const guess = exact.length === 0;
  const names = (guess ? found.flatMap((result) => result.names) : exact).slice(0, shown);
  const open = !resolved && names.length > 0;
  const highlighted = Math.min(active, names.length - 1);

  const pick = (choice: Choice) => {
    onChange(choice.fullName);
    onDone();
  };
  const keepTyped = () => {
    onUseTyped?.();
    onDone();
  };

  return (
    <div data-name-box>
      <label
        htmlFor={id}
        className="block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint"
      >
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={open && !guess}
        aria-controls={`${id}-names`}
        aria-autocomplete="list"
        aria-activedescendant={open && !guess ? `${id}-${highlighted}` : undefined}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
          setActive(0);
        }}
        onKeyDown={(event) => {
          if (!open) {
            // The phone's Done key finishes typing. Swapping is its own tap.
            if (event.key === "Enter" && onTouch()) {
              event.preventDefault();
              onDone();
            }
            return;
          }
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setActive((highlighted + 1) % names.length);
          } else if (event.key === "ArrowUp") {
            event.preventDefault();
            setActive((highlighted - 1 + names.length) % names.length);
          } else if (event.key === "Enter") {
            // Finishes the name; the next Enter is the one that swaps.
            event.preventDefault();
            pick(names[guess ? 0 : highlighted]);
          }
        }}
        placeholder="Start typing a name"
        enterKeyHint="done"
        autoComplete="off"
        autoCapitalize="words"
        spellCheck={false}
        className="mt-1.5 w-full rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
      />
      {open && guess ? (
        <div className="mt-2 rounded-xl border border-brand-line bg-brand-soft p-3">
          <p role="status" className="flex items-center gap-3 px-0.5">
            <span className="min-w-0 flex-1 text-[15px] leading-snug text-ink">
              Did you mean <strong className="font-bold">{names[0].fullName}</strong>?
            </span>
            <Whereabouts choice={names[0]} />
          </p>
          <div className="mt-3 flex gap-2">
            <Button
              variant="primary"
              size="lg"
              type="button"
              onClick={() => pick(names[0])}
              className="flex-1"
            >
              Yes
            </Button>
            {onUseTyped ? (
              <Button type="button" size="lg" onClick={keepTyped} className="flex-1">
                Keep as typed
              </Button>
            ) : null}
          </div>
          {names.length > 1 ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="px-0.5 text-[13px] text-ink-muted">Or</span>
              {names.slice(1, 3).map((choice) => (
                <Button key={choice.nameKey} type="button" onClick={() => pick(choice)}>
                  {choice.fullName}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      ) : open ? (
        <>
          <ul id={`${id}-names`} role="listbox" aria-label={`${label}: names`} className="mt-2 divide-y divide-line overflow-hidden rounded-xl border border-line">
            {names.map((choice, index) => (
              <li
                key={choice.nameKey}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === highlighted}
                // Before the box loses focus, so the keyboard does not flicker.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(choice)}
                className={`flex min-h-12 cursor-pointer items-center gap-3 px-3.5 py-2 hover:bg-sunken active:bg-sunken ${
                  index === highlighted ? "bg-sunken/70" : ""
                }`}
              >
                <span className="min-w-0 flex-1 break-words text-[15px] font-semibold leading-snug">
                  {choice.fullName}
                </span>
                <Whereabouts choice={choice} />
              </li>
            ))}
          </ul>
          {/* A whole name that happens to start like somebody else's. */}
          {onUseTyped && nameKey(value).includes(" ") ? (
            <Button type="button" size="lg" onClick={keepTyped} className="mt-2 w-full">
              <span className="truncate">Use {cleanRosterLine(value)} instead</span>
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/**
 * Which van and wave he has now, or that he is not on today's list. No van on
 * a phone: the name needs the room, and the van is in After the swap.
 */
function Whereabouts({ choice }: { choice: Choice }) {
  if (!choice.row) {
    return <span className="shrink-0 text-[12px] font-semibold text-warn">Not on the list</span>;
  }
  return (
    <span className="flex shrink-0 items-center gap-3">
      <span className="tnum font-mono text-[13px] font-semibold text-ink-muted max-sm:hidden">
        {choice.row.van}
      </span>
      <WaveBubble wave={choice.row.wave} />
    </span>
  );
}
