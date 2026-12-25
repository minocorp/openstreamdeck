import { describe, expect, test } from "vitest";
import type { Config } from "@/generated/Config";
import {
  addButton,
  addPage,
  addProfile,
  allIds,
  applyImportDecisions,
  changedButton,
  copyButtonToProfile,
  countButtons,
  duplicateButton,
  duplicateProfile,
  findButton,
  groupButtonsIntoFolder,
  insertCopy,
  locateButton,
  mergeProfile,
  moveButton,
  moveButtonToPage,
  moveProfile,
  neighbor,
  pagesAt,
  profileGrid,
  removeButton,
  removeButtons,
  removePage,
  removeProfile,
  resizeGrid,
  resizeProfileGrid,
  swapMetaCtrlHotkey,
  updateButton,
  updateButtons,
  type Place,
} from "@/lib/model";

function sample(): Config {
  return {
    version: 1,
    grid: { columns: 5, rows: 3 },
    default_profile_id: "p1",
    profiles: [
      {
        id: "p1",
        name: "Default",
        pages: [
          {
            buttons: [
              { id: "a", slot: 0, title: "A" },
              { id: "b", slot: 1, title: "B" },
              { id: "f", slot: 7, title: "Folder", folder: { pages: [{ buttons: [{ id: "c", slot: 1, title: "C" }] }] } },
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
const cells = (config: Config, place = root, page = 0) => pagesAt(config, place)?.[page]?.buttons.map((button) => button.id + "@" + button.slot);

describe("model", () => {
  test("finds buttons and where they live", () => {
    const config = sample();
    expect(findButton(config, "c")?.title).toBe("C");
    expect(locateButton(config, "c")).toMatchObject({ place: folder, cell: { page: 0, slot: 1 } });
    expect(countButtons(findButton(config, "f")!)).toBe(1);
    expect([...allIds(config)].sort()).toEqual(["a", "b", "c", "f", "p1", "p2"]);
  });

  test("updates and removes nested buttons without touching the original", () => {
    const config = sample();
    const renamed = updateButton(config, "c", (button) => ({ ...button, title: "Renamed" }));
    expect(findButton(renamed, "c")?.title).toBe("Renamed");
    expect(findButton(config, "c")?.title).toBe("C");
    expect(findButton(removeButton(config, "f"), "c")).toBeUndefined();
  });

  test("adds a key in the cell it was asked for", () => {
    const config = sample();
    const added = addButton(config, root, { page: 0, slot: 12 }, { title: "Copy", action: { type: "hotkey", keys: "cmd+c" } })!;
    expect(findButton(added.config, added.id)).toEqual({ id: added.id, slot: 12, title: "Copy", action: { type: "hotkey", keys: "cmd+c" } });
    expect(cells(added.config)).toEqual(["a@0", "b@1", "f@7", added.id + "@12"]);
    expect(addButton(config, root, { page: 0, slot: 1 })).toBeNull();
    expect(addButton(config, root, { page: 0, slot: 15 })).toBeNull();
    expect(addButton({ ...config, grid: { columns: 8, rows: 4 } }, root, { page: 0, slot: 31 })).not.toBeNull();
    expect(addButton(config, folder, { page: 0, slot: 0 })).toBeNull();
  });

  test("moves keys to empty cells and swaps with keys", () => {
    const config = sample();
    expect(cells(moveButton(config, root, "a", { kind: "slot", page: 0, slot: 14 })!)).toEqual(["b@1", "f@7", "a@14"]);
    expect(cells(moveButton(config, root, "a", { kind: "slot", page: 0, slot: 1 })!)).toEqual(["b@0", "a@1", "f@7"]);
    const across = moveButton(config, root, "b", { kind: "slot", page: 1, slot: 4 })!;
    expect(cells(across)).toEqual(["a@0", "f@7"]);
    expect(cells(across, root, 1)).toEqual(["b@4"]);
    expect(moveButton(config, root, "a", { kind: "slot", page: 0, slot: 0 })).toBeNull();
  });

  test("files keys into folders and back out next to the folder", () => {
    const config = sample();
    const filed = moveButton(config, root, "a", { kind: "folder", id: "f" })!;
    expect(cells(filed)).toEqual(["b@1", "f@7"]);
    expect(cells(filed, folder)).toEqual(["c@1", "a@2"]);
    const lifted = moveButton(config, folder, "c", { kind: "parent" })!;
    expect(cells(lifted)).toEqual(["a@0", "b@1", "f@7", "c@8"]);
    expect(cells(lifted, folder)).toEqual([]);
    expect(moveButton(config, root, "f", { kind: "folder", id: "f" })).toBeNull();
  });

  test("duplicates and pastes next to the original, with new ids", () => {
    const config = sample();
    const copy = duplicateButton(config, "f")!;
    const made = findButton(copy.config, copy.id)!;
    expect(made.slot).toBe(8);
    expect(made.folder?.pages[0]?.buttons[0]?.id).not.toBe("c");
    expect(allIds(copy.config).size).toBe(allIds(config).size + 2);
    const pasted = insertCopy(config, root, findButton(config, "a")!, { page: 0, slot: 0 })!;
    expect(findButton(pasted.config, pasted.id)?.slot).toBe(2);
    let full = sample();
    for (let slot = 2; slot < 15; slot += 1) if (slot !== 7) full = addButton(full, root, { page: 0, slot })!.config;
    full = addButton(full, root, { page: 1, slot: 0 })!.config;
    const overflow = duplicateButton(full, "a")!;
    expect(locateButton(overflow.config, overflow.id)?.cell).toEqual({ page: 1, slot: 1 });
  });

  test("walks keys with the arrow keys", () => {
    const config = sample();
    const pages = pagesAt(config, root)!;
    expect(neighbor(pages, config.grid, "a", "right")).toBe("b");
    expect(neighbor(pages, config.grid, "b", "left")).toBe("a");
    expect(neighbor(pages, config.grid, "a", "left")).toBeUndefined();
    expect(neighbor(pages, config.grid, "b", "down")).toBe("f");
    expect(neighbor(pages, config.grid, "f", "up")).toBe("b");
    // On a 3x5 grid, slot 7 is row 2 under b.
    expect(neighbor(pages, { columns: 3, rows: 5 }, "a", "down")).toBe("f");
  });

  test("keeps rows and columns when the grid grows", () => {
    const { config, moved } = resizeGrid(sample(), { columns: 8, rows: 4 });
    expect(config.grid).toEqual({ columns: 8, rows: 4 });
    expect(moved).toBe(0);
    // f was row 1, column 2 on five columns; on eight it is slot 10.
    expect(cells(config)).toEqual(["a@0", "b@1", "f@10"]);
    expect(cells(config, folder)).toEqual(["c@1"]);
    expect(resizeGrid(config, { columns: 5, rows: 3 }).config).toEqual(sample());
  });

  test("moves keys that no longer fit instead of dropping them", () => {
    let config = sample();
    const ids: string[] = [];
    for (const slot of [5, 6, 14]) {
      const added = addButton(config, root, { page: 0, slot }, { title: "K" })!;
      config = added.config;
      ids.push(added.id);
    }
    const [k5, k6, k14] = ids;
    const { config: small, moved } = resizeGrid(config, { columns: 2, rows: 2 });
    expect(moved).toBe(2);
    expect(cells(small)).toEqual(["a@0", "b@1", k5 + "@2", k6 + "@3"]);
    expect(cells(small, root, 1)).toEqual(["f@0", k14 + "@1"]);
    expect(cells(small, folder)).toEqual(["c@1"]);
    expect(allIds(small)).toEqual(allIds(config));
    const onePage = { ...config, profiles: config.profiles.map((profile) => ({ ...profile, pages: profile.pages.slice(0, 1) })) };
    expect(pagesAt(resizeGrid(onePage, { columns: 2, rows: 2 }).config, root)).toHaveLength(2);
  });

  test("finds the key an undo touched", () => {
    const config = sample();
    expect(changedButton(config, updateButton(config, "c", (button) => ({ ...button, title: "X" })))).toBe("c");
    expect(changedButton(removeButton(config, "b"), config)).toBe("b");
    expect(changedButton(config, config)).toBeUndefined();
  });

  test("manages pages and profiles", () => {
    const config = sample();
    expect(pagesAt(addPage(config, root), root)).toHaveLength(3);
    expect(pagesAt(removePage(config, root, 1)!, root)).toHaveLength(1);
    expect(removePage(config, root, 0)).toBeNull();
    const { config: more, id } = addProfile(config, "New");
    expect(more.profiles.at(-1)).toEqual({ id, name: "New", pages: [{ buttons: [] }] });
    const twin = duplicateProfile(config, "p1", "Default copy")!;
    expect(twin.config.profiles.map((profile) => profile.name)).toEqual(["Default", "Default copy", "Other"]);
    expect(allIds(twin.config).size).toBe(allIds(config).size + 5);
    expect(moveProfile(config, "p2", 0)!.profiles.map((profile) => profile.id)).toEqual(["p2", "p1"]);
    expect(moveProfile(config, "p1", 1)).toBeNull();
    const without = removeProfile(config, "p1")!;
    expect(without.default_profile_id).toBe("p2");
    expect(removeProfile(without, "p2")).toBeNull();
  });

  test("bulk updates, removes, groups into folders, copies across profiles, and moves to pages", () => {
    const config = sample();
    const colored = updateButtons(config, ["a", "b"], (button) => ({ ...button, background_color: "#2E75CB" }));
    expect(findButton(colored, "a")?.background_color).toBe("#2E75CB");
    expect(findButton(colored, "b")?.background_color).toBe("#2E75CB");
    expect(findButton(colored, "c")?.background_color).toBeUndefined();

    const pruned = removeButtons(config, ["a", "b"]);
    expect(cells(pruned)).toEqual(["f@7"]);

    const grouped = groupButtonsIntoFolder(config, root, ["a", "b"], "Actions")!;
    const created = findButton(grouped.config, grouped.id)!;
    expect(created.slot).toBe(0);
    expect(created.title).toBe("Actions");
    expect(created.folder?.pages[0]?.buttons.map((b) => b.id + "@" + b.slot)).toEqual(["a@1", "b@2"]);
    expect(cells(grouped.config)).toEqual([grouped.id + "@0", "f@7"]);

    const copied = copyButtonToProfile(config, "a", "p2")!;
    expect(findButton(copied.config, copied.id)?.title).toBe("A");
    expect(cells(copied.config, { profileId: "p2", folders: [] })).toEqual([copied.id + "@0"]);

    const movedPage = moveButtonToPage(config, root, "a", 1)!;
    expect(cells(movedPage, root, 0)).toEqual(["b@1", "f@7"]);
    expect(cells(movedPage, root, 1)).toEqual(["a@0"]);
    expect(moveButtonToPage(config, root, "a", 0)).toBeNull();
  });

  test("resizes individual profile grids, merges profiles with fresh ids, and applies import decisions safely", () => {
    const config = sample();
    const { config: resized, moved } = resizeProfileGrid(config, "p1", { columns: 3, rows: 2 });
    expect(moved).toBe(0);
    expect(profileGrid(resized, "p1")).toEqual({ columns: 3, rows: 2 });
    expect(profileGrid(resized, "p2")).toEqual({ columns: 5, rows: 3 });
    expect(findButton(resized, "f")?.slot).toBe(5);
    expect(resizeProfileGrid(config, "p1", { columns: 2, rows: 2 }).moved).toBe(1);

    const merged = mergeProfile(resized, {
      id: "p1",
      name: "Imported",
      grid: { columns: 4, rows: 2 },
      pages: [{ buttons: [{ id: "a", slot: 0, title: "Key", action: { type: "hotkey", keys: "cmd+c" } }] }],
    });
    expect(merged.id).not.toBe("p1");
    expect(profileGrid(merged.config, merged.id)).toEqual({ columns: 4, rows: 2 });
    expect(allIds(merged.config).size).toBe(allIds(resized).size + 2);

    expect(swapMetaCtrlHotkey("cmd+c", "windows")).toBe("ctrl+c");
    expect(swapMetaCtrlHotkey("ctrl+c", "macos")).toBe("cmd+c");
    expect(swapMetaCtrlHotkey("cmd+ctrl+q", "windows")).toBe("win+ctrl+q");

    const cleaned = applyImportDecisions(
      {
        id: "p_in",
        name: "In",
        pages: [
          {
            buttons: [
              { id: "b1", slot: 0, title: "Safe", action: { type: "hotkey", keys: "cmd+s" } },
              { id: "b2", slot: 1, title: "Danger", action: { type: "shell", command: "rm -rf /" } },
              { id: "b3", slot: 2, title: "Pic", icon: { type: "image", path: "sd_1.png", fill: true } },
            ],
          },
        ],
      },
      {
        blockedButtonIds: new Set(["b2"]),
        imageMap: { "sd_1.png": "images/abc.png" },
        remapHotkeys: { from: "macos", to: "windows" },
      },
    );
    expect(cleaned.pages[0]?.buttons[0]?.action).toEqual({ type: "hotkey", keys: "ctrl+s" });
    expect(cleaned.pages[0]?.buttons[1]?.action).toBeUndefined();
    expect(cleaned.pages[0]?.buttons[2]?.icon).toEqual({ type: "image", path: "images/abc.png", fill: true });
  });
});
