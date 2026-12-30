/**
 * Everything known about how Cortex's fleet pages look. When Amazon changes
 * them, this is the only file to mend.
 *
 * It finds things by the words on the page, never by class names: those are
 * scrambled and change. It only reads. And it answers "I could not read this"
 * rather than guess, because a page half read as a whole one is how a driver
 * gets told he skipped a Post DVIC he did.
 */

export const CORTEX = "https://logistics.amazon.com";
export const LIST_URL = `${CORTEX}/fleet-management/#vehicles`;
export const vanUrl = (cortexId: string) =>
  `${CORTEX}/fleet-management/vehicles/${cortexId}#INSPECTIONS`;

const SEARCH_BOX = 'input[placeholder^="Search vehicle name"]';
const NO_VANS = /^There are no vehicles/i;
const NO_INSPECTIONS = /^There are no inspection reports/i;
const HEADINGS = ["Date and time", "Type", "Inspector", "Result"];
const VIN = /\b[A-HJ-NPR-Z0-9]{17}\b/;
const SIGN_IN = 'input[type="password"], form[name="signIn"], #ap_email';
const TURNED_AWAY =
  /enter the characters you see|not a robot|access (is )?denied|not authori[sz]ed|(do not|don.t) have (access|permission)|403 forbidden/i;

export type ListRow = { name: string; vin: string; text: string };
export type CortexInspection = {
  phase: "pre" | "post";
  /** An instant, in UTC. */
  at: string;
  driverName: string;
  result: string;
  photoCount: null;
};

export type Snapshot = {
  /** Changes whenever the page is really loaded again. */
  loadedAt: number;
} & (
  | { kind: "signIn" | "blocked" | "other" }
  | { kind: "list"; rows: ListRow[]; empty: boolean; page: number; pages: number }
  | {
      kind: "van";
      cortexId: string;
      name: string;
      vin: string;
      /** Null until the list is on the page and every row of it made sense. */
      inspections: CortexInspection[] | null;
    }
);

const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

/** The text of every element that holds only text. */
function words(root: ParentNode): string[] {
  return [...root.querySelectorAll("p, span, th, h2, h3, div")]
    .filter((element) => element.childElementCount === 0)
    .map((element) => clean(element.textContent))
    .filter(Boolean);
}

/** "12/30/2026", at midnight on this laptop, or null. */
export function readDate(date: string): Date | null {
  const parts = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(clean(date));
  if (!parts) return null;
  const [month, day, year] = parts.slice(1).map(Number);
  const at = new Date(year, month - 1, day);
  return at.getMonth() === month - 1 && at.getDate() === day ? at : null;
}

/** Cortex shows the laptop's own time and no zone, so it is read as that. */
export function readStamp(date: string, time: string): Date | null {
  const day = readDate(date);
  const parts = /^(\d{1,2}):(\d{2})\s*([AP])M$/i.exec(clean(time));
  if (!day || !parts) return null;
  const [hour, minute] = [Number(parts[1]), Number(parts[2])];
  if (hour < 1 || hour > 12 || minute > 59) return null;
  day.setHours((hour % 12) + (parts[3].toUpperCase() === "P" ? 12 : 0), minute);
  return day;
}

/**
 * Whether the dates being shown run up to today, written month first.
 *
 * A page left on last week, or one that writes the day first, would read as
 * "nothing tonight". Cortex may already be on tomorrow; never on yesterday.
 */
function showsToday(root: ParentNode, now: Date): boolean {
  const shown = [...root.querySelectorAll<HTMLInputElement>("input")]
    .map((input) => clean(input.value))
    .filter((value) => /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(value))
    .map(readDate);
  if (shown.length !== 2 || !shown[0] || !shown[1]) return false;
  const day = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000;
  const ahead = day(shown[1]) - day(now);
  return day(shown[0]) <= day(now) && (ahead === 0 || ahead === 1);
}

