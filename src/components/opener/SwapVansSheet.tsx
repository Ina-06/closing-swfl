"use client";

import { useState } from "react";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Button } from "@/components/ui/Button";
import { Dropdown } from "@/components/ui/Dropdown";
import { ErrorNote, SoftWarning } from "@/components/ui/Field";
import { vanProblem, vanReady, type ExtraVan, type PickableVan } from "@/lib/vanChoices";
import { vanKey } from "@/lib/vans";
import { compareVans, TRAINER_WAVE } from "@/lib/waves";
import type { OpenerRow } from "@/lib/types";

/** What the first van is swapped for: another driver's, or one nobody has. */
export type VanSwapWith = OpenerRow | { spare: string };

const SPARE = "spare:";

/**
 * Swapping two vans, on the opener's phone.
 *
 * On the lot it is the vans that change hands. The drivers stay where they
 * are, in their wave and on their route; dispatch moves those on the laptop,
 * with SwapSheet. The first van may be one with something wrong with it, as
 * that is often why it is being swapped. The second has to be good to go.
 */
export function SwapVansSheet({
  rows,
  vans,
  spares,
  onSwap,
  onClose,
}: {
  rows: readonly OpenerRow[];
  /** The vans database; null when it could not be read. */
  vans: readonly PickableVan[] | null;
  spares: readonly ExtraVan[];
  /** Resolves when it is saved; throws words to show here when it is not. */
  onSwap: (first: OpenerRow, second: VanSwapWith) => Promise<void>;
  onClose: () => void;
}) {
  const [firstId, setFirstId] = useState("");
  const [secondId, setSecondId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const record = (van: string) => vans?.find((each) => each.key === vanKey(van));
  const good = (van: string) => {
    const known = record(van);
    return !known || vanReady(known);
  };
  const out = rows
    .filter((row) => row.van.trim() && row.wave !== TRAINER_WAVE)
    .sort((a, b) => compareVans(a.van, b.van));
  const first = out.find((row) => row.id === firstId) ?? null;
  const free = spares.filter((van) => good(van.van));

  const spare = secondId.startsWith(SPARE)
    ? free.find((van) => van.key === secondId.slice(SPARE.length))
    : undefined;
  const second: VanSwapWith | null = spare
    ? { spare: spare.van }
    : (out.find((row) => row.id === secondId && row.id !== firstId && good(row.van)) ?? null);

  const label = (row: OpenerRow) =>
    `${row.van} · ${row.fullName}${row.launched ? " (launched)" : ""}`;
  /** A van that should not go out, about to be somebody else's. */
  const problem =
    first && second && !("spare" in second) && vans
      ? vanProblem(first.van, vans, new Map())
      : null;

  async function swap() {
    if (!first || !second || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSwap(first, second);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not swap those two vans.");
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      title="Swap two vans"
      hint="Only the vans move. Drivers keep their wave and route."
      onClose={onClose}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void swap();
        }}
      >
        <div className="mt-4">
          <label htmlFor="swap-first" className={LABEL}>
            Van
          </label>
          <Dropdown
            id="swap-first"
            size="lg"
            value={first ? firstId : ""}
            empty="Pick a van"
            options={out.map((row) => ({ value: row.id, label: label(row) }))}
            onChange={(next) => {
              setFirstId(next);
              if (next === secondId) setSecondId("");
            }}
          />
        </div>
        <div className="mt-4">
          <label htmlFor="swap-second" className={LABEL}>
            Swap with
          </label>
          <Dropdown
            id="swap-second"
            size="lg"
            value={second ? secondId : ""}
            empty="Pick a van"
            options={[
              ...out
                .filter((row) => row.id !== firstId && good(row.van))
                .map((row) => ({ value: row.id, label: label(row), group: "On the list" })),
              ...free.map((van) => ({
                value: SPARE + van.key,
                label: van.note ? `${van.van} · ⚠ Recall` : van.van,
                group: "Spare vans",
              })),
            ]}
            onChange={setSecondId}
          />
        </div>

        {first && second ? (
          <section aria-label="After the swap" className="mt-5">
            <h3 className={LABEL}>After the swap</h3>
            <ul className="divide-y divide-line rounded-xl border border-line">
              <Line name={first.fullName} van={"spare" in second ? second.spare : second.van} />
              {"spare" in second ? (
                <Line name="Spare" van={first.van} quiet />
              ) : (
                <Line name={second.fullName} van={first.van} />
              )}
            </ul>
          </section>
        ) : null}
        {problem && second && !("spare" in second) ? (
          <div role="status" className="mt-3">
            <SoftWarning>
              ⚠ {first?.van}: {problem}. {second.fullName} would be taking it out.
            </SoftWarning>
          </div>
        ) : null}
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
            disabled={!first || !second}
            className="min-h-14 flex-1 text-[16px]"
          >
            Swap vans
          </Button>
          <Button type="button" size="lg" onClick={onClose} className="min-h-14">
            Cancel
          </Button>
        </div>
      </form>
    </BottomSheet>
  );
}

const LABEL =
  "mb-1.5 block text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-faint";

function Line({ name, van, quiet = false }: { name: string; van: string; quiet?: boolean }) {
  return (
    <li className="flex min-h-12 items-center justify-between gap-3 px-3.5 py-2.5">
      <span
        className={`min-w-0 break-words text-[15px] font-semibold leading-snug ${quiet ? "text-ink-muted" : "text-ink"}`}
      >
        {name}
      </span>
      <span className="tnum shrink-0 font-mono text-[15px] font-bold text-ink">{van}</span>
    </li>
  );
}
