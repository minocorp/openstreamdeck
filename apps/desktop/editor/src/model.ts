import type { Button } from "./generated/Button";
import type { Config } from "./generated/Config";
import type { Page } from "./generated/Page";
import type { Profile } from "./generated/Profile";

export const PAGE_SIZE = 15;
export const FOLDER_PAGE_SIZE = PAGE_SIZE - 1;

export type Place = { profileId: string; folders: string[] };

export type Target =
  | { kind: "slot"; index: number }
  | { kind: "page"; page: number }
  | { kind: "folder"; id: string }
  | { kind: "parent" };

export function capacity(place: Place): number {
  return place.folders.length === 0 ? PAGE_SIZE : FOLDER_PAGE_SIZE;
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
  const search = (pages: Page[]): Button | undefined => {
    for (const button of pages.flatMap((page) => page.buttons)) {
      if (button.id === id) return button;
      const inner = button.folder && search(button.folder.pages);
      if (inner) return inner;
    }
    return undefined;
  };
  for (const profile of config.profiles) {
    const found = search(profile.pages);
    if (found) return found;
  }
  return undefined;
}

export function countButtons(button: Button): number {
  return (button.folder?.pages ?? []).flatMap((page) => page.buttons).reduce((total, inner) => total + 1 + countButtons(inner), 0);
}

export function allIds(config: Config): Set<string> {
  const ids = new Set<string>();
  const visit = (pages: Page[]) => {
    for (const button of pages.flatMap((page) => page.buttons)) {
      ids.add(button.id);
      if (button.folder) visit(button.folder.pages);
    }
  };
  for (const profile of config.profiles) {
    ids.add(profile.id);
    visit(profile.pages);
  }
  return ids;
}

export function newId(prefix: string, taken: Set<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    const id = `${prefix}_${Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 10)}`;
    if (!taken.has(id)) return id;
  }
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

export function removeButton(config: Config, id: string): Config {
  return mapProfiles(config, (pages) => transform(pages, (button) => (button.id === id ? null : button)));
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

export function updatePagesAt(config: Config, place: Place, update: (pages: Page[]) => Page[]): Config {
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

export function addButton(config: Config, place: Place, page: number): { config: Config; id: string } | null {
  const pages = pagesAt(config, place);
  if (!pages || (pages[page]?.buttons.length ?? capacity(place)) >= capacity(place)) return null;
  const id = newId("b", allIds(config));
  const next = updatePagesAt(config, place, (current) =>
    current.map((existing, index) => (index === page ? { buttons: [...existing.buttons, { id, title: "" }] } : existing)),
  );
  return { config: next, id };
}

export function addPage(config: Config, place: Place): Config {
  return updatePagesAt(config, place, (pages) => [...pages, { buttons: [] }]);
}

export function removePage(config: Config, place: Place, page: number): Config | null {
  const pages = pagesAt(config, place);
  if (!pages || pages.length < 2 || (pages[page]?.buttons.length ?? 1) > 0) return null;
  return updatePagesAt(config, place, (current) => current.filter((_, index) => index !== page));
}

function append(pages: Page[], button: Button, size: number, preferred = 0): Page[] {
  const order = [preferred, ...pages.keys()];
  const target = order.find((index) => (pages[index]?.buttons.length ?? size) < size);
  if (target === undefined) return [...pages, { buttons: [button] }];
  return pages.map((page, index) => (index === target ? { buttons: [...page.buttons, button] } : page));
}

export function moveButton(config: Config, place: Place, from: { page: number; index: number }, target: Target): Config | null {
  const pages = pagesAt(config, place);
  const button = pages?.[from.page]?.buttons[from.index];
  if (!pages || !button) return null;
  const size = capacity(place);
  switch (target.kind) {
    case "slot": {
      const buttons = [...(pages[from.page]?.buttons ?? [])];
      buttons.splice(from.index, 1);
      buttons.splice(Math.min(target.index, buttons.length), 0, button);
      return updatePagesAt(config, place, (current) => current.map((page, index) => (index === from.page ? { buttons } : page)));
    }
    case "page": {
      if (target.page === from.page || (pages[target.page]?.buttons.length ?? size) >= size) return null;
      return updatePagesAt(config, place, (current) =>
        current.map((page, index) => {
          if (index === from.page) return { buttons: page.buttons.filter((existing) => existing.id !== button.id) };
          if (index === target.page) return { buttons: [...page.buttons, button] };
          return page;
        }),
      );
    }
    case "folder": {
      if (target.id === button.id) return null;
      return updateButton(removeButton(config, button.id), target.id, (folder) =>
        folder.folder ? { ...folder, folder: { pages: append(folder.folder.pages, button, FOLDER_PAGE_SIZE) } } : folder,
      );
    }
    case "parent": {
      const parent = { profileId: place.profileId, folders: place.folders.slice(0, -1) };
      const folderId = place.folders.at(-1);
      const parentPages = pagesAt(config, parent);
      if (!folderId || !parentPages) return null;
      const home = parentPages.findIndex((page) => page.buttons.some((existing) => existing.id === folderId));
      return updatePagesAt(removeButton(config, button.id), parent, (current) => append(current, button, capacity(parent), Math.max(home, 0)));
    }
  }
}

export function addProfile(config: Config, name: string): { config: Config; id: string } {
  const id = newId("p", allIds(config));
  return { config: { ...config, profiles: [...config.profiles, { id, name, pages: [{ buttons: [] }] }] }, id };
}

export function removeProfile(config: Config, id: string): Config | null {
  const profiles = config.profiles.filter((profile) => profile.id !== id);
  const first = profiles[0];
  if (!first) return null;
  const defaultProfileId = config.default_profile_id === id ? first.id : config.default_profile_id;
  return { ...config, default_profile_id: defaultProfileId, profiles };
}
