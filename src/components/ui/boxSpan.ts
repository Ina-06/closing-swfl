import type { FormBox } from "@/lib/formBoxes";

/** Written out whole, because Tailwind only finds class names it can read. */
const ACROSS = { 1: "col-span-1", 2: "col-span-2", 3: "col-span-3" } as const;

/** A box's size on the three-column grid, on the form and in the settings. */
export function boxSpan(box: Pick<FormBox, "width" | "tall">): string {
  return `${ACROSS[box.width]} ${box.tall ? "row-span-2" : "row-span-1"}`;
}
