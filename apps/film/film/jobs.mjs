// Lists the 3D pictures the film needs, each once. node film/jobs.mjs <out.json> [first frame] [last frame] [step]
import { writeFileSync } from "node:fs";
import { FRAMES, beatOf, filmTime, onScreen, phoneShot } from "./timeline.mjs";
const [file, first = 0, last = FRAMES - 1, step = 1] = process.argv.slice(2);
const jobs = new Map();
for (let f = +first; f <= +last; f += +step) {
  const b = filmTime(beatOf(f));
  for (const scene of onScreen(b)) if (scene.phone) { const shot = phoneShot(scene, b); if (!jobs.has(shot.id)) jobs.set(shot.id, shot); }
}
const list = [...jobs.values()].sort((a, b) => a.ground.localeCompare(b.ground));
writeFileSync(file, JSON.stringify(list));
console.log(list.length, "pictures");
