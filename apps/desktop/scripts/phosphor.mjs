import { readFileSync, readdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join } from "node:path";

const [source, target] = process.argv.slice(2);
const directory = join(source, "assets", "fill");
const icons = Object.fromEntries(
  readdirSync(directory)
    .filter((file) => file.endsWith("-fill.svg"))
    .sort()
    .map((file) => {
      const svg = readFileSync(join(directory, file), "utf8");
      const body = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
      return [file.slice(0, -"-fill.svg".length), body];
    }),
);
writeFileSync(join(target, "phosphor-fill.json"), JSON.stringify(icons));
copyFileSync(join(source, "LICENSE"), join(target, "phosphor-LICENSE"));
