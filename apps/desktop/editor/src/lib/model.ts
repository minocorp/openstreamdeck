import type { Button } from "@/generated/Button";
import type { Config } from "@/generated/Config";
import type { Grid } from "@/generated/Grid";
import type { Page } from "@/generated/Page";
import type { Profile } from "@/generated/Profile";

// Columns and rows a grid can have, as Grid::SIDES in config.rs.
export const GRID_SIDES = [2, 3, 4, 5, 6, 7, 8];

export function cellCount(grid: Grid): number {
  return grid.columns * grid.rows;
}

export type Place = { profileId: string; folders: string[] };
export type Cell = { page: number; slot: number };
export type Target = ({ kind: "slot" } & Cell) | { kind: "folder"; id: string } | { kind: "parent" };
export type NewButton = Omit<Button, "id" | "slot">;

// Inside a folder the phone draws its back key in slot 0.
export function firstSlot(place: Place): number {
  return place.folders.length === 0 ? 0 : 1;
}

export function buttonAt(page: Page | undefined, slot: number): Button | undefined {
  return page?.buttons.find((button) => button.slot === slot);
}

export function profileOf(config: Config, id: string): Profile | undefined {
  return config.profiles.find((profile) => profile.id === id);
}

export function pagesAt(config: Config, place: Place): Page[] | undefined {
  let pages = profileOf(config, place.profileId)?.pages;
  for (const id of place.folders) {
    pages = pages?.flatMap((page) => page.buttons).find((button) => button.id === id)?.folder?.pages;
  }
  return pages;
}

export function findButton(config: Config, id: string): Button | undefined {
  return locateButton(config, id)?.button;
}

// Where a key lives: its profile, the folders above it, and its cell.
export function locateButton(config: Config, id: string): { place: Place; cell: Cell; button: Button } | undefined {
  const search = (pages: Page[], place: Place): { place: Place; cell: Cell; button: Button } | undefined => {
    for (const [page, { buttons }] of pages.entries()) {
      for (const button of buttons) {
        if (button.id === id) return { place, cell: { page, slot: button.slot }, button };
        const inner = button.folder && search(button.folder.pages, { ...place, folders: [...place.folders, button.id] });
        if (inner) return inner;
      }
    }
    return undefined;
  };
  for (const profile of config.profiles) {
    const found = search(profile.pages, { profileId: profile.id, folders: [] });
    if (found) return found;
  }
  return undefined;
}

export function countButtons(button: Button): number {
  return (button.folder?.pages ?? []).flatMap((page) => page.buttons).reduce((total, inner) => total + 1 + countButtons(inner), 0);
}

export function allButtons(config: Config): Button[] {
  const visit = (pages: Page[]): Button[] =>
    pages.flatMap((page) => page.buttons).flatMap((button) => [button, ...visit(button.folder?.pages ?? [])]);
  return config.profiles.flatMap((profile) => visit(profile.pages));
}

export function allIds(config: Config): Set<string> {
  return new Set([...config.profiles, ...allButtons(config)].map(({ id }) => id));
}

function newId(prefix: string, taken: Set<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const id = prefix + "_" + Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 10);
    if (!taken.has(id)) {
      taken.add(id);
      return id;
    }
  }
}

// A copy with fresh ids all the way down, so it can sit next to the original.
function cloneButton(button: Button, taken: Set<string>): Button {
  const copy: Button = { ...button, id: newId("b", taken) };
  if (button.folder) copy.folder = { pages: button.folder.pages.map((page) => ({ buttons: page.buttons.map((inner) => cloneButton(inner, taken)) })) };
  return copy;
}

function sorted(buttons: Button[]): Button[] {
  return [...buttons].sort((a, b) => a.slot - b.slot);
}

function transform(pages: Page[], visit: (button: Button) => Button | null): Page[] {
  return pages.map((page) => ({
    buttons: page.buttons.flatMap((button) => {
      const next = visit(button);
      if (next === null) return [];
      return [next.folder ? { ...next, folder: { pages: transform(next.folder.pages, visit) } } : next];
    }),
  }));
}

function mapProfiles(config: Config, update: (pages: Page[]) => Page[]): Config {
  return { ...config, profiles: config.profiles.map((profile) => ({ ...profile, pages: update(profile.pages) })) };
}

export function updateButton(config: Config, id: string, update: (button: Button) => Button): Config {
  return mapProfiles(config, (pages) => transform(pages, (button) => (button.id === id ? update(button) : button)));
}

export function updateButtons(config: Config, ids: Iterable<string>, update: (button: Button) => Button): Config {
  const set = new Set(ids);
  if (set.size === 0) return config;
  return mapProfiles(config, (pages) => transform(pages, (button) => (set.has(button.id) ? update(button) : button)));
}

