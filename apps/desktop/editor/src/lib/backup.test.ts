import { describe, expect, test } from "vitest";
import { parseBackup, restore, type Backup } from "@/lib/backup";
import { findButton } from "@/lib/model";

const picture = (id: string, slot: number, file: string) => ({ id, slot, title: id, icon: { type: "image" as const, path: "images/" + file, fill: true } });

function backup(images?: Record<string, string>): Backup {
  return {
    version: 1,
    grid: { columns: 5, rows: 3 },
    default_profile_id: "p",
    profiles: [
      {
        id: "p",
        name: "P",
        pages: [
          {
            buttons: [
              picture("a", 0, "one.png"),
              { id: "f", slot: 1, title: "F", folder: { pages: [{ buttons: [picture("b", 1, "one.png"), picture("c", 2, "two.png")] }] } },
            ],
          },
        ],
      },
    ],
    ...(images ? { images } : {}),
  };
}

describe("backup", () => {
  test("uploads each picture once and points every key at it", async () => {
    const uploads: string[] = [];
    const { config, lost } = await restore(backup({ "one.png": btoa("first"), "two.png": btoa("second") }), async (blob) => {
      const text = await blob.text();
      uploads.push(text);
      return { path: "images/new-" + text + ".png", opaque: false };
    });
    expect(uploads.sort()).toEqual(["first", "second"]);
    expect(lost).toEqual([]);
    expect(findButton(config, "a")?.icon).toEqual({ type: "image", path: "images/new-first.png", fill: true });
    expect(findButton(config, "b")?.icon).toEqual({ type: "image", path: "images/new-first.png", fill: true });
    expect(findButton(config, "c")?.icon).toEqual({ type: "image", path: "images/new-second.png", fill: true });
    expect(config).not.toHaveProperty("images");
  });

  test("names the keys whose picture it could not bring, and leaves them as they were", async () => {
    const { config, lost } = await restore(backup({ "one.png": "not base64!", "two.png": btoa("second") }), async () => {
      throw new Error("too large");
    });
    expect(lost.sort()).toEqual(["a", "b", "c"]);
    expect(findButton(config, "a")?.icon).toEqual({ type: "image", path: "images/one.png", fill: true });
  });

  test("takes an older backup without pictures through the same path", async () => {
    const { config, lost } = await restore(backup(), async () => ({ path: "images/unused.png", opaque: true }));
    expect(lost.sort()).toEqual(["a", "b", "c"]);
    expect(config).toEqual(backup());
  });

  test("turns down files that are not a backup", () => {
    expect(parseBackup(JSON.stringify(backup()))).toEqual(backup());
    for (const text of ["nope", "[]", "{}", JSON.stringify({ ...backup(), profiles: [] })]) expect(parseBackup(text)).toBeNull();
  });
});
