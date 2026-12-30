/**
 * Which model finds the damage? Runs each one over real vans and writes one
 * page to mark by hand. It asks and reads exactly as the app does.
 *
 *   node scripts/dvic-compare.mjs collect <folder>
 *       Copies the photos the local copy has of tonight's vans. Local only.
 *   node scripts/dvic-compare.mjs <folder> [--yes]
 *       Says what it would cost. With --yes, asks Google and writes
 *       <folder>/index.html. SENDS THE PHOTOS TO GOOGLE, and costs money.
 *
 * A van is a folder: <folder>/<any name>/pre/front.jpg … post/cargo.jpg.
 * An optional known.txt lists what is already wrong with it, a line each.
 * The photos are real, so the folder must be one that git ignores. dvic-vans is.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import Module, { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const require = createRequire(join(root, "package.json"));
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

// The app's own TypeScript, compiled as it is asked for.
const ts = require("typescript");
const find = Module._resolveFilename;
Module._resolveFilename = function (id, ...rest) {
  return id.startsWith("@/") ? join(root, "src", `${id.slice(2)}.ts`) : find.call(this, id, ...rest);
};
Module._extensions[".ts"] = (module, file) =>
  module._compile(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: "commonjs", target: "es2022", esModuleInterop: true },
    }).outputText,
    file,
  );
const app = (path) => require(join(root, "src", path));
const { PHOTO_VIEWS } = app("lib/dvic.ts");

const args = process.argv.slice(2).filter((one) => one !== "--yes");
const yes = process.argv.includes("--yes");
const collecting = args[0] === "collect";
const folder = args[collecting ? 1 : 0] && resolve(args[collecting ? 1 : 0]);
if (!folder) stop("Which folder? For example: node scripts/dvic-compare.mjs dvic-vans");
if (!relative(root, folder).startsWith("..")) {
  try {
    execFileSync("git", ["check-ignore", "-q", join(folder, "x.jpg")], { cwd: root });
  } catch {
    stop("Git would pick that folder up, and these are real photos. Use dvic-vans.");
  }
}

if (collecting) await collect();
else await compare();

/** Out of the emulator on this computer, and nowhere else. */
async function collect() {
  const bucket = "demo-closing.appspot.com";
  const base = `http://127.0.0.1:9199/storage/v1/b/${bucket}/o`;
  const headers = { Authorization: "Bearer owner" };
  const listed = await fetch(`${base}?prefix=dvic/`, { headers }).catch(() => null);
  if (!listed?.ok) stop("The local copy is not running.");
  const vans = new Map();
  for (const { name } of (await listed.json()).items ?? []) {
    const [, night, van, inspection, file] = name.split("/");
    const key = `${night}_${van}`;
    if (!vans.has(key)) vans.set(key, { night, van, files: [] });
    vans.get(key).files.push({ name, inspection, file });
  }
  let saved = 0;
  for (const [key, { night, van, files }] of vans) {
    const stored = await fetch(
      `http://127.0.0.1:8080/v1/projects/demo-closing/databases/(default)/documents/dvicNights/${night}/vans/${van}`,
      { headers },
    ).then((response) => response.json());
    const list = (stored.fields?.inspections?.arrayValue?.values ?? []).map(({ mapValue }) => mapValue.fields);
    list.sort((a, b) => Date.parse(a.at.timestampValue) - Date.parse(b.at.timestampValue));
    const post = list.findLastIndex((one) => one.phase.stringValue === "post");
    const pre = list.slice(0, Math.max(0, post)).findLast((one) => one.phase.stringValue === "pre");
    if (!pre) continue;
    for (const [phase, one] of [["pre", pre], ["post", list[post]]]) {
      mkdirSync(join(folder, key, phase), { recursive: true });
      for (const { name, file } of files.filter(({ inspection }) => inspection === one.id.stringValue)) {
        const photo = await fetch(`${base}/${encodeURIComponent(name)}?alt=media`, { headers });
        writeFileSync(join(folder, key, phase, file), Buffer.from(await photo.arrayBuffer()));
      }
    }
    saved++;
  }
  console.log(`${saved} vans copied to ${folder}`);
}