/** The Inspections list, or null when it is not all there or not understood. */
export function readInspections(root: ParentNode, now = new Date()): CortexInspection[] | null {
  if (!showsToday(root, now)) return null;
  const said = words(root);
  if (said.some((text) => NO_INSPECTIONS.test(text))) return [];
  if (!HEADINGS.every((heading) => said.includes(heading))) return null;

  const rows = [...root.querySelectorAll('[role="button"]')]
    .map((row) => [...row.querySelectorAll("p")].map((cell) => clean(cell.textContent)))
    .filter((cells) => cells.length >= 5);
  // Every DVIC on the page has to be in a row that was read.
  const labels = said.filter((text) => /^DVIC\b/i.test(text)).length;
  if (rows.length === 0 || rows.filter((cells) => /^DVIC\b/i.test(cells[2])).length !== labels) {
    return null;
  }

  const found: CortexInspection[] = [];
  let newer = Infinity;
  for (const [date, time, type, driverName, result] of rows) {
    const at = readStamp(date, time);
    // Newest first, or tonight's could be on another page.
    if (!at || at.getTime() > newer) return null;
    newer = at.getTime();
    if (!/^DVIC\b/i.test(type)) continue;
    const phase = /^DVIC: ?Post-trip$/i.test(type) ? "post" : /^DVIC: ?Pre-trip$/i.test(type) ? "pre" : null;
    if (!phase) return null;
    found.push({ phase, at: at.toISOString(), driverName, result, photoCount: null });
  }
  return found;
}

function readList(root: ParentNode): ListRow[] {
  return [...root.querySelectorAll("tbody tr")].flatMap((row) => {
    const name = clean(row.querySelector("td p")?.textContent);
    const text = [...row.querySelectorAll("p")].map((cell) => clean(cell.textContent)).join(" ");
    return name ? [{ name, vin: VIN.exec(text.toUpperCase())?.[0] ?? "", text }] : [];
  });
}

const pageButtons = (root: ParentNode) =>
  [...root.querySelectorAll("button")].flatMap((button) => {
    const label = clean(button.getAttribute("aria-label") || button.textContent);
    const match = /^(Current page, page|Go to page) (\d+)$/i.exec(label);
    return match ? [{ button, page: Number(match[2]), current: /^Current/i.test(match[1]) }] : [];
  });

/**
 * Whether Amazon has answered the page's own question for a van's inspections.
 *
 * Until it has, Cortex says "There are no inspection reports", the same words
 * it uses when there really are none. This only looks at the browser's list of
 * what the page has loaded; it asks Amazon for nothing.
 */
export function listArrived(vin: string): boolean {
  return (performance.getEntriesByType("resource") as PerformanceResourceTiming[]).some(
    (one) =>
      one.responseEnd > 0 &&
      one.responseStatus >= 200 &&
      one.responseStatus < 300 &&
      new URL(one.name).pathname.endsWith(`/api/inspections/${vin}`),
  );
}

/** What is on the screen right now. */
export function snapshot(
  root: Document,
  path: string,
  loadedAt: number,
  arrived: (vin: string) => boolean = listArrived,
): Snapshot {
  if (root.querySelector(SIGN_IN)) return { loadedAt, kind: "signIn" };

  if (root.querySelector(SEARCH_BOX)) {
    const pages = pageButtons(root);
    return {
      loadedAt,
      kind: "list",
      rows: readList(root),
      empty: words(root).some((text) => NO_VANS.test(text)),
      page: pages.find((one) => one.current)?.page ?? 1,
      pages: Math.max(1, ...pages.map((one) => one.page)),
    };
  }

  const cortexId = /^\/fleet-management\/vehicles\/([\w-]+)\/?$/.exec(path)?.[1];
  const name = clean(root.querySelector("h1")?.textContent);
  const vin = words(root).find((text) => /^[A-HJ-NPR-Z0-9]{17}$/.test(text));
  // Every van has its VIN at the top. An error page has a heading too.
  if (cortexId && name && vin) {
    const inspections = readInspections(root);
    return {
      loadedAt,
      kind: "van",
      cortexId,
      name,
      vin,
      // None is only an answer once the list has come.
      inspections: inspections?.length === 0 && !arrived(vin) ? null : inspections,
    };
  }

  // Last, and only on a page with nothing of the fleet on it.
  if (TURNED_AWAY.test(clean(root.body?.textContent).slice(0, 4_000))) {
    return { loadedAt, kind: "blocked" };
  }
  return { loadedAt, kind: "other" };
}

/* ---------------------------------------------------------------- photos */

const VIEW_NAMES: Record<string, PhotoView> = {
  "Front Side": "front",
  "Driver Side": "driver",
  "Back Side": "back",
  "Passenger Side": "passenger",
  "In Cab": "cab",
  "Cargo Area": "cargo",
};
export type PhotoView = "front" | "driver" | "back" | "passenger" | "cab" | "cargo";
export type WantedPhotos = { phase: "pre" | "post"; at: string; driverName: string };

