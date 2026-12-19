"use client";

/**
 * The × at the right end of a search bar: one tap empties it and puts the
 * caret back, ready for the next name. Shown only while there is something to
 * clear. The search bar around it needs `relative`, and its input room on the
 * right (pr-11) so the text never runs under the ×.
 */
export function SearchClear({
  show,
  onClear,
  label = "Clear the search",
}: {
  show: boolean;
  onClear: () => void;
  label?: string;
}) {
  if (!show) return null;
  return (
    <button
      type="button"
      onClick={(event) => {
        onClear();
        event.currentTarget.parentElement?.querySelector("input")?.focus();
      }}
      aria-label={label}
      title={label}
      className="absolute right-1 top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-lg text-ink-faint transition-colors hover:bg-sunken hover:text-ink active:bg-sunken"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        className="size-4"
        aria-hidden="true"
      >
        <path d="M6 6l12 12M18 6L6 18" />
      </svg>
    </button>
  );
}