async function compare() {
  const { DVIC_MODELS, costOf } = app("lib/dvicModels.ts");
  const { VIEW_LABEL, skippedWords } = app("lib/dvicDamage.ts");
  const { questionFor, readAnswer } = app("lib/server/dvicAi/prompt.ts");
  const { gemini } = app("lib/server/dvicAi/gemini.ts");

  const photo = (van, phase, view) => {
    for (const [end, type] of [["jpg", "image/jpeg"], ["png", "image/png"], ["webp", "image/webp"]]) {
      const path = join(folder, van, phase, `${view}.${end}`);
      if (existsSync(path)) return { bytes: new Uint8Array(readFileSync(path)), type, src: `${encodeURIComponent(van)}/${phase}/${view}.${end}` };
    }
    return null;
  };
  if (!existsSync(folder)) stop(`${folder} is not there.`);
  const vans = readdirSync(folder, { withFileTypes: true })
    .filter((one) => one.isDirectory())
    .map(({ name }) => ({
      name,
      pairs: PHOTO_VIEWS.map((view) => ({ view, pre: photo(name, "pre", view), post: photo(name, "post", view) })).filter(
        (one) => one.pre && one.post,
      ),
      known: existsSync(join(folder, name, "known.txt"))
        ? readFileSync(join(folder, name, "known.txt"), "utf8").split(/\r?\n/).filter(Boolean)
        : [],
    }))
    .filter((van) => van.pairs.length > 0);
  if (vans.length === 0) stop("No vans in there with both pre and post photos.");

  const guess = DVIC_MODELS.reduce((sum, model) => sum + costOf(model, 12_000, 2_500), 0) * vans.length;
  console.log(`${vans.length} vans, ${DVIC_MODELS.length} models: about $${guess.toFixed(2)}.`);
  if (!yes) stop("Nothing was sent. Add --yes to send these photos to Google and pay for it.");
  if (!process.env.GEMINI_API_KEY && existsSync(join(root, ".env.local"))) process.loadEnvFile(join(root, ".env.local"));

  for (const van of vans) {
    // The models side by side, the vans one after another: easy on the rate limit.
    van.results = await Promise.all(
      DVIC_MODELS.map(async (model) => {
        const began = Date.now();
        const done = (more) => ({ model: model.id, seconds: (Date.now() - began) / 1000, cost: 0, ...more });
        try {
          const answer = await gemini.ask(model.id, questionFor(van.pairs, van.known));
          const read = readAnswer(answer.text, van.pairs.map(({ view }) => view));
          const cost = costOf(model, answer.tokensIn, answer.tokensOut);
          return done(read ? { ...read, cost } : { error: "The answer did not read right.", cost });
        } catch (error) {
          const spent = error.spent ?? { tokensIn: 0, tokensOut: 0 };
          return done({ error: error.message, cost: costOf(model, spent.tokensIn, spent.tokensOut) });
        }
      }),
    );
    console.log(van.name, van.results.map((one) => one.error ?? `${one.findings.length} found`).join(" | "));
  }
  const out = join(folder, "index.html");
  writeFileSync(out, page(vans, DVIC_MODELS, VIEW_LABEL, skippedWords));
  const spent = vans.flatMap((van) => van.results).reduce((sum, one) => sum + one.cost, 0);
  console.log(`Cost $${spent.toFixed(3)}. Open ${out}`);
}

