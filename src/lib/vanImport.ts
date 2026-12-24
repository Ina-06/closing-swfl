import { vanKey } from "@/lib/vans";
import { VAN_SPECS, VAN_SPEC_MAX, specOptions, type VanSpecKey } from "@/lib/vanSpecs";
import type { VanRecord } from "@/lib/types";

/**
 * Import from Excel: the station's own vans sheet, read into the vans database.
 *
 * Pure, so what gets filled, asked about and left alone can be checked without
 * a browser or Firestore. The rules:
 *
 *  - Only the plate, make, model and the details of lib/vanSpecs.ts. The
 *    sheet's vendor, status, notes and the rest are never read into a van.
 *  - Empty in the app: filled. The same in both: skipped. Different: asked.
 *  - Empty in the sheet never empties the app.
 *  - A value that looks like a mistake in the sheet is asked about, not filled.
 *  - A van the app does not have is passed over: the sheet keeps many old ones.
 */

export type ImportKey = "plate" | "make" | "model" | VanSpecKey;

/** What is read, and the sheet's heading for it. The plate is two columns — see plateOf. */
export const IMPORT_FIELDS: readonly { key: ImportKey; label: string; heading: string; max: number }[] = [
  { key: "plate", label: "Plate", heading: "New Plate", max: 20 },
  { key: "make", label: "Make", heading: "Make", max: 60 },
  { key: "model", label: "Model", heading: "Model", max: 60 },
  ...VAN_SPECS.map(({ key, label }) => ({ key, label, heading: label, max: VAN_SPEC_MAX })),
];

const VAN_HEADING = "Van Code";
const STATE_HEADING = "State";
/** Read only to check the row is about the same vehicle. Never written. */
const VIN_HEADING = "Vin";

/** One van's line in the sheet. Only the cells that say something are in `cells`. */
export type SheetRow = {
  van: string;
  key: string;
  vin: string;
  cells: Partial<Record<ImportKey, SheetCell>>;
};
type SheetCell = {
  value: string;
  doubt?: string;
  /** Why the app cannot hold it at all. */
  refused?: string;
};

export type VanSheet = {
  rows: SheetRow[];
  /** Headings it should have and does not; those details are left alone. */
  missing: string[];
};

/** One space between words, no stray ends; Excel's own errors (#N/A, #REF!) are no value. */
function tidy(value: string | undefined): string {
  const text = (value ?? "").replace(/\s+/g, " ").trim();
  return /^#(N\/A|REF!|VALUE!|DIV\/0!|NAME\?|NULL!|NUM!)$/i.test(text) ? "" : text;
}

const headingKey = (value: string | undefined) => tidy(value).toLowerCase().replace(/[^a-z0-9]/g, "");
const looksLikeVin = (value: string) => /^(?=.*\d)[A-HJ-NPR-Z0-9]{17}$/i.test(value);

/** Comma-separated text into rows of cells, with quotes, "" and line breaks inside a cell. */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const firstLine = source.slice(0, source.search(/[\r\n]|$/));
  // Excel saves with semicolons or tabs in some regions.
  const separator = [",", ";", "\t"].reduce((best, each) =>
    firstLine.split(each).length > firstLine.split(best).length ? each : best,
  );

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let at = 0; at < source.length; at++) {
    const char = source[at];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (source[at + 1] === '"') {
        cell += '"';
        at++;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[at + 1] === "\n") at++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) rows.push([...row, cell]);
  return rows;
}

/** A sheet's "yes", "Y" or "REMOVED" as the dropdown says it, or null. */
function optionOf(value: string, options: readonly string[]): string | null {
  const said = value.toLowerCase();
  return (
    options.find((option) => option.toLowerCase() === said || (said.length === 1 && "yn".includes(said) && option.toLowerCase().startsWith(said))) ?? null
  );
}

