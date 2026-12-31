import { CORTEX } from "./cortexPage";
import {
  BETWEEN_PAGES_MS,
  ReadFailed,
  checkCortex,
  closeTab,
  copyPhoto,
  freeToTry,
  listPhotos,
  readVan,
  sleep,
} from "./cortexTab";
import { Refused, call, type Job, type PhotosFor, type Work } from "./site";
import { readLink, readStatus, saveLink, saveStatus, type CortexState } from "./store";

/**
 * Every half minute: say we are here, ask which van to read, read it, report.
 * In between, with a night open, look every few seconds whether a closer has
 * just saved a van, so he is not kept waiting for the half minute.
 *
 * Chrome may stop this at any moment. Whatever was half done is simply handed
 * out again by the server a minute later.
 */

const ALARM = "swfl";
/** With no night open there is nothing to be quick about. */
const QUIET_MS = 2 * 60_000;
const CHECK_CORTEX_MS = 30 * 60_000;
const CHECK_AGAIN_MS = 5 * 60_000;
/** Signed out this long, the laptop may as well sleep. */
const GIVE_UP_MS = 30 * 60_000;
const TRY_AGAIN_MS = 60_000;
const MOST_IN_A_ROW = 15;
const PEEK_EVERY_S = 4;
/** Until the next alarm takes over. */
const WATCH_MS = 28_000;

let running: Promise<void> | null = null;
let again = false;
let watchUntil = 0;

/** Go now. If it is already going, once more straight after. */
function run() {
  watchUntil = Date.now() + WATCH_MS;
  again = true;
  running ??= keepGoing().catch(console.error).finally(() => (running = null));
}

async function keepGoing() {
  do {
    if (again) {
      again = false;
      await round();
    }
  } while (again || (await asked()));
}

/** Wait a few seconds, then see. False once there is nothing to watch for. */
async function asked(): Promise<boolean> {
  for (let second = 0; second < PEEK_EVERY_S && !again; second++) await sleep(1_000);
  if (again) return true;
  const [link, status] = await Promise.all([readLink(), readStatus()]);
  const watching = link && status.enabled && status.open && status.cortex === "ok" && !status.problem;
  if (!watching || Date.now() > watchUntil) return false;
  await peek(link.token);
  return true;
}

/** Whether a closer has saved a van since we last knew. */
async function peek(token: string): Promise<boolean> {
  // No answer is for the next round to deal with.
  const said = await call<{ asked: number }>("work", { peek: true }, token).catch(() => null);
  if (!said || said.asked === (await readStatus()).asked) return false;
  await saveStatus({ asked: said.asked });
  // Not the same as `again` being set: the half-minute alarm sets that too, and
  // it is no reason to leave a van's photos half copied.
  again = true;
  return true;
}

function keepAwake(yes: boolean) {
  if (yes) chrome.power.requestKeepAwake("system");
  else chrome.power.releaseKeepAwake();
}

async function badge() {
  const { cortex, open, enabled, problem } = await readStatus();
  const connected = (await readLink()) !== null;
  const wrong = problem === "disconnected" || (connected && enabled && open && cortex !== "ok");
  await chrome.action.setBadgeBackgroundColor({ color: "#a35a06" });
  await chrome.action.setBadgeText({ text: wrong ? "!" : "" });
}

const cortexIs = async (cortex: CortexState) => {
  const was = await readStatus();
  await saveStatus(
    cortex === "ok"
      ? { cortex, cortexOkAt: Date.now(), outSince: 0, tryAgain: false }
      : { cortex, outSince: was.outSince || Date.now(), tryAgain: false },
  );
};

/** Run something in Cortex. Being kept out is remembered, not retried. */
async function inCortex<T>(what: () => Promise<T>): Promise<T | ReadFailed> {
  try {
    const answer = await what();
    await cortexIs("ok");
    return answer;
  } catch (error) {
    const failed = error instanceof ReadFailed ? error : new ReadFailed("network");
    if (!(error instanceof ReadFailed)) console.error(error);
    if (failed.trouble === "signedOut" || failed.trouble === "blocked") await cortexIs(failed.trouble);
    else if (failed.trouble !== "network") await cortexIs("ok");
    return failed;
  }
}

/**
 * Signed out: wait for a person. It tries again only when a Cortex page has
 * opened since, or a new night has, and a minute apart at most.
 */
async function backIn() {
  const status = await readStatus();
  if (status.cortex === "ok") return;
  if (!status.tryAgain || Date.now() - status.triedAt < TRY_AGAIN_MS) return;
  if (!(await freeToTry())) return;
  await saveStatus({ tryAgain: false, triedAt: Date.now() });
  await inCortex(checkCortex);
}

async function report(job: Job, token: string) {
  const { night, vanId, leaseId } = job;
  const read = await inCortex(() => readVan(job));
  const failed = read instanceof ReadFailed;
  const { photos } = await call<{ photos?: PhotosFor[] }>(
    "report",
    { night, vanId, leaseId, ...(failed ? { error: read.trouble } : read) },
    token,
  );
  // Done or not done is with the closer by now. The photos come after, and
  // give way to a van he has saved since: the server asks for them again.
  if (failed || !photos?.length || (await peek(token))) return;
  try {
    // Both inspections at once. The damage check starts when the last is in.
    await Promise.all(photos.map((wanted) => sendPhotos(job, read.cortexId, wanted, token)));
  } catch (error) {
    if (error instanceof Refused && error.status === 401) throw error;
    console.warn("Photos left for later:", error);
  }
}

