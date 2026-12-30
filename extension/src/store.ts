/**
 * What the extension remembers. Chrome stops the worker whenever it is idle,
 * so nothing that matters lives in a variable.
 *
 * The connection is kept for good. The rest lasts until Chrome is closed.
 */
export type CortexState = "ok" | "signedOut" | "blocked";
export type Problem = "network" | "server" | "disconnected" | "";

export type Status = {
  cortex: CortexState;
  /** The last time a Cortex page opened as it should. */
  cortexOkAt: number;
  /** When it was first turned away, for letting the laptop sleep in the end. */
  outSince: number;
  /** A person has Cortex open somewhere, so one more try is worth it. */
  tryAgain: boolean;
  triedAt: number;
  enabled: boolean;
  open: boolean;
  stillOut: number;
  contactAt: number;
  /** The last ask we know of, by the server's clock. */
  asked: number;
  nextAt: number;
  problem: Problem;
  tabId: number;
};

const START: Status = {
  cortex: "ok", cortexOkAt: 0, outSince: 0, tryAgain: false, triedAt: 0,
  enabled: true, open: false, stillOut: 0, contactAt: 0, asked: 0, nextAt: 0, problem: "", tabId: 0,
};

export type Link = { token: string; label: string };

export async function readStatus(): Promise<Status> {
  return { ...START, ...(await chrome.storage.session.get("status")).status as Partial<Status> | undefined };
}
export async function saveStatus(patch: Partial<Status>): Promise<Status> {
  const status = { ...(await readStatus()), ...patch };
  await chrome.storage.session.set({ status });
  return status;
}
export async function readLink(): Promise<Link | null> {
  return ((await chrome.storage.local.get("link")).link as Link | undefined) ?? null;
}
export async function saveLink(link: Link | null) {
  if (link) await chrome.storage.local.set({ link });
  else await chrome.storage.local.remove("link");
}
