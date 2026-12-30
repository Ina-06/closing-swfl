import {
  CORTEX,
  LIST_URL,
  vanUrl,
  type CortexInspection,
  type ListRow,
  type PhotoView,
  type Snapshot,
  type WantedPhotos,
} from "./cortexPage";
import { isVan, pickVan, searchText } from "./pickVan";
import type { Reader } from "./reader";
import type { Job } from "./site";
import { readStatus, saveStatus } from "./store";

/**
 * One Cortex tab, opened by the extension and used by nothing else. A tab the
 * dispatcher opened is never touched, and one of ours they have taken over is
 * left to them.
 */

export type Trouble = "signedOut" | "blocked" | "vanNotFound" | "pageChanged" | "network";
export class ReadFailed extends Error {
  constructor(readonly trouble: Trouble) {
    super(trouble);
  }
}

const LOOK_EVERY_MS = 250;
/** Sign-in can pass through another address and come straight back. */
const AWAY_MS = 6_000;
/** Between two pages. Cortex is somebody else's site. */
export const BETWEEN_PAGES_MS = 3_000;

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type InPage = { swflReader?: Reader };

/** Null while there is no page there to read. */
async function look(tabId: number): Promise<Snapshot | null> {
  try {
    const target = { tabId };
    const [first] = await chrome.scripting.executeScript({
      target,
      func: () => (globalThis as InPage).swflReader?.look() ?? null,
    });
    if (first?.result) return first.result as Snapshot;
    await chrome.scripting.executeScript({ target, files: ["reader.js"] });
    const [again] = await chrome.scripting.executeScript({
      target,
      func: () => (globalThis as InPage).swflReader?.look() ?? null,
    });
    return (again?.result as Snapshot | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Tabs elsewhere come without their address: there is no permission to see it. */
const onCortex = (tab: chrome.tabs.Tab) => tab.url?.startsWith(`${CORTEX}/`) === true;

/** Our tab as it is, without opening one. */
async function currentTab(): Promise<chrome.tabs.Tab | null> {
  const { tabId } = await readStatus();
  return tabId ? chrome.tabs.get(tabId).catch(() => null) : null;
}

async function ourTab(): Promise<number> {
  const { cortex } = await readStatus();
  const tab = await currentTab();
  // Somebody has gone elsewhere in it, so it is theirs now. After a sign-in
  // it can land on any page of Cortex and still be ours.
  const taken =
    tab && cortex === "ok" && tab.status === "complete" &&
    !(onCortex(tab) && new URL(tab.url!).pathname.startsWith("/fleet-management"));
  if (tab?.id && !taken) return tab.id;

  const made = await chrome.tabs
    .create({ url: "about:blank", active: false })
    // Chrome is running with no window open.
    .catch(async () => (await chrome.windows.create({ url: "about:blank", state: "minimized" }))?.tabs?.[0]);
  if (!made?.id) throw new ReadFailed("network");
  await chrome.tabs.update(made.id, { autoDiscardable: false });
  await saveStatus({ tabId: made.id });
  return made.id;
}

/** Shut it once there is nothing left to do, unless somebody is looking at it. */
export async function closeTab() {
  const tab = await currentTab();
  if (tab?.id && !tab.active) await chrome.tabs.remove(tab.id).catch(() => {});
  if (tab && !tab.active) await saveStatus({ tabId: 0 });
}

/** "No inspections" has to stay on the page this long: the list is drawn a moment after it comes. */
const NONE_MS = 2_000;
const saysNone = (page: Snapshot) => page.kind === "van" && page.inspections?.length === 0;

/**
 * Wait for the page to show what is wanted, twice running so that it is not
 * caught half drawn. Being signed out or turned away ends the wait at once.
 */
async function waitFor<T extends Snapshot>(
  tabId: number,
  wanted: (page: Snapshot) => page is T,
  until: number,
): Promise<T> {
  let before = "";
  let since = 0;
  let last: Snapshot | null = null;
  let awaySince = 0;
  let unreadable = 0;
  while (Date.now() < until) {
    await sleep(LOOK_EVERY_MS);
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) throw new ReadFailed("network");
    if (tab.status === "complete" && !onCortex(tab)) {
      awaySince ||= Date.now();
      if (Date.now() - awaySince > AWAY_MS) throw new ReadFailed("signedOut");
      continue;
    }
    awaySince = 0;
    const page = await look(tabId);
    if (!page) {
      // Chrome's own "no internet" page cannot be read.
      if (tab.status === "complete" && ++unreadable > 12) throw new ReadFailed("network");
      continue;
    }
    unreadable = 0;
    if (page.kind === "signIn") throw new ReadFailed("signedOut");
    if (page.kind === "blocked") throw new ReadFailed("blocked");
    last = page;
    const now = JSON.stringify(page);
    if (now !== before) since = Date.now();
    else if (wanted(page) && (!saysNone(page) || Date.now() - since >= NONE_MS)) return page;
    before = now;
  }
  // It opened and still made no sense, or it never opened at all.
  throw new ReadFailed(last && last.kind !== "other" ? "pageChanged" : "network");
}

/** Load an address afresh, so that nothing on it is left from last time. */
async function load(tabId: number, url: string): Promise<(page: Snapshot) => boolean> {
  const tab = await chrome.tabs.get(tabId);
  const old = onCortex(tab) ? ((await look(tabId))?.loadedAt ?? 0) : 0;
  // Going to the address it is already on loads nothing. Never both: a reload
  // on the heels of a move cancels the move.
  if (tab.url === url) await chrome.tabs.reload(tabId);
  else if (tab.url?.split("#")[0] === url.split("#")[0]) {
    await chrome.tabs.update(tabId, { url: "about:blank" });
    await chrome.tabs.update(tabId, { url });
  } else await chrome.tabs.update(tabId, { url });
  return (page) => page.loadedAt !== old;
}

type ListPage = Extract<Snapshot, { kind: "list" }>;
type VanPage = Extract<Snapshot, { kind: "van" }>;

async function openList(tabId: number, until: number) {
  const fresh = await load(tabId, LIST_URL);
  return waitFor(
    tabId,
    (page): page is ListPage => fresh(page) && page.kind === "list" && (page.empty || page.rows.length > 0),
    until,
  );
}

/** A list this fresh is still a list of our vans. It is not read for anything else. */
const LIST_GOOD_MS = 10 * 60_000;

/** Whether Cortex lets us in, before a closer is waiting on it. */
export async function checkCortex() {
  await openList(await ourTab(), Date.now() + 30_000);
}

/**
 * Whether our tab can be used. Somebody signing in on it must not have the
 * page pulled away from them, so then only if Cortex has already let them in.
 */
export async function freeToTry(): Promise<boolean> {
  const tab = await currentTab();
  if (!tab?.id || !tab.active) return true;
  if (!onCortex(tab) || tab.status !== "complete") return false;
  const page = await look(tab.id);
  return page !== null && (page.kind === "list" || page.kind === "van" || page.kind === "other");
}

/** Every row that matches, and whether they are all on the screen at once. */
async function search(tabId: number, text: string, until: number) {
  const wanted = text.toUpperCase();
  await chrome.scripting.executeScript({
    target: { tabId },
    func: (value: string) => (globalThis as InPage).swflReader?.search(value),
    args: [text],
  });
  const showing = (number: number) => (page: Snapshot): page is ListPage =>
    page.kind === "list" &&
    (page.empty ||
      (page.page === number &&
        page.rows.length > 0 &&
        page.rows.every((row) => row.text.toUpperCase().includes(wanted))));
  const first = await waitFor(tabId, showing(1), until);
  const rows: ListRow[] = first.empty ? [] : [...first.rows];
  for (let number = 2; number <= Math.min(first.pages, 6) && !first.empty; number++) {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (page: number) => (globalThis as InPage).swflReader?.turn(page),
      args: [number],
    });
    rows.push(...(await waitFor(tabId, showing(number), until)).rows);
  }
  return { rows, together: first.pages === 1 };
}

