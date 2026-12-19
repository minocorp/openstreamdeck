import { describe, expect, test } from "vitest";
import type { Config } from "./generated/Config";
import {
  FOLDER_PAGE_SIZE,
  PAGE_SIZE,
  addButton,
  addPage,
  addProfile,
  allIds,
  countButtons,
  findButton,
  moveButton,
  pagesAt,
  removeButton,
  removePage,
  removeProfile,
  updateButton,
  type Place,
} from "./model";

function sample(): Config {
  return {
    version: 1,
    default_profile_id: "p1",
    profiles: [
      {
        id: "p1",
        name: "Default",
        pages: [
          {
            buttons: [
              { id: "a", title: "A" },
              { id: "b", title: "B" },
              { id: "f", title: "Folder", folder: { pages: [{ buttons: [{ id: "c", title: "C" }] }] } },
            ],
          },
          { buttons: [] },
        ],
      },
      { id: "p2", name: "Other", pages: [{ buttons: [] }] },
    ],
  };
}

const root: Place = { profileId: "p1", folders: [] };
const folder: Place = { profileId: "p1", folders: ["f"] };
const ids = (config: Config, place = root, page = 0) => pagesAt(config, place)?.[page]?.buttons.map((button) => button.id);

describe("model", () => {
  test("finds buttons and counts folder contents", () => {
    const config = sample();
    expect(findButton(config, "c")?.title).toBe("C");
    expect(countButtons(findButton(config, "f")!)).toBe(1);
    expect(pagesAt(config, folder)?.[0]?.buttons[0]?.id).toBe("c");
    expect([...allIds(config)].sort()).toEqual(["a", "b", "c", "f", "p1", "p2"]);
  });

  test("updates and removes nested buttons without touching the original", () => {
    const config = sample();
    const renamed = updateButton(config, "c", (button) => ({ ...button, title: "Renamed" }));
    expect(findButton(renamed, "c")?.title).toBe("Renamed");
    expect(findButton(config, "c")?.title).toBe("C");
    expect(findButton(removeButton(config, "f"), "c")).toBeUndefined();
  });

  test("adds buttons at the end until the page is full", () => {
    let config = sample();
    const added = addButton(config, root, 0)!;
    expect(ids(added.config)?.at(-1)).toBe(added.id);
    expect(added.id).toMatch(/^b_[0-9a-z]+$/);
    for (let count = 3; count < PAGE_SIZE; count += 1) config = addButton(config, root, 0)!.config;
    expect(ids(config)).toHaveLength(PAGE_SIZE);
    expect(addButton(config, root, 0)).toBeNull();
    let inside = sample();
    for (let count = 1; count < FOLDER_PAGE_SIZE; count += 1) inside = addButton(inside, folder, 0)!.config;
    expect(addButton(inside, folder, 0)).toBeNull();
  });

  test("moves buttons within a page, across pages, into folders and out", () => {
    const config = sample();
    expect(ids(moveButton(config, root, { page: 0, index: 0 }, { kind: "slot", index: 2 })!)).toEqual(["b", "f", "a"]);
    expect(ids(moveButton(config, root, { page: 0, index: 2 }, { kind: "slot", index: 0 })!)).toEqual(["f", "a", "b"]);
    const moved = moveButton(config, root, { page: 0, index: 1 }, { kind: "page", page: 1 })!;
    expect(ids(moved, root, 1)).toEqual(["b"]);
    const filed = moveButton(config, root, { page: 0, index: 0 }, { kind: "folder", id: "f" })!;
    expect(ids(filed)).toEqual(["b", "f"]);
    expect(ids(filed, folder)).toEqual(["c", "a"]);
    const lifted = moveButton(config, folder, { page: 0, index: 0 }, { kind: "parent" })!;
    expect(ids(lifted)).toEqual(["a", "b", "f", "c"]);
    expect(ids(lifted, folder)).toEqual([]);
    expect(moveButton(config, root, { page: 0, index: 2 }, { kind: "folder", id: "f" })).toBeNull();
  });

  test("manages pages and profiles", () => {
    const config = sample();
    expect(pagesAt(addPage(config, root), root)).toHaveLength(3);
    expect(pagesAt(removePage(config, root, 1)!, root)).toHaveLength(1);
    expect(removePage(config, root, 0)).toBeNull();
    const { config: more, id } = addProfile(config, "New");
    expect(more.profiles.at(-1)).toEqual({ id, name: "New", pages: [{ buttons: [] }] });
    const without = removeProfile(config, "p1")!;
    expect(without.default_profile_id).toBe("p2");
    expect(removeProfile(without, "p2")).toBeNull();
  });
});