const PHOTO_TOGGLE = "[aria-expanded]";
const isToggle = (element: Element) => /^(Show|Hide) Photos$/i.test(clean(element.textContent));

/** The Show Photos line under one inspection, or null when it has none. */
function photoToggle(root: ParentNode, wanted: WantedPhotos): HTMLElement | null {
  const label = wanted.phase === "post" ? /^DVIC: ?Post-trip$/i : /^DVIC: ?Pre-trip$/i;
  const row = [...root.querySelectorAll('[role="button"]')].find((one) => {
    const cells = [...one.querySelectorAll("p")].map((cell) => clean(cell.textContent));
    return (
      cells.length >= 5 &&
      label.test(cells[2]) &&
      cells[3] === wanted.driverName &&
      readStamp(cells[0], cells[1])?.toISOString() === wanted.at
    );
  });
  // Up to whatever holds both the row and its photos, and never the next row's.
  for (let box = row?.parentElement; box; box = box.parentElement) {
    const toggles = [...box.querySelectorAll<HTMLElement>(PHOTO_TOGGLE)].filter(isToggle);
    if (toggles.length > 0) return toggles.length === 1 ? toggles[0] : null;
  }
  return null;
}

/** What Cortex shows where the photos would be. */
const NO_PHOTOS = /^No inspection photos available\.?$/i;

/** Open an inspection's photos, and which of them are on the page so far, or that it has none. */
export function photosOf(root: Document, wanted: WantedPhotos): PhotoView[] | "none" | null {
  const toggle = photoToggle(root, wanted);
  if (!toggle) return null;
  if (toggle.getAttribute("aria-expanded") !== "true") {
    toggle.click();
    return [];
  }
  const views = Object.keys(photoImages(root, toggle)) as PhotoView[];
  const box = root.getElementById(toggle.getAttribute("aria-controls") ?? "");
  return views.length === 0 && NO_PHOTOS.test(clean(box?.textContent)) ? "none" : views;
}

function photoImages(root: Document, toggle: HTMLElement) {
  const box = root.getElementById(toggle.getAttribute("aria-controls") ?? "");
  const found: Partial<Record<PhotoView, string>> = {};
  for (const image of box?.querySelectorAll("img") ?? []) {
    const view = VIEW_NAMES[clean(image.alt)];
    if (view && image.src) found[view] ??= image.src;
  }
  return found;
}

const MAX_SIDE = 2048;

/**
 * One photo from the page, as a plain JPEG. Drawn afresh, so nothing hidden in
 * the file, like where it was taken, comes along.
 */
export async function photoData(root: Document, wanted: WantedPhotos, view: PhotoView) {
  const toggle = photoToggle(root, wanted);
  const source = toggle && photoImages(root, toggle)[view];
  if (!source) return null;
  const response = await fetch(source, { credentials: "omit" });
  if (!response.ok) return null;
  const image = await createImageBitmap(await response.blob());
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const width = Math.round(image.width * scale);
  const height = Math.round(image.height * scale);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d")!.drawImage(image, 0, 0, width, height);
  image.close();
  const bytes = new Uint8Array(
    await (await canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 })).arrayBuffer(),
  );
  // Only text gets from the page to the worker.
  let data = "";
  for (let from = 0; from < bytes.length; from += 32_768) {
    data += String.fromCharCode(...bytes.subarray(from, from + 32_768));
  }
  return { data: btoa(data), width, height };
}

/* ---- The only things it ever does to a page. None change anything. */

/** Type in the fleet list's own search box. */
export function searchFor(root: Document, text: string) {
  const box = root.querySelector<HTMLInputElement>(SEARCH_BOX);
  if (!box) return;
  box.value = text;
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Turn to another page of the fleet list. */
export function turnTo(root: Document, page: number) {
  pageButtons(root).find((one) => one.page === page && !one.current)?.button.click();
}

/** Turn to a van's Inspections, on its own page. */
export function showInspections(root: Document) {
  [...root.querySelectorAll<HTMLElement>("button, a, div, span, p")]
    .filter((element) => clean(element.textContent) === "Inspections")
    .at(-1)
    ?.click();
}

/** Open a van from the list, by its name in the first column. */
export function openVan(root: Document, name: string, vin: string) {
  for (const row of root.querySelectorAll("tbody tr")) {
    const cell = row.querySelector<HTMLElement>("td p");
    if (cell && clean(cell.textContent) === name && (row.textContent ?? "").includes(vin)) {
      cell.click();
      return;
    }
  }
}
