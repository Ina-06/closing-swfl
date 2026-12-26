"use client";

import { BottomSheet } from "@/components/ui/BottomSheet";
import { CodeChip } from "@/components/ui/CodeChip";
import { useWorkshops } from "@/lib/db/dealership";
import { MT_CODE } from "@/lib/repairs";

/** Who the picked repairs go to. One tap moves them all; "" is nobody. */
export function AssignSheet({
  count,
  onAssign,
  onClose,
}: {
  count: number;
  onAssign: (code: string) => void;
  onClose: () => void;
}) {
  const { list, people } = useWorkshops();
  const everyone = [{ name: "Our maintenance team", code: MT_CODE }, ...list, ...people];
  const noLetters = list.filter((workshop) => !workshop.code).map((workshop) => workshop.name);

  return (
    <BottomSheet
      title={`Who gets ${count === 1 ? "this repair" : `these ${count} repairs`}?`}
      hint="Tap one and they move straight away."
      onClose={onClose}
    >
      <ul className="mt-4 max-h-[56dvh] divide-y divide-line overflow-y-auto overscroll-contain rounded-xl border border-line">
        {everyone
          .filter((each) => each.code)
          .map(({ name, code }) => (
            <li key={code}>
              <Choice onClick={() => onAssign(code)}>
                <span className="w-14 shrink-0">
                  <CodeChip code={code} />
                </span>
                <span className="min-w-0 flex-1 break-words">{name}</span>
              </Choice>
            </li>
          ))}
        <li>
          <Choice onClick={() => onAssign("")}>
            <span className="text-ink-muted">Nobody yet</span>
          </Choice>
        </li>
      </ul>
      {noLetters.length > 0 ? (
        <p className="mt-3 text-[13px] leading-snug text-ink-muted">
          {noLetters.join(", ")} {noLetters.length === 1 ? "needs" : "need"} an abbreviation in the
          Workshops tab first.
        </p>
      ) : null}
    </BottomSheet>
  );
}

function Choice({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 w-full items-center px-3.5 py-2.5 text-left text-[15px] font-semibold leading-snug text-ink transition-colors hover:bg-sunken/50 active:bg-sunken"
    >
      {children}
    </button>
  );
}
