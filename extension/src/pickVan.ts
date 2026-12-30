import { vanKey } from "@/lib/vans";
import type { ListRow } from "./cortexPage";

export type WantedVan = { van: string; vin: string };

/** "RT.112 (XL)" is looked up as "RT.112": the note may not be in Cortex. */
export const searchText = (van: string) => van.replace(/\([^)]*\)?/g, " ").replace(/\s+/g, " ").trim();

/** The same van: its number the way the whole app compares them. */
export const isVan = (wanted: WantedVan, name: string) =>
  vanKey(wanted.van) !== "" && vanKey(wanted.van) === vanKey(name);

/**
 * The one row that is this van, or null. The van's name decides; the VIN only
 * when two rows share it, or none has it. Never a near match.
 */
export function pickVan(wanted: WantedVan, rows: ListRow[]): ListRow | null {
  const vin = wanted.vin.trim().toUpperCase();
  const named = rows.filter((row) => isVan(wanted, row.name));
  if (named.length === 1) return named[0];
  const byVin = vin ? (named.length > 1 ? named : rows).filter((row) => row.vin === vin) : [];
  return byVin.length === 1 ? byVin[0] : null;
}