export function removeButton(config: Config, id: string): Config {
  return mapProfiles(config, (pages) => transform(pages, (button) => (button.id === id ? null : button)));
}

export function removeButtons(config: Config, ids: Iterable<string>): Config {
  const set = new Set(ids);
  if (set.size === 0) return config;
  return mapProfiles(config, (pages) => transform(pages, (button) => (set.has(button.id) ? null : button)));
}

export function groupButtonsIntoFolder(config: Config, place: Place, ids: string[]): { config: Config; id: string } | null {
  const pages = pagesAt(config, place);
  if (!pages) return null;
  const set = new Set(ids);
  const picked: { page: number; button: Button }[] = [];
  pages.forEach((page, pageIndex) => {
    for (const button of sorted(page.buttons)) {
      if (set.has(button.id) && !button.folder) picked.push({ page: pageIndex, button });
    }
  });
  if (picked.length < 2) return null;
  const anchor = picked[0];
  if (!anchor) return null;
  const taken = allIds(config);
  const folderId = newId("b", taken);
  const size = cellCount(config.grid);
  let folderPages: Page[] = [{ buttons: [] }];
  for (const { button } of picked) {
    folderPages = put(folderPages, button, 1, size).pages;
  }
  const folderButton: Button = {
    id: folderId,
    slot: anchor.button.slot,
    title: "",
    folder: { pages: folderPages },
  };
  const stripped = removeButtons(config, picked.map(({ button }) => button.id));
  const next = updatePagesAt(stripped, place, (current) =>
    current.map((page, index) => (index === anchor.page ? { buttons: sorted([...page.buttons, folderButton]) } : page)),
  );
  return { config: next, id: folderId };
}

export function copyButtonToProfile(config: Config, id: string, targetProfileId: string): { config: Config; ids: string[] } | null {
  const source = findButton(config, id);
  if (!source || !profileOf(config, targetProfileId)) return null;
  return insertCopies(config, { profileId: targetProfileId, folders: [] }, [source], { page: 0, slot: 0 });
}

export function moveButtonToPage(config: Config, place: Place, id: string, targetPage: number): Config | null {
  const pages = pagesAt(config, place);
  if (!pages || !pages[targetPage]) return null;
  const fromPage = pages.findIndex((page) => page.buttons.some((button) => button.id === id));
  const button = pages[fromPage]?.buttons.find((existing) => existing.id === id);
  if (!button || fromPage === targetPage) return null;
  const first = firstSlot(place);
  const size = cellCount(config.grid);
  let free = -1;
  for (let slot = first; slot < size; slot++) {
    if (!buttonAt(pages[targetPage], slot)) {
      free = slot;
      break;
    }
  }
  if (free < 0) return null;
  return moveButton(config, place, id, { kind: "slot", page: targetPage, slot: free });
}

function mapPagesAt(pages: Page[], folders: string[], update: (pages: Page[]) => Page[]): Page[] {
  const [head, ...rest] = folders;
  if (head === undefined) return update(pages);
  return pages.map((page) => ({
    buttons: page.buttons.map((button) =>
      button.id === head && button.folder ? { ...button, folder: { pages: mapPagesAt(button.folder.pages, rest, update) } } : button,
    ),
  }));
}

function updatePagesAt(config: Config, place: Place, update: (pages: Page[]) => Page[]): Config {
  return {
    ...config,
    profiles: config.profiles.map((profile) =>
      profile.id === place.profileId ? { ...profile, pages: mapPagesAt(profile.pages, place.folders, update) } : profile,
    ),
  };
}

export function updateProfile(config: Config, id: string, update: (profile: Profile) => Profile): Config {
  return { ...config, profiles: config.profiles.map((profile) => (profile.id === id ? update(profile) : profile)) };
}

// Puts a key in the first free cell from `start` on, then anywhere, then on a new page.
function put(pages: Page[], button: Button, first: number, size: number, start: Cell = { page: 0, slot: first }): { pages: Page[]; cell: Cell } {
  const cells: Cell[] = [];
  for (let slot = Math.max(start.slot, first); slot < size; slot++) cells.push({ page: start.page, slot });
  for (const page of pages.keys()) for (let slot = first; slot < size; slot++) cells.push({ page, slot });
  const cell = cells.find(({ page, slot }) => pages[page] && !buttonAt(pages[page], slot)) ?? { page: pages.length, slot: first };
  const placed = { ...button, slot: cell.slot };
  const next = cell.page === pages.length ? [...pages, { buttons: [placed] }] : pages.map((page, index) => (index === cell.page ? { buttons: sorted([...page.buttons, placed]) } : page));
  return { pages: next, cell };
}

