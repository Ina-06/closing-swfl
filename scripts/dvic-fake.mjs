/**
 * A pretend DVIC laptop, for seeing every state without Cortex. Local only.
 *
 *   node scripts/dvic-fake.mjs <pairing code> <what> [http://localhost:3100]
 *
 * <what> is what it finds on every van the closer saves:
 *   done | nophotos | notdone | empty | twice | vanNotFound | pageChanged |
 *   network | signedOut | blocked
 *
 * It refuses any address that is not this computer, and then checks that the
 * site really is on the Firebase emulator before it reports anything: a local
 * site can still be pointed at the real database. Every name is made up.
 */
const [code, what = "done", site = "http://localhost:3100"] = process.argv.slice(2);
const FINDS = ["done", "nophotos", "notdone", "empty", "twice"];
const FAILS = ["vanNotFound", "pageChanged", "network"];
const STATES = ["signedOut", "blocked"];
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

if (!["localhost", "127.0.0.1"].includes(new URL(site).hostname)) stop("Local sites only.");
if (![...FINDS, ...FAILS, ...STATES].includes(what)) stop(`Pick one of: ${[...FINDS, ...FAILS, ...STATES].join(", ")}`);
if (!/^\d{8}$/.test(code ?? "")) stop("Give the 8-digit pairing code from Dispatch, Codes.");

async function call(route, body, token) {
  const response = await fetch(`${site}/api/dvic/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  const said = await response.json().catch(() => ({}));
  if (!response.ok) stop(`${route}: ${response.status} ${said.error ?? ""}`);
  return said;
}

const { token, label } = await call("pair", { code });
const id = token.split(".")[0];
const emulator = await fetch(
  `http://127.0.0.1:8080/v1/projects/demo-closing/databases/(default)/documents/dvicConnections/${id}`,
  { headers: { Authorization: "Bearer owner" } },
).catch(() => null);
if (!emulator?.ok) {
  stop("This site is not on the emulator, so nothing was reported. Disconnect the laptop in Dispatch, Codes.");
}
console.log(`Connected as ${label}. Reporting “${what}”. Ctrl+C stops it.`);

const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();
const one = (phase, minutes, photoCount = 6, driverName = "Alex Sample Tester") => ({
  phase, at: ago(minutes), driverName, result: "Passed", photoCount,
});
const FOUND = {
  done: () => [one("pre", 30), one("post", 4)],
  nophotos: () => [one("pre", 30), one("post", 4, 0)],
  notdone: () => [one("pre", 30)],
  empty: () => [],
  twice: () => [one("pre", 40), one("post", 25), one("pre", 10, 6, "Robin Sample")],
};

for (;;) {
  const { job } = await call("work", { state: STATES.includes(what) ? what : "ok", version: "fake" }, token);
  if (job) {
    const { night, vanId, leaseId } = job;
    const answer = FAILS.includes(what) ? { error: what } : { inspections: FOUND[what]() };
    await call("report", { night, vanId, leaseId, ...answer }, token);
    console.log(`${job.van}: ${what}`);
  }
  await new Promise((resolve) => setTimeout(resolve, job ? 500 : 4_000));
}
