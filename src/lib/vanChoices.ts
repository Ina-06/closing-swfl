import { vanKey } from "@/lib/vans";

/**
 * Which vans the opener may hand out, and what is wrong with the one a driver
 * already has.
 *
 * Pure, so the rules can be tested without Firestore: a van goes out only when
 * it is Yes in the vans database (with us, nothing wrong with it), is not away
 * at the dealership, and nobody else on the list has it.
 */

/** What the picker needs of a van in the database. */
export type PickableVan = {
  van: string;
  key: string;
  active: boolean;
  issue: string;
  /** A recall note: the van still goes out, but the opener is warned. */
  note: string;
  /** Its open visit while it is away at the dealership, or "". */
  dealership: string;
};

/** Whether a van may be handed out at all: with us, here, nothing wrong with it. */
export function vanReady(van: Pick<PickableVan, "active" | "issue" | "dealership">): boolean {
  return van.active && !van.issue && !van.dealership;
}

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
    return vanReady(van) && !owners.has(van.key) && van.key !== currentKey;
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
  if (record.dealership) return "at the dealership";
  if (!record.active) return "returned (No)";
  if (record.issue) return `issue: ${record.issue}`;
  return null;
}

/** One van on the opening's Extra vans line. */
export type ExtraVan = {
  van: string;
  key: string;
  /** Its recall note, or "" — shown as a warning beside it. */
  note: string;
  /** Put on by hand rather than worked out. */
  added: boolean;
};

/**
 * The opening's spare vans, worked out live: every Yes van in the database
 * that nobody on the list has, launched or not — plus the opener's own
 * changes. A van he took off stays off; a van he put on stays on until it is
 * given to somebody, when it drops off like any other.
 */
export function extraVans(
  vans: readonly PickableVan[],
  rows: readonly { van: string }[],
  added: readonly string[],
  removed: readonly string[],
): ExtraVan[] {
  const taken = new Set(rows.map((row) => vanKey(row.van)).filter(Boolean));
  const off = new Set(removed);
  const byKey = new Map<string, PickableVan>();
  for (const van of vans) if (van.key && !byKey.has(van.key)) byKey.set(van.key, van);

  const list = new Map<string, ExtraVan>();
  for (const van of byKey.values()) {
    if (!vanReady(van) || taken.has(van.key) || off.has(van.key)) continue;
    list.set(van.key, { van: van.van, key: van.key, note: van.note, added: false });
  }
  for (const written of added) {
    const key = vanKey(written);
    if (!key || taken.has(key) || list.has(key)) continue;
    const record = byKey.get(key);
    // Put on by hand, then sent away: it is not on the lot to be spare.
    if (record?.dealership) continue;
    list.set(key, { van: record?.van ?? written.trim(), key, note: record?.note ?? "", added: true });
  }
  return [...list.values()].sort((a, b) =>
    a.van.localeCompare(b.van, undefined, { numeric: true, sensitivity: "base" }),
  );
}
