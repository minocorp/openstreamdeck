// Writes the licenses of everything built into the desktop app: the crates and editor packages in its dependency
// trees, and the parts neither lists. Needs the editor's packages installed.
// Usage: node scripts/notices.mjs <output> <rust-target>... [<name>=<license file>]...
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const [output, ...rest] = process.argv.slice(2);
const targets = rest.filter((argument) => !argument.includes("="));
const extras = rest.filter((argument) => argument.includes("=")).map((argument) => argument.split("="));
if (!output || targets.length === 0) {
  console.error("Usage: node scripts/notices.mjs <output> <rust-target>... [<name>=<license file>]...");
  process.exit(1);
}

const json = (command) => JSON.parse(execSync(command, { encoding: "utf8", maxBuffer: 1 << 28 }));
const read = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n").trim();
const licenseFiles = (folder) =>
  readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(entry.name))
    .map((entry) => read(join(folder, entry.name)))
    .sort();

// Each license text once, under the names of everything it covers.
const texts = new Map();
const add = (name, text) => texts.set(text, (texts.get(text) ?? new Set()).add(name));

const apache = read("../../LICENSE");
const mit = (holders) => `MIT License

Copyright (c) ${holders}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.`;

for (const target of targets) {
  const metadata = json(`cargo metadata --format-version 1 --locked --filter-platform ${target}`);
  const packages = new Map(metadata.packages.map((pkg) => [pkg.id, pkg]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const linked = new Set([metadata.resolve.root]);
  for (const id of linked) {
    for (const dependency of nodes.get(id).deps) {
      const isLinked = dependency.dep_kinds.some(({ kind }) => kind === null);
      // Procedural macros run in the compiler and leave nothing of their own in the app.
      const isMacro = packages.get(dependency.pkg).targets.some((t) => t.kind.includes("proc-macro"));
      if (isLinked && !isMacro) linked.add(dependency.pkg);
    }
  }
  linked.delete(metadata.resolve.root);
  for (const id of linked) {
    const pkg = packages.get(id);
    const name = `${pkg.name} ${pkg.version}`;
    const files = licenseFiles(dirname(pkg.manifest_path));
    // A crate published without its license text gets the standard one of a license it offers.
    if (files.length > 0) files.forEach((text) => add(name, text));
    else if (/Apache-2\.0/.test(pkg.license)) add(name, apache);
    else if (pkg.license === "MIT") add(name, mit(`the ${pkg.name} authors${pkg.authors.length ? `: ${pkg.authors.join(", ")}` : ""}`));
    else throw new Error(`${name} (${pkg.license}) has no license text`);
  }
}

for (const list of Object.values(json("pnpm --dir editor licenses list --prod --json"))) {
  for (const pkg of list) {
    pkg.paths.forEach((folder, index) => {
      const name = `${pkg.name} ${pkg.versions[index]}`;
      const files = licenseFiles(folder);
      if (files.length === 0) throw new Error(`${name} has no license text`);
      files.forEach((text) => add(name, text));
    });
  }
}

// Its base styles are copied into the editor's CSS.
licenseFiles("editor/node_modules/tailwindcss").forEach((text) => add("Tailwind CSS", text));
add("Phosphor Icons", read("assets/phosphor-LICENSE"));
add("Rust standard library", apache);
if (targets.some((target) => target.includes("windows"))) add("Microsoft Edge WebView2 Loader", read("assets/webview2-LICENSE"));
for (const [name, file] of extras) add(name, read(file));

const rule = "=".repeat(78);
const sections = [...texts]
  .map(([text, names]) => [[...names].sort().join("\n"), text])
  .sort(([a], [b]) => a.localeCompare(b, "en"))
  .map(([names, text]) => `${rule}\n${names}\n${rule}\n\n${text}\n`);
writeFileSync(
  output,
  `OpenStreamDeck is licensed under the Apache License 2.0. It includes the software below, each part under its own\nlicense.\n\n${sections.join("\n")}`,
);