/** Go through the fleet list for a van seen for the first time. */
async function findVan(tabId: number, job: Job, until: number): Promise<VanPage | string> {
  const now = onCortex(await chrome.tabs.get(tabId)) ? await look(tabId) : null;
  if (now?.kind !== "list" || Date.now() - now.loadedAt > LIST_GOOD_MS) await openList(tabId, until);
  for (const text of [searchText(job.van), job.vin.trim()]) {
    if (!text) continue;
    const { rows, together } = await search(tabId, text, until);
    const row = pickVan(job, rows);
    if (!row) continue;
    // Back to the page it is on: the VIN is on one row only.
    if (row.vin && !together) await search(tabId, row.vin, until);
    await chrome.scripting.executeScript({
      target: { tabId },
      func: (name: string, vin: string) => (globalThis as InPage).swflReader?.open(name, vin),
      args: [row.name, row.vin],
    });
    const page = await waitFor(
      tabId,
      (one): one is VanPage => one.kind === "van" && one.name === row.name,
      until,
    );
    // Its inspections are a tab on the same page, so there is no need to load
    // another. Should that not work, the caller opens them by address.
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => (globalThis as InPage).swflReader?.inspections(),
    });
    return waitFor(
      tabId,
      (one): one is VanPage =>
        one.kind === "van" && one.cortexId === page.cortexId && one.inspections !== null,
      Math.min(until, Date.now() + 8_000),
    ).catch((error) => {
      if (error instanceof ReadFailed && error.trouble !== "pageChanged") throw error;
      return page.cortexId;
    });
  }
  throw new ReadFailed("vanNotFound");
}