export function addButton(config: Config, place: Place, cell: Cell, init: NewButton): { config: Config; id: string } | null {
  const pages = pagesAt(config, place);
  const page = pages?.[cell.page];
  if (!page || cell.slot < firstSlot(place) || cell.slot >= cellCount(config.grid) || buttonAt(page, cell.slot)) return null;
  const id = newId("b", allIds(config));
  const next = updatePagesAt(config, place, (current) =>
    current.map((existing, index) => (index === cell.page ? { buttons: sorted([...existing.buttons, { id, slot: cell.slot, ...init }]) } : existing)),
  );
  return { config: next, id };
}

// Places copies of the keys at or after `start`, one after another: used by duplicate and paste.
export function insertCopies(config: Config, place: Place, buttons: Button[], start: Cell): { config: Config; ids: string[] } | null {
  if (!pagesAt(config, place) || buttons.length === 0) return null;
  const taken = allIds(config);
  const ids: string[] = [];
  const next = updatePagesAt(config, place, (pages) => {
    let from = start;
    return buttons.reduce((current, button) => {
      const copy = cloneButton(button, taken);
      ids.push(copy.id);
      const placed = put(current, copy, firstSlot(place), cellCount(config.grid), from);
      from = { page: placed.cell.page, slot: placed.cell.slot + 1 };
      return placed.pages;
    }, pages);
  });
  return { config: next, ids };
}

// The keys in the order they lie on the deck.
export function inDeckOrder(config: Config, ids: string[]): { place: Place; cell: Cell; button: Button }[] {
  return ids
    .map((id) => locateButton(config, id))
    .filter((found) => found !== undefined)
    .sort((a, b) => a.cell.page - b.cell.page || a.cell.slot - b.cell.slot);
}

export function duplicateButtons(config: Config, ids: string[]): { config: Config; ids: string[] } | null {
  const found = inDeckOrder(config, ids);
  const last = found.at(-1);
  if (!last) return null;
  return insertCopies(config, last.place, found.map(({ button }) => button), { page: last.cell.page, slot: last.cell.slot + 1 });
}

export function addPage(config: Config, place: Place): Config {
  return updatePagesAt(config, place, (pages) => [...pages, { buttons: [] }]);
}

export function removePage(config: Config, place: Place, page: number): Config | null {
  const pages = pagesAt(config, place);
  if (!pages || pages.length < 2 || (pages[page]?.buttons.length ?? 1) > 0) return null;
  return updatePagesAt(config, place, (current) => current.filter((_, index) => index !== page));
}

export function moveButton(config: Config, place: Place, id: string, target: Target): Config | null {
  const pages = pagesAt(config, place);
  const fromPage = pages?.findIndex((page) => page.buttons.some((button) => button.id === id)) ?? -1;
  const button = pages?.[fromPage]?.buttons.find((existing) => existing.id === id);
  if (!pages || !button) return null;
  switch (target.kind) {
    case "slot": {
      const into = pages[target.page];
      if (!into || target.slot < firstSlot(place) || target.slot >= cellCount(config.grid)) return null;
      if (target.page === fromPage && target.slot === button.slot) return null;
      // Dropping on another key swaps the two.
      const other = buttonAt(into, target.slot);
      return updatePagesAt(config, place, (current) =>
        current.map((page, index) => {
          if (index !== fromPage && index !== target.page) return page;
          const buttons = page.buttons.filter((existing) => existing.id !== button.id && existing.id !== other?.id);
          if (index === target.page) buttons.push({ ...button, slot: target.slot });
          if (other && index === fromPage) buttons.push({ ...other, slot: button.slot });
          return { buttons: sorted(buttons) };
        }),
      );
    }
    case "folder": {
      if (target.id === button.id) return null;
      return updateButton(removeButton(config, button.id), target.id, (folder) =>
        folder.folder ? { ...folder, folder: { pages: put(folder.folder.pages, button, 1, cellCount(config.grid)).pages } } : folder,
      );
    }
    case "parent": {
      const parent = { profileId: place.profileId, folders: place.folders.slice(0, -1) };
      const folderId = place.folders.at(-1);
      const home = folderId ? locateButton(config, folderId) : undefined;
      if (!home) return null;
      return updatePagesAt(removeButton(config, button.id), parent, (current) =>
        put(current, button, firstSlot(parent), cellCount(config.grid), { page: home.cell.page, slot: home.cell.slot + 1 }).pages,
      );
    }
  }
}

export type Direction = "left" | "right" | "up" | "down";

