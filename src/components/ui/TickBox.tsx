/** The box at the front of a row that can be picked. The row itself is the button. */
export function TickBox({ on, round = false }: { on: boolean; round?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-6 shrink-0 place-items-center border-2 transition-colors ${round ? "rounded-full" : "rounded-md"} ${
        on ? "border-brand bg-brand text-ink-inverse" : "border-line-strong bg-surface"
      }`}
    >
      {on ? (
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4"
        >
          <path d="M5 12.5l5 5 9-10.5" />
        </svg>
      ) : null}
    </span>
  );
}
