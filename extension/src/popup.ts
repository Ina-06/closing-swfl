import { Refused, call } from "./site";
import { readLink, readStatus, saveLink, saveStatus, type Link, type Status } from "./store";

const get = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const show = (id: string, yes: boolean) => (get(id).hidden = !yes);

function words(link: Link | null, status: Status): [title: string, line: string] {
  if (!link) {
    return status.problem === "disconnected"
      ? ["Connect this laptop again", "It was disconnected in Closing. Get a new code in Dispatch, under Codes."]
      : ["Connect this laptop", "Get the 8-digit code in Dispatch, under Codes. You only do this once."];
  }
  if (status.problem) return ["Cannot reach Closing", "Check the internet. It keeps trying by itself."];
  if (!status.contactAt) return ["Starting", "This takes a moment."];
  if (!status.enabled) return ["Switched off", "The Post DVIC check is off in Settings."];
  if (status.cortex === "signedOut") return ["Sign in to Cortex", "It is signed out, so the closer cannot see any Post DVICs."];
  if (status.cortex === "blocked") return ["Cortex needs you", "Open it and do what the page asks. The rest carries on by itself."];
  if (!status.open) return ["Ready for tonight", "It starts by itself when the night is opened."];
  const out = status.stillOut;
  return [
    "Checking Post DVICs",
    out > 0
      ? `${out} ${out === 1 ? "driver" : "drivers"} still out. Leave this laptop on, with Chrome open.`
      : "Everyone is in. Leave this laptop on until End Day.",
  ];
}

async function draw() {
  const [link, status] = await Promise.all([readLink(), readStatus()]);
  const [title, line] = words(link, status);
  get("title").textContent = title;
  get("line").textContent = line;
  get("label").textContent = link?.label ?? "";
  show("pair", !link);
  show("facts", link !== null && status.contactAt > 0);
  const inside = status.cortex === "ok";
  get("cortex").textContent = !inside
    ? status.cortex === "signedOut" ? "Signed out" : "Needs attention"
    : status.cortexOkAt ? "Signed in" : "Not opened yet";
  get("cortex").className = !inside ? "wrong" : status.cortexOkAt ? "ok" : "";
  get("seen").textContent = new Date(status.contactAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  show("open", link !== null && !inside && !status.problem);
}

const code = get<HTMLInputElement>("code");
code.addEventListener("input", () => {
  const digits = code.value.replace(/\D/g, "").slice(0, 8);
  code.value = digits.length > 4 ? `${digits.slice(0, 4)} ${digits.slice(4)}` : digits;
  show("error", false);
});

get("pair").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = get<HTMLButtonElement>("connect");
  const fail = (message: string) => {
    get("error").textContent = message;
    show("error", true);
  };
  const digits = code.value.replace(/\D/g, "");
  if (digits.length !== 8) return fail("The code is 8 digits.");
  button.disabled = true;
  try {
    await saveLink(await call<Link>("pair", { code: digits }));
    await saveStatus({ problem: "" });
    code.value = "";
    await chrome.runtime.sendMessage("connected");
  } catch (error) {
    fail(error instanceof Refused ? error.message : "Something went wrong. Try again.");
  }
  button.disabled = false;
  await draw();
});

get("open").addEventListener("click", () => chrome.runtime.sendMessage("openCortex"));
chrome.storage.onChanged.addListener(() => void draw());
void draw().then(() => {
  if (!get("pair").hidden) code.focus();
});