/** Its inspections. The van's own name has to be on the page they came from. */
async function openVan(tabId: number, cortexId: string, until: number): Promise<VanPage> {
  const fresh = await load(tabId, vanUrl(cortexId));
  return waitFor(
    tabId,
    (page): page is VanPage =>
      fresh(page) && page.kind === "van" && page.cortexId === cortexId && page.inspections !== null,
    until,
  );
}

const PHOTOS_MS = 12_000;

/** Said this many looks in a row, so words shown while it loads are not taken for the answer. */
const NONE_LOOKS = 4;

/** Which photos an inspection has, on the van's page that is open now. "none" when Cortex says so. */
export async function listPhotos(
  cortexId: string,
  wanted: WantedPhotos,
): Promise<PhotoView[] | "none" | null> {
  const tabId = await ourTab();
  const page = await look(tabId);
  if (page?.kind !== "van" || page.cortexId !== cortexId) throw new ReadFailed("network");
  let before = "";
  let nones = 0;
  for (const until = Date.now() + PHOTOS_MS; Date.now() < until; await sleep(LOOK_EVERY_MS)) {
    const [found] = await chrome.scripting.executeScript({
      target: { tabId },
      func: (one: WantedPhotos) => (globalThis as InPage).swflReader?.photos(one) ?? null,
      args: [wanted],
    });
    const views = (found?.result ?? null) as PhotoView[] | "none" | null;
    if (views === null) return null;
    if (views === "none") {
      if (++nones >= NONE_LOOKS) return "none";
      continue;
    }
    nones = 0;
    if (views.length > 0 && views.join() === before) return views;
    before = views.join();
  }
  return [];
}

export async function copyPhoto(wanted: WantedPhotos, view: PhotoView) {
  const [copied] = await chrome.scripting.executeScript({
    target: { tabId: await ourTab() },
    func: (one: WantedPhotos, which: PhotoView) => (globalThis as InPage).swflReader?.photo(one, which) ?? null,
    args: [wanted, view],
  });
  const photo = copied?.result as { data: string; width: number; height: number } | null | undefined;
  if (!photo) return null;
  const bytes = Uint8Array.from(atob(photo.data), (letter) => letter.charCodeAt(0));
  return { photo: new Blob([bytes], { type: "image/jpeg" }), width: photo.width, height: photo.height };
}

/** Older ones are nobody's business tonight. */
const RECENT_MS = 48 * 60 * 60_000;

export async function readVan(job: Job): Promise<{ cortexId: string; inspections: CortexInspection[] }> {
  // Inside the server's hold on the van, with time left to send the answer.
  const until = Date.now() + 75_000;
  const tabId = await ourTab();
  const answer = (page: VanPage) => ({
    cortexId: page.cortexId,
    inspections: page.inspections!.filter((one) => Date.now() - Date.parse(one.at) < RECENT_MS),
  });
  const ours = (page: VanPage) =>
    isVan(job, page.name) || (job.vin !== "" && page.vin === job.vin.trim().toUpperCase());

  if (job.cortexId) {
    const page = await openVan(tabId, job.cortexId, Math.min(until, Date.now() + 30_000)).catch(
      (error) => {
        // The link may be an old one. Only being kept out is final.
        if (error instanceof ReadFailed && error.trouble !== "network") throw error;
        return null;
      },
    );
    if (page && ours(page)) return answer(page);
    await sleep(BETWEEN_PAGES_MS);
  }
  const found = await findVan(tabId, job, until);
  if (typeof found !== "string") return answer(found);
  await sleep(BETWEEN_PAGES_MS);
  const page = await openVan(tabId, found, until);
  if (!ours(page)) throw new ReadFailed("vanNotFound");
  return answer(page);
}