/** The plate as the app keeps it: the new plate with its state straight after, 5565671NH. */
function plateOf(plate: string, state: string): SheetCell | undefined {
  const number = tidy(plate).replace(/\s/g, "").toUpperCase();
  const after = tidy(state).replace(/\s/g, "").toUpperCase();
  if (!number) return undefined;
  const value = number + after;
  if (looksLikeVin(number)) return { value, doubt: "That is a VIN, not a plate" };
  if (!after) return { value, doubt: "No state in the sheet" };
  if (!/^[A-Z]{2}$/.test(after)) return { value, doubt: `“${tidy(state)}” is not a state` };
  return { value };
}

/**
 * The vans in a sheet, or null when it is not the vans sheet at all.
 *
 * The list ends at the first van code with no number in it. The station's
 * sheet has more small tables further down — totals, weekdays, a list of vans
 * with their VINs in what is the Size column up here — and none of it is this.
 */
export function readVanSheet(table: readonly (readonly string[])[]): VanSheet | null {
  const top = table
    .slice(0, 15)
    .findIndex((row) => row.some((cell) => headingKey(cell) === headingKey(VAN_HEADING)));
  if (top < 0) return null;

  const headings = table[top].map(headingKey);
  const column = (heading: string) => headings.indexOf(headingKey(heading));
  const vanAt = column(VAN_HEADING);
  const vinAt = column(VIN_HEADING);
  const stateAt = column(STATE_HEADING);
  const fields = IMPORT_FIELDS.map((field) => ({ ...field, at: column(field.heading) }));
  // The dropdown details are the app's own; most sheets have no column for them.
  const missing = fields
    .filter((field) => field.at < 0 && !specOptions(field.key))
    .map((field) => field.heading);
  if (stateAt < 0) missing.push(STATE_HEADING);

  const rows: SheetRow[] = [];
  for (const line of table.slice(top + 1)) {
    const van = tidy(line[vanAt]);
    if (!van) continue;
    if (!/\d/.test(van)) break;

    const cells: SheetRow["cells"] = {};
    for (const { key, at } of fields) {
      if (at < 0) continue;
      if (key === "plate") {
        const plate = plateOf(line[at], line[stateAt]);
        if (plate) cells.plate = plate;
        continue;
      }
      let value = tidy(line[at]);
      if (!value) continue;
      const options = specOptions(key);
      if (options) {
        const option = optionOf(value, options);
        cells[key] = option
          ? { value: option }
          : { value, refused: `It has to be ${options.slice(0, -1).join(", ")} or ${options.at(-1)}` };
        continue;
      }
      // Kept as bare digits, as it is typed in the form; specText puts the commas back.
      if (key === "odometerReceived" && /^[\d,]+$/.test(value)) value = value.replace(/,/g, "");
      cells[key] = looksLikeVin(value) ? { value, doubt: "That looks like a VIN" } : { value };
    }
    rows.push({ van, key: vanKey(van), vin: tidy(line[vinAt]).replace(/\s/g, "").toUpperCase(), cells });
  }

  // One plate on two vans: at least one of them is wrong.
  const plates = new Map<string, SheetRow[]>();
  for (const row of rows) {
    if (row.cells.plate) plates.set(row.cells.plate.value, [...(plates.get(row.cells.plate.value) ?? []), row]);
  }
  for (const sharing of plates.values()) {
    for (const row of sharing) {
      const other = sharing.find((each) => each.key !== row.key);
      if (other && row.cells.plate && !row.cells.plate.doubt) {
        row.cells.plate = { ...row.cells.plate, doubt: `${other.van} has the same plate in the sheet` };
      }
    }
  }
  return { rows, missing };
}

/** One detail of one van the import has something to say about. */
export type ImportItem = {
  /** Changes when the app's value does, so an answer never outlives what it was about. */
  id: string;
  van: VanRecord;
  key: ImportKey;
  label: string;
  /** What the app has now; "" for nothing. */
  app: string;
  excel: string;
  /** Why it is asked about, or why it cannot be saved. */
  why?: string;
};