function page(vans, models, labels, skippedWords) {
  const safe = (value) => String(value).replace(/[&<>"]/g, (one) => `&#${one.charCodeAt(0)};`);
  const mark = (box) =>
    box ? `<i style="top:${box[0] / 10}%;left:${box[1] / 10}%;height:${(box[2] - box[0]) / 10}%;width:${(box[3] - box[1]) / 10}%"></i>` : "";
  const label = (id) => models.find((one) => one.id === id).label;
  const facts = vans.map((van) => ({
    name: van.name,
    results: van.results.map((one) => ({
      model: one.model,
      failed: Boolean(one.error),
      flagged: !one.error && one.findings.some(({ confidence }) => confidence !== "low"),
      seconds: one.seconds,
      cost: one.cost,
    })),
  }));
  const section = (van) => `<section><h2>${safe(van.name)}</h2>
<fieldset data-van="${safe(van.name)}"><legend>Is there really new damage?</legend>
<label><input type="radio" name="v-${safe(van.name)}" value="yes"> Yes</label>
<label><input type="radio" name="v-${safe(van.name)}" value="no"> No</label></fieldset>
<div class="models">${van.results
    .map(
      (one) => `<div><h3>${safe(label(one.model))}</h3><p>${one.seconds.toFixed(1)} s, ${(one.cost * 100).toFixed(1)}¢</p>${
        one.error
          ? `<p>Failed: ${safe(one.error)}</p>`
          : `<ul>${one.findings.map((f) => `<li><b>${safe(f.text)}</b><br>${labels[f.view]}, ${f.confidence}</li>`).join("") || "<li>Nothing new</li>"}</ul>${
              one.skipped.length ? `<p>Not compared: ${safe(skippedWords(one.skipped))}</p>` : ""
            }`
      }</div>`,
    )
    .join("")}</div>
<div class="photos">${van.pairs
    .map(
      ({ view, pre, post }) => `<figure><figcaption>${labels[view]}</figcaption><span><img loading="lazy" src="${pre.src}" alt="Pre"></span><span><img loading="lazy" src="${post.src}" alt="Post">${van.results
        .flatMap((one) => one.findings ?? [])
        .filter((f) => f.view === view)
        .map((f) => mark(f.box))
        .join("")}</span></figure>`,
    )
    .join("")}</div></section>`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>DVIC models</title>
<style>body{font:16px/1.5 system-ui;margin:0 auto;max-width:1200px;padding:24px;color:#0e1419}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #e1e6ec;padding:8px;text-align:left}section{border-top:2px solid #c8d0da;margin-top:40px}fieldset{border:0;padding:0;font-size:18px}label{margin-right:20px}.models{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:20px}.photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px}figure{margin:0;display:grid;grid-template-columns:1fr 1fr;gap:4px}figcaption{grid-column:1/3;font-weight:600}span{position:relative}img{width:100%;display:block}i{position:absolute;border:2px solid #ffb020;box-shadow:0 0 0 1px #000}</style>
<h1>Which model finds the damage?</h1><p>Mark each van below. A model caught it if it reported anything with high or medium confidence, so check that it is the right thing.</p>
<table><thead><tr><th>Model<th>Real damage caught<th>Real damage missed<th>False alarms on clean vans<th>Failed<th>Seconds<th>Cost a van</thead><tbody id="sum"></tbody></table>
${vans.map(section).join("\n")}
<script>const facts=${JSON.stringify(facts).replace(/</g, "\\u003c")},names=${JSON.stringify(Object.fromEntries(models.map((one) => [one.id, one.label])))},key="dvic "+location.pathname;
let marks={};try{marks=JSON.parse(localStorage.getItem(key))||{}}catch{}
function sum(){const rows=Object.keys(names).map(id=>{const all=facts.map(v=>({mark:marks[v.name],...v.results.find(r=>r.model===id)})),ok=all.filter(r=>!r.failed),n=(mark,flagged)=>ok.filter(r=>r.mark===mark&&r.flagged===flagged).length,avg=f=>all.reduce((s,r)=>s+r[f],0)/all.length;return[names[id],n("yes",true),n("yes",false),n("no",true)+" of "+(n("no",true)+n("no",false)),all.length-ok.length,avg("seconds").toFixed(1),(avg("cost")*100).toFixed(1)+"¢"]});document.getElementById("sum").replaceChildren(...rows.map(r=>{const tr=document.createElement("tr");r.forEach(c=>tr.insertCell().textContent=c);return tr}))}
document.querySelectorAll("fieldset").forEach(f=>{const v=f.dataset.van;f.querySelectorAll("input").forEach(i=>{i.checked=marks[v]===i.value;i.onchange=()=>{marks[v]=i.value;try{localStorage.setItem(key,JSON.stringify(marks))}catch{}sum()}})});sum();</script></html>`;
}
