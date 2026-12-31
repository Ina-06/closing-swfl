/**
 * Builds the extension.
 *
 *   npm run build                 dist/        for swfl.app
 *   node build.mjs --local        dist-local/  for a site on this computer
 *   npm run package               dist/, and a zip of it for the Chrome Web Store
 *
 * Load the folder in chrome://extensions with Developer mode on.
 */
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const local = process.argv.includes("--local");
// The www address itself: swfl.app redirects there, and a redirect drops the token.
const site = local ? "http://localhost:3100" : "https://www.swfl.app";
const out = `${here}${local ? "dist-local" : "dist"}`;

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: ["worker", "reader", "popup"].map((name) => `${here}src/${name}.ts`),
  outdir: out,
  bundle: true,
  format: "iife",
  target: "chrome120",
  charset: "utf8",
  define: { __SITE__: JSON.stringify(site) },
  tsconfig: `${here}tsconfig.json`,
});
await writeFile(
  `${out}/manifest.json`,
  (await readFile(`${here}manifest.json`, "utf8")).replace("__SITE__", site),
);
for (const file of ["popup.html", "popup.css"]) await cp(`${here}src/${file}`, `${out}/${file}`);
await cp(`${here}icons`, `${out}/icons`, { recursive: true });
console.log(`Built ${out} for ${site}`);

if (process.argv.includes("--zip") && !local) {
  const { version } = JSON.parse(await readFile(`${out}/manifest.json`, "utf8"));
  const zip = `${here}swfl-post-dvic-${version}.zip`;
  await rm(zip, { force: true });
  // Windows' own tar writes zips. Git's, found first in its shell, does not.
  const tar = process.platform === "win32" ? `${process.env.SystemRoot}\\System32\\tar.exe` : "tar";
  execFileSync(tar, ["-a", "-c", "-f", zip, "-C", out, "manifest.json", "worker.js", "reader.js", "popup.js", "popup.html", "popup.css", "icons"]);
  console.log(`Packed ${zip}`);
}
