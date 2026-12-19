import { vanKey } from "@/lib/vans";

/**
 * Which vans the opener may hand out, and what is wrong with the one a driver
 * already has.
 *
 * Pure, so the rules can be tested without Firestore: a van goes out only when
 * it is Yes in the vans database (with us, nothing wrong with it) and nobody
 * else on the list has it.
 */

/** What the picker needs of a van in the database. */
export type PickableVan = { van: string; key: string; active: boolean; issue: string };

/** Who already has each van, by vanKey: another driver's name. */
export type VanOwners = ReadonlyMap<string, string>;

/** Every van on the list but one driver's, by vanKey, with who has it. */
export function vanOwners(
  rows: readonly { id: string; van: string; fullName: string }[],
  exceptId: string | null,
): Map<string, string> {
  const owners = new Map<string, string>();
  for (const row of rows) {
    if (row.id === exceptId) continue;
    const key = vanKey(row.van);
    if (key && !owners.has(key)) owners.set(key, row.fullName);
  }
  return owners;
}

/** The vans free to give this driver, in the database's order. */
export function freeVans(
  vans: readonly PickableVan[],
  owners: VanOwners,
  currentKey: string,
): PickableVan[] {
  const seen = new Set<string>();
  return vans.filter((van) => {
    if (!van.key || seen.has(van.key)) return false;
    seen.add(van.key);
    return van.active && !van.issue && !owners.has(van.key) && van.key !== currentKey;
  });
}

/**
 * Why the van a driver has should not be his, or null when it is fine.
 *
 * Kept on the row whatever it says — a van pasted from the sheet is never
 * dropped — but the opener is told, so he can pick another.
 */
export function vanProblem(
  current: string,
  vans: readonly PickableVan[],
  owners: VanOwners,
): string | null {
  const key = vanKey(current);
  if (!key) return null;
  const owner = owners.get(key);
  if (owner) return `also given to ${owner}`;
  const record = vans.find((van) => van.key === key);
  if (!record) return "not in the vans database";
  if (!record.active) return "returned (No)";
  if (record.issue) return `issue: ${record.issue}`;
  return null;
}