// The key an arrow moves to: left and right walk the keys in reading order, up and down stay near the column.
export function neighbor(pages: Page[], grid: Grid, id: string, direction: Direction): string | undefined {
  const keys = pages.flatMap((page, index) =>
    sorted(page.buttons).map((button) => ({
      id: button.id,
      row: index * grid.rows + Math.floor(button.slot / grid.columns),
      column: button.slot % grid.columns,
    })),
  );
  const at = keys.findIndex((key) => key.id === id);
  const from = keys[at];
  if (!from) return undefined;
  if (direction === "left") return keys[at - 1]?.id;
  if (direction === "right") return keys[at + 1]?.id;
  const step = direction === "up" ? -1 : 1;
  const ahead = keys.filter((key) => (key.row - from.row) * step > 0);
  ahead.sort((a, b) => Math.abs(a.row - from.row) - Math.abs(b.row - from.row) || Math.abs(a.column - from.column) - Math.abs(b.column - from.column));
  return ahead[0]?.id;
}

// Lays every page out on another grid. Keys keep their row and column; those outside it move to the first free
// cells of their page, then of the others, then onto new pages. No key is ever removed.
export function resizeGrid(config: Config, grid: Grid): { config: Config; moved: number } {
  const from = config.grid;
  const size = cellCount(grid);
  let moved = 0;
  const fit = (pages: Page[], first: number): Page[] => {
    let next: Page[] = pages.map(() => ({ buttons: [] }));
    const outside: { page: number; button: Button }[] = [];
    pages.forEach((page, index) => {
      for (const button of sorted(page.buttons)) {
        const inner = button.folder ? { ...button, folder: { pages: fit(button.folder.pages, 1) } } : button;
        const row = Math.floor(button.slot / from.columns);
        const column = button.slot % from.columns;
        if (row < grid.rows && column < grid.columns) next[index]?.buttons.push({ ...inner, slot: row * grid.columns + column });
        else outside.push({ page: index, button: inner });
      }
    });
    for (const { page, button } of outside) {
      next = put(next, button, first, size, { page, slot: first }).pages;
      moved += 1;
    }
    return next.map((page) => ({ buttons: sorted(page.buttons) }));
  };
  if (grid.columns === from.columns && grid.rows === from.rows) return { config, moved: 0 };
  return { config: { ...mapProfiles(config, (pages) => fit(pages, 0)), grid }, moved };
}

export function addProfile(config: Config, name: string): { config: Config; id: string } {
  const id = newId("p", allIds(config));
  return { config: { ...config, profiles: [...config.profiles, { id, name, pages: [{ buttons: [] }] }] }, id };
}

export function duplicateProfile(config: Config, id: string, name: string): { config: Config; id: string } | null {
  const index = config.profiles.findIndex((profile) => profile.id === id);
  const source = config.profiles[index];
  if (!source) return null;
  const taken = allIds(config);
  const copy: Profile = {
    ...source,
    id: newId("p", taken),
    name,
    auto_switch: undefined,
    pages: source.pages.map((page) => ({ buttons: page.buttons.map((button) => cloneButton(button, taken)) })),
  };
  const profiles = [...config.profiles];
  profiles.splice(index + 1, 0, copy);
  return { config: { ...config, profiles }, id: copy.id };
}

export function moveProfile(config: Config, id: string, to: number): Config | null {
  const from = config.profiles.findIndex((profile) => profile.id === id);
  const profile = config.profiles[from];
  if (!profile || to === from || to === from + 1) return null;
  const profiles = config.profiles.filter((existing) => existing.id !== id);
  profiles.splice(to > from ? to - 1 : to, 0, profile);
  return { ...config, profiles };
}

export function removeProfile(config: Config, id: string): Config | null {
  const profiles = config.profiles.filter((profile) => profile.id !== id);
  const first = profiles[0];
  if (!first) return null;
  const defaultProfileId = config.default_profile_id === id ? first.id : config.default_profile_id;
  return { ...config, default_profile_id: defaultProfileId, profiles };
}

// The key an undo or redo touched, so the editor can show it.
export function changedButton(before: Config, after: Config): string | undefined {
  const index = (config: Config) => {
    const map = new Map<string, string>();
    const visit = (pages: Page[]) => {
      for (const button of pages.flatMap((page) => page.buttons)) {
        map.set(button.id, JSON.stringify({ ...button, folder: undefined }));
        if (button.folder) visit(button.folder.pages);
      }
    };
    for (const profile of config.profiles) visit(profile.pages);
    return map;
  };
  const old = index(before);
  for (const [id, json] of index(after)) if (old.get(id) !== json) return id;
  return undefined;
}
