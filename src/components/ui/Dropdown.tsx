export type DropdownOption = {
  value: string;
  label: string;
  /** The heading it is listed under. */
  group?: string;
};

/**
 * One of a few, as the phone's or the laptop's own picker. Sized and drawn
 * like the text boxes it sits among, with a caret so it reads as a list.
 */
export function Dropdown({
  id,
  value,
  options,
  empty,
  size = "md",
  disabled = false,
  onChange,
}: {
  id: string;
  value: string;
  options: readonly (string | DropdownOption)[];
  /** What it says with nothing picked, which can be picked again. */
  empty: string;
  /** "lg" for a bottom sheet. */
  size?: "md" | "lg";
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const listed: DropdownOption[] = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option,
  );
  const groups = [...new Set(listed.map((option) => option.group))];
  // Something saved before the list was what it is now is still shown.
  const known = value === "" || listed.some((option) => option.value === value);
  return (
    <span className="relative block min-w-0">
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        className={`w-full min-w-0 cursor-pointer appearance-none border border-line-strong bg-surface pr-9 text-[16px] outline-none transition-colors focus:border-brand disabled:cursor-not-allowed disabled:opacity-55 ${
          size === "lg" ? "min-h-12 rounded-xl pl-3.5" : "min-h-11 rounded-lg pl-3 md:text-[14px]"
        } ${value ? "text-ink" : "text-ink-muted"}`}
      >
        <option value="">{empty}</option>
        {known ? null : <option value={value}>{value}</option>}
        {groups.map((group) => {
          const items = listed
            .filter((option) => option.group === group)
            .map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ));
          return group ? (
            <optgroup key={group} label={group}>
              {items}
            </optgroup>
          ) : (
            items
          );
        })}
      </select>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-faint"
        aria-hidden="true"
      >
        <path d="M6 9l6 6 6-6" />
      </svg>
    </span>
  );
}