export type ImportPlan = {
  /** Empty in the app: filled in on Save. */
  fill: ImportItem[];
  /** Different in the two: Keep app unless told otherwise. */
  differ: ImportItem[];
  /** Looks like a mistake in the sheet: left out unless told otherwise. */
  check: ImportItem[];
  /** What the app cannot hold: too long, or not one of a dropdown's answers. */
  tooLong: ImportItem[];
  /** Same number, different VIN: probably an earlier van that had the number. */
  otherVehicle: { van: VanRecord; excelVin: string }[];
  /** How many details already say the same. */
  same: number;
  /** Vans found in both. */
  matched: number;
  notInSheet: string[];
};

/** Whether two values say the same thing, whatever the case, spacing or commas. */
function sameValue(key: ImportKey, a: string, b: string): boolean {
  const plain = (value: string) => {
    const text = tidy(value).toLowerCase();
    if (key === "plate") return text.replace(/[\s-]/g, "");
    return key === "odometerReceived" ? text.replace(/,/g, "") : text;
  };
  return plain(a) === plain(b);
}

/** Two VINs for one vehicle. Some are typed as their last few characters only. */
function sameVin(a: string, b: string): boolean {
  return a.endsWith(b) || b.endsWith(a);
}

/** Several lines for one van, as one. Where they disagree, it is asked about. */
function mergeRows(rows: readonly SheetRow[]): SheetRow["cells"] {
  const cells: SheetRow["cells"] = {};
  for (const row of rows) {
    for (const { key } of IMPORT_FIELDS) {
      const next = row.cells[key];
      const was = cells[key];
      if (!next) continue;
      if (!was) cells[key] = next;
      else if (!sameValue(key, was.value, next.value)) {
        cells[key] = { value: was.value, doubt: `The sheet has this van twice, the other time with “${next.value}”` };
      }
    }
  }
  return cells;
}

/**
 * What the sheet would do to the database. `trusted` are the vans, by id,
 * somebody has said to import although the VINs differ.
 */
export function planImport(
  vans: readonly VanRecord[],
  sheet: VanSheet,
  trusted: ReadonlySet<string>,
): ImportPlan {
  const byKey = new Map<string, SheetRow[]>();
  for (const row of sheet.rows) byKey.set(row.key, [...(byKey.get(row.key) ?? []), row]);

  const plan: ImportPlan = {
    fill: [], differ: [], check: [], tooLong: [], otherVehicle: [],
    same: 0, matched: 0, notInSheet: [],
  };

  for (const van of vans) {
    let rows = byKey.get(van.key) ?? [];
    if (rows.length === 0) {
      plan.notInSheet.push(van.van);
      continue;
    }
    plan.matched += 1;

    if (van.vin) {
      const known = rows.filter((row) => row.vin);
      const right = known.filter((row) => sameVin(row.vin, van.vin.toUpperCase()));
      if (right.length > 0) rows = right;
      else if (known.length > 0) {
        plan.otherVehicle.push({ van, excelVin: known[0].vin });
        if (!trusted.has(van.id)) continue;
      }
    }

    const cells = mergeRows(rows);
    for (const { key, label, max } of IMPORT_FIELDS) {
      const cell = cells[key];
      if (!cell) continue;
      const app = van[key].trim();
      if (app && sameValue(key, app, cell.value)) {
        plan.same += 1;
        continue;
      }
      const item: ImportItem = {
        id: `${van.id}|${key}|${app}`,
        van, key, label, app, excel: cell.value, why: cell.doubt,
      };
      if (cell.refused) plan.tooLong.push({ ...item, why: cell.refused });
      else if (cell.value.length > max) {
        plan.tooLong.push({ ...item, why: `Over the ${max} characters the app keeps` });
      } else if (cell.doubt) plan.check.push(item);
      else if (app) plan.differ.push(item);
      else plan.fill.push(item);
    }
  }

  return plan;
}

/** Items put together van by van, in the order they came. */
export function byVanOf(items: readonly ImportItem[]): { van: VanRecord; items: ImportItem[] }[] {
  const groups = new Map<string, { van: VanRecord; items: ImportItem[] }>();
  for (const item of items) {
    const group = groups.get(item.van.id);
    if (group) group.items.push(item);
    else groups.set(item.van.id, { van: item.van, items: [item] });
  }
  return [...groups.values()];
}
