"use client";

import { useState } from "react";
import { SwapDriversForm, type SwapWith } from "@/components/opener/SwapDriversForm";
import { SwapVansForm, type VanSwapWith } from "@/components/opener/SwapVansForm";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { Segmented } from "@/components/ui/Segmented";
import type { ExtraVan, PickableVan } from "@/lib/vanChoices";
import type { OpenerRow } from "@/lib/types";

/**
 * Swap, on the opening. On the lot it is the vans that change hands, so a
 * phone swaps vans and nothing else. On a laptop, where dispatch builds the
 * list, it is either: the names trade spots, or only their vans do.
 */
export function SwapSheet({
  rows,
  vans,
  spares,
  onSwapDrivers,
  onSwapVans,
  onClose,
}: {
  rows: readonly OpenerRow[];
  /** The vans database; null when it could not be read. */
  vans: readonly PickableVan[] | null;
  spares: readonly ExtraVan[];
  /** Absent on a phone. */
  onSwapDrivers?: (first: OpenerRow, second: SwapWith) => Promise<void>;
  onSwapVans: (first: OpenerRow, second: VanSwapWith) => Promise<void>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<"drivers" | "vans">("drivers");
  /** Chosen by hand: the focus stays on the choice instead of jumping to a box. */
  const [chosen, setChosen] = useState(false);
  const drivers = onSwapDrivers && kind === "drivers";

  return (
    <BottomSheet
      title={drivers ? "Swap two drivers" : "Swap two vans"}
      hint={
        drivers
          ? "They trade wave, route and van."
          : "Only the vans move. Drivers keep their wave and route."
      }
      onClose={onClose}
    >
      {onSwapDrivers ? (
        <Segmented
          ariaLabel="What to swap"
          tone="brand"
          fill
          className="mt-4"
          value={kind}
          onChange={(next) => {
            setChosen(true);
            setKind(next);
          }}
          options={[
            { key: "drivers", label: "Drivers" },
            { key: "vans", label: "Vans" },
          ]}
        />
      ) : null}
      {drivers ? (
        <SwapDriversForm
          rows={rows}
          startTyping={!chosen}
          onSwap={onSwapDrivers}
          onClose={onClose}
        />
      ) : (
        <SwapVansForm
          rows={rows}
          vans={vans}
          spares={spares}
          onSwap={onSwapVans}
          onClose={onClose}
        />
      )}
    </BottomSheet>
  );
}
