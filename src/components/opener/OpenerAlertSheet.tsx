"use client";

import { SearchClear } from "@/components/ui/SearchClear";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/Button";
import { WaveBubble } from "@/components/ui/WaveBubble";
import { lockScroll } from "@/lib/scrollLock";
import type { OpenerRow } from "@/lib/types";

/** The ones that get typed every morning, one tap each. */
const QUICK = ["Running 5 min late", "Running 10 min late", "Running 15 min late"];

/**
 * A heads-up about one driver, from the laptop — the opener's version of the
 * dispatch portal's note. Two steps, the same as that one: find the name,
 * then say the thing. It opens with what is already there, so a second word
 * about the same driver changes the note rather than adding a second one.
 */
export function OpenerAlertSheet({
  rows,
  onSave,
  onClose,
}: {
  rows: OpenerRow[];
  onSave: (row: OpenerRow, alert: string) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<OpenerRow | null>(null);
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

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

  useEffect(() => {
    if (picked) box.current?.focus();
    else search.current?.focus();
  }, [picked]);

  const matches = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return rows
      .filter((row) => {
        const hay = `${row.fullName} ${row.van} ${row.route} ${row.wave ?? ""}`.toLowerCase();
        return words.every((word) => hay.includes(word));
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName, undefined, { sensitivity: "base" }));
  }, [rows, query]);

  const pick = (row: OpenerRow) => {
    setPicked(row);
    setText(row.alert);
  };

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
        aria-label={picked ? `Note for ${picked.fullName}` : "Add a note"}
        className="animate-sheet absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col rounded-t-2xl border-t border-line bg-surface pb-safe"
      >
        <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col px-4 pb-6 pt-2.5">
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1 w-10 shrink-0 rounded-full bg-line-strong"
          />
          <div className="flex shrink-0 items-start justify-between gap-3">
            <h2 className="text-[20px] font-bold leading-tight tracking-tight">
              {picked ? (
                <span className="flex items-center gap-2">
                  <WaveBubble wave={picked.wave} size="md" />
                  {picked.fullName}
                </span>
              ) : (
                "Add a note"
              )}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="-mr-1.5 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-sunken"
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

          {picked ? (
            <form
              className="mt-4"
              onSubmit={(event) => {
                event.preventDefault();
                onSave(picked, text);
              }}
            >
              <div className="flex flex-wrap gap-1.5">
                {QUICK.map((quick) => (
                  <button
                    key={quick}
                    type="button"
                    onClick={() => setText(quick)}
                    className="min-h-9 rounded-full border border-line-strong px-3 text-[13px] font-semibold text-ink-muted transition-colors hover:border-ink hover:text-ink"
                  >
                    {quick}
                  </button>
                ))}
              </div>
              <label htmlFor="opener-alert" className="sr-only">
                Note for {picked.fullName}
              </label>
              <textarea
                id="opener-alert"
                ref={box}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    onSave(picked, text);
                  }
                }}
                rows={2}
                maxLength={140}
                placeholder="Arriving in 10 min"
                className="mt-3 w-full resize-none rounded-xl border border-line-strong bg-surface px-3.5 py-3 text-[16px] leading-snug text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  disabled={!text.trim()}
                  className="min-h-12 flex-1"
                >
                  Save note
                </Button>
                {picked.alert ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    onClick={() => onSave(picked, "")}
                    className="min-h-12"
                  >
                    Remove note
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  onClick={() => setPicked(null)}
                  className="min-h-12"
                >
                  Back
                </Button>
              </div>
            </form>
          ) : (
            <>
              <div className="relative mt-4 shrink-0">
              <input
                ref={search}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && matches.length === 1) pick(matches[0]);
                }}
                placeholder="Find a driver"
                aria-label="Find a driver"
                className="min-h-11 w-full rounded-xl border border-line-strong bg-surface pl-3.5 pr-11 text-[16px] text-ink outline-none transition-colors placeholder:text-ink-faint focus:border-brand"
              />
              <SearchClear show={query !== ""} onClear={() => setQuery("")} />
              </div>
              <ul className="mt-3 min-h-0 flex-1 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {matches.length === 0 ? (
                  <li className="px-4 py-4 text-[14px] text-ink-muted">Nobody matches.</li>
                ) : (
                  matches.map((row) => (
                    <li key={row.id}>
                      <button
                        type="button"
                        onClick={() => pick(row)}
                        className="flex min-h-12 w-full items-center gap-3 px-3.5 py-2 text-left transition-colors hover:bg-sunken"
                      >
                        <span className="w-10 shrink-0">
                          <WaveBubble wave={row.wave} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                          {row.fullName}
                        </span>
                        {row.alert ? (
                          <span className="max-w-[45%] truncate text-[12px] font-medium text-ink-muted">
                            ⚠️ {row.alert}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