/** What one request may carry. The site takes 4 MB, and Vercel 4.5. */
const MOST_BYTES = 3_700_000;

/** Copy one inspection's photos across, in as few requests as they fit in. */
async function sendPhotos(job: Job, cortexId: string, wanted: PhotosFor, token: string) {
  const { id: inspectionId, ...which } = wanted;
  const { night, vanId } = job;
  const listed = await listPhotos(cortexId, which);
  const none = listed === "none";
  const views = listed === null || listed === "none" ? [] : listed;
  const copies = (await Promise.all(views.map(async (view) => ({ view, copy: await copyPhoto(which, view) }))))
    .flatMap(({ view, copy }) => (copy ? [{ view, ...copy }] : []));
  if (copies.length === 0) {
    await call("photo", { night, vanId, inspectionId, count: views.length, none }, token);
    return;
  }

  const loads: (typeof copies)[] = [[]];
  let bytes = 0;
  for (const one of copies) {
    if (bytes > 0 && bytes + one.photo.size > MOST_BYTES) {
      loads.push([]);
      bytes = 0;
    }
    loads.at(-1)!.push(one);
    bytes += one.photo.size;
  }
  for (const [index, load] of loads.entries()) {
    const form = new FormData();
    for (const [name, value] of Object.entries({ night, vanId, inspectionId })) form.set(name, value);
    for (const { view, photo, width, height } of load) {
      form.set(view, photo, `${view}.jpg`);
      form.set(`${view}Size`, `${width}x${height}`);
    }
    // With the last of them: that is what says they are all in.
    if (index === loads.length - 1) form.set("count", `${views.length}`);
    await call("photo", form, token);
  }
}

async function round() {
  for (let done = 0; done < MOST_IN_A_ROW; done++) {
    const link = await readLink();
    if (!link || (done === 0 && Date.now() < (await readStatus()).nextAt)) break;
    await backIn();
    const { cortex } = await readStatus();

    try {
      const version = chrome.runtime.getManifest().version;
      const work = await call<Work>("work", { state: cortex, version }, link.token);
      const { enabled, open, stillOut, job } = work;
      const busy = enabled && open;
      const before = await readStatus();
      const status = await saveStatus({
        ...(busy && !before.open ? { tryAgain: true } : {}),
        enabled, open, stillOut, problem: "",
        contactAt: Date.now(),
        nextAt: busy ? 0 : Date.now() + QUIET_MS,
      });
      keepAwake(
        busy && (stillOut > 0 || job !== null) &&
          (status.outSince === 0 || Date.now() - status.outSince < GIVE_UP_MS),
      );
      if (!busy) {
        await closeTab();
        break;
      }
      if (job) {
        // Its own save is not another van waiting, or its photos would be put off for nothing.
        if (job.askedAt > (await readStatus()).asked) await saveStatus({ asked: job.askedAt });
        await report(job, link.token);
        await sleep(BETWEEN_PAGES_MS);
        continue;
      }
      // Find out it is signed out before the first closer does.
      const due =
        Date.now() - status.cortexOkAt > CHECK_CORTEX_MS && Date.now() - status.triedAt > CHECK_AGAIN_MS;
      if (cortex === "ok" && stillOut > 0 && due) {
        await saveStatus({ triedAt: Date.now() });
        const seen = await inCortex(checkCortex);
        if (seen instanceof ReadFailed && seen.trouble !== "network" && seen.trouble !== "pageChanged") continue;
      }
      break;
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      if (error.status === 401) {
        await saveLink(null);
        await saveStatus({ problem: "disconnected", open: false });
        keepAwake(false);
        await closeTab();
      } else if (error.status === 0 || error.status >= 500) {
        await saveStatus({ problem: error.status === 0 ? "network" : "server" });
      }
      break;
    }
  }
  await badge();
}

const start = () => chrome.alarms.create(ALARM, { periodInMinutes: 0.5 });
chrome.runtime.onInstalled.addListener(start);
chrome.runtime.onStartup.addListener(() => {
  void start();
  void run();
});
chrome.alarms.onAlarm.addListener(() => void run());

/** Somebody opened or signed in to Cortex: that is the moment to look again. */
chrome.tabs.onUpdated.addListener(async (tabId, change, tab) => {
  if (change.status !== "complete" || !tab.url?.startsWith(`${CORTEX}/`)) return;
  const status = await readStatus();
  if (status.cortex === "ok") return;
  // Our own tab, while we are the one loading it, says nothing about a person.
  if (tabId === status.tabId && running) return;
  await saveStatus({ tryAgain: true });
  void run();
});

/** From the popup. */
chrome.runtime.onMessage.addListener((message, _sender, answer) => {
  (async () => {
    if (message === "connected") {
      await saveStatus({ nextAt: 0, problem: "" });
      await start();
      void run();
    } else if (message === "openCortex") {
      const { tabId } = await readStatus();
      const tab = tabId ? await chrome.tabs.get(tabId).catch(() => null) : null;
      if (tab?.id) {
        await chrome.tabs.update(tab.id, { active: true });
        await chrome.windows.update(tab.windowId, { focused: true });
      } else await chrome.tabs.create({ url: CORTEX });
    }
    answer(true);
  })();
  return true;
});
