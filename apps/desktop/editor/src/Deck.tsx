import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ArrowLeftIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useState } from "react";
import type { Button } from "./generated/Button";
import type { Grid } from "./generated/Grid";
import type { Page } from "./generated/Page";
import type { Platform } from "./generated/Platform";
import type { Preview } from "./generated/Preview";
import { t } from "./i18n";
import { keyCorner, KeyFace, type KeyStatus } from "./KeyFace";
import { buttonAt, cellCount, type Cell, type Target } from "./model";
import { shortcutBadge } from "./platform";
import { summarize } from "./summary";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "./ui/context-menu";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";

type Props = {
  inFolder: boolean;
  pages: Page[];
  activePage: number;
  grid: Grid;
  previews: Record<string, Preview>;
  statuses: Record<string, KeyStatus>;
  platform: Platform;
  selectedIds: string[];
  selectedEmpty: Cell | null;
  draggingKey: boolean;
  canPaste: boolean;
  onSelect: (id: string | null, multi?: boolean) => void;
  onSelectEmpty: (cell: Cell) => void;
  onPageChange: (page: number) => void;
  onOpen: (id: string) => void;
  onBack: () => void;
  onRemove: (id: string) => void;
  onDuplicate: (id: string) => void;
  onCopy: (id: string, cut: boolean) => void;
  onPaste: () => void;
  onRun: (id: string) => void;
  onAddPage: () => void;
  onRemovePage: (page: number) => void;
};

const selectedRing = "ring-2 ring-focus ring-offset-2 ring-offset-deck";
const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-focus/70 focus-visible:ring-offset-2 focus-visible:ring-offset-deck";
const dropTargetRing = "ring-2 ring-deck-foreground/75 ring-offset-2 ring-offset-deck";

// Fits comfortably inside the canvas column at every window size (including 860px narrow or full-width collapsed panels).
function padWidth(grid: Grid): string {
  return `min(100%, ${Math.min(grid.columns * 130 + 32, 820)}px, calc((100vh - 180px) * ${grid.columns} / ${grid.rows} + 32px))`;
}

// Mirrors iOS 0.3.0 DeckGridMetrics.spacing: tightens subtly for dense grids.
function gridGap(grid: Grid): string {
  const dense = Math.max(grid.columns, grid.rows);
  if (dense >= 7) return "gap-2";
  if (dense >= 6) return "gap-2.5";
  return "gap-3";
}

export function Deck(props: Props) {
  const { pages, grid, previews, statuses, platform, selectedIds, selectedEmpty, draggingKey } = props;
  const [menuKey, setMenuKey] = useState<Button | null>(null);

  const safePage = Math.min(props.activePage, Math.max(0, pages.length - 1));
  const page = pages[safePage] ?? { buttons: [] };
  const selectedSet = new Set(selectedIds);

  const find = (id: string) => pages.flatMap((current) => current.buttons).find((button) => button.id === id) ?? null;

  return (
    <section
      data-deck=""
      className="flex min-h-full w-full flex-col items-center justify-center px-5 pb-6 @[540px]/canvas:px-8"
      onClick={(event) => {
        const clicked = event.target as Element;
        if (event.currentTarget.contains(clicked) && !clicked.closest("button")) props.onSelect(null);
      }}
    >
      <TooltipProvider delay={600}>
        <ContextMenu>
          <ContextMenuTrigger
            className="flex w-full flex-col items-center gap-4"
            onContextMenuCapture={(event) => {
              const id = (event.target as Element).closest("[data-key]")?.getAttribute("data-key");
              const found = id ? find(id) : null;
              setMenuKey(found);
              if (found && !selectedSet.has(found.id)) props.onSelect(found.id);
            }}
          >
            {/* Pure-Black OLED Hardware Deck Pad */}
            <div
              className="w-full rounded-deck bg-deck p-4 text-deck-foreground shadow-deck [color-scheme:dark]"
              style={{ width: padWidth(grid) }}
              aria-label={t.page(safePage + 1)}
            >
              <div className={cn("grid", gridGap(grid))} style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))` }}>
                {Array.from({ length: cellCount(grid) }, (_, slot) => {
                  if (slot === 0 && props.inFolder) {
                    return <BackKey key="back" page={safePage} onBack={props.onBack} />;
                  }
                  const button = buttonAt(page, slot);
                  return button ? (
                    <KeySlot
                      key={button.id}
                      button={button}
                      cell={{ page: safePage, slot }}
                      preview={previews[button.id]}
                      previews={previews}
                      status={statuses[button.id]}
                      platform={platform}
                      selected={selectedSet.has(button.id)}
                      dragging={draggingKey}
                      onSelect={props.onSelect}
                      onOpen={props.onOpen}
                    />
                  ) : (
                    <EmptySlot
                      key={"empty-" + safePage + "-" + slot}
                      cell={{ page: safePage, slot }}
                      selected={selectedEmpty?.page === safePage && selectedEmpty?.slot === slot}
                      onSelect={props.onSelectEmpty}
                    />
                  );
                })}
              </div>
            </div>

            {/* Scalable Anchored Page Strip (scrolls cleanly at 10+ pages, "+" pinned right) */}
            <div
              className="inline-flex max-w-[min(100%,360px)] items-center gap-0.5 rounded-full border bg-toolbar/90 p-1 shadow-control select-none"
              role="tablist"
              aria-label={t.page(safePage + 1)}
            >
              <div className="flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {pages.map((currentPage, index) => (
                  <PagePill
                    key={index}
                    index={index}
                    active={index === safePage}
                    canRemove={pages.length > 1 && currentPage.buttons.length === 0}
                    draggingKey={draggingKey}
                    onSelect={() => props.onPageChange(index)}
                    onRemove={() => props.onRemovePage(index)}
                  />
                ))}
              </div>
              <button
                type="button"
                aria-label={t.addPage}
                title={t.addPage}
                className="grid size-6 shrink-0 cursor-default place-items-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
                onClick={props.onAddPage}
              >
                <PlusIcon className="size-3.5" />
              </button>
            </div>
          </ContextMenuTrigger>

          <ContextMenuContent>
            {menuKey ? (
              <>
                {menuKey.folder ? (
                  <ContextMenuItem onClick={() => props.onOpen(menuKey.id)}>
                    {t.openFolder}
                    <ContextMenuShortcut>{shortcutBadge(platform, "open")}</ContextMenuShortcut>
                  </ContextMenuItem>
                ) : (
                  menuKey.action && (
                    <ContextMenuItem onClick={() => props.onRun(menuKey.id)}>
                      {t.run}
                      <ContextMenuShortcut>{shortcutBadge(platform, "run")}</ContextMenuShortcut>
                    </ContextMenuItem>
                  )
                )}
                <ContextMenuSeparator />
                <ContextMenuItem onClick={() => props.onCopy(menuKey.id, true)}>
                  {t.cut}
                  <ContextMenuShortcut>{shortcutBadge(platform, "cut")}</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem onClick={() => props.onCopy(menuKey.id, false)}>
                  {t.copy}
                  <ContextMenuShortcut>{shortcutBadge(platform, "copy")}</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem onClick={() => props.onDuplicate(menuKey.id)}>
                  {t.duplicate}
                  <ContextMenuShortcut>{shortcutBadge(platform, "duplicate")}</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onClick={() => props.onRemove(menuKey.id)}>
                  {t.deleteKey}
                  <ContextMenuShortcut>{shortcutBadge(platform, "delete")}</ContextMenuShortcut>
                </ContextMenuItem>
              </>
            ) : (
              <>
                <ContextMenuItem disabled={!props.canPaste} onClick={props.onPaste}>
                  {t.paste}
                  <ContextMenuShortcut>{shortcutBadge(platform, "paste")}</ContextMenuShortcut>
                </ContextMenuItem>
                <ContextMenuItem onClick={props.onAddPage}>{t.addPage}</ContextMenuItem>
              </>
            )}
          </ContextMenuContent>
        </ContextMenu>
      </TooltipProvider>
    </section>
  );
}

function PagePill(props: {
  index: number;
  active: boolean;
  canRemove: boolean;
  draggingKey: boolean;
  onSelect: () => void;
  onRemove: () => void;
}) {
  const drop = useDroppable({
    id: "drop-page:" + props.index,
    data: { dropKind: "page", page: props.index },
  });
  const over = drop.isOver && props.draggingKey && !props.active;

  return (
    <div ref={drop.setNodeRef} className="flex shrink-0 items-center">
      <button
        type="button"
        role="tab"
        aria-selected={props.active}
        aria-label={t.page(props.index + 1)}
        className={cn(
          "flex h-6 min-w-6 cursor-default items-center justify-center gap-1 rounded-full px-2.5 text-xs font-medium tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus/45",
          props.active ? "bg-accent text-foreground shadow-control" : "text-muted-foreground hover:bg-secondary hover:text-foreground",
          over && "bg-focus-soft text-focus ring-1 ring-focus/60",
        )}
        onClick={props.onSelect}
      >
        <span>{props.index + 1}</span>
        {props.active && props.canRemove && (
          <span
            role="button"
            tabIndex={0}
            aria-label={t.removePage}
            title={t.removePage}
            className="-mr-1 grid size-3.5 place-items-center rounded-full text-faint hover:bg-secondary hover:text-foreground"
            onClick={(event) => {
              event.stopPropagation();
              props.onRemove();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                props.onRemove();
              }
            }}
          >
            <XIcon className="size-2.5" />
          </span>
        )}
      </button>
    </div>
  );
}

function KeySlot(props: {
  button: Button;
  cell: Cell;
  preview: Preview | undefined;
  previews: Record<string, Preview>;
  status: KeyStatus | undefined;
  platform: Platform;
  selected: boolean;
  dragging: boolean;
  onSelect: (id: string, multi?: boolean) => void;
  onOpen: (id: string) => void;
}) {
  const { button, cell } = props;
  const into: Target = button.folder ? { kind: "folder", id: button.id } : { kind: "slot", ...cell };
  const drag = useDraggable({
    id: "drag-key:" + button.id,
    data: { dragKind: "key", buttonId: button.id, button },
  });
  const drop = useDroppable({
    id: "drop-cell:" + cell.page + ":" + cell.slot,
    data: { dropKind: "deck", target: into },
  });
  const over = drop.isOver && !drag.isDragging && props.dragging;
  const summary = summarize(button, props.platform);

  return (
    <Tooltip>
      <TooltipTrigger
        {...drag.attributes}
        {...drag.listeners}
        render={<button type="button" />}
        ref={(node: HTMLButtonElement | null) => {
          drag.setNodeRef(node);
          drop.setNodeRef(node);
        }}
        data-key={button.id}
        data-slot-cell={`${cell.page}:${cell.slot}`}
        className={cn(
          "relative aspect-square touch-none transition-[transform,filter] duration-100 hover:brightness-[1.12] active:scale-[0.95]",
          keyCorner,
          focusRing,
          props.selected && selectedRing,
          drag.isDragging && "opacity-25",
          over && (button.folder ? cn("scale-105", selectedRing) : dropTargetRing),
        )}
        aria-pressed={props.selected}
        aria-label={button.title || summary || t.blankKey}
        onClick={(event) => props.onSelect(button.id, event.shiftKey || event.metaKey || event.ctrlKey)}
        onDoubleClick={() => button.folder && props.onOpen(button.id)}
      >
        <KeyFace button={button} preview={props.preview} previews={props.previews} status={props.status} />
      </TooltipTrigger>
      {summary && !props.dragging && <TooltipContent>{summary}</TooltipContent>}
    </Tooltip>
  );
}

// Selecting an empty slot highlights it and opens the inline ActionPicker in the right Inspector (zero floating popover covering the deck).
function EmptySlot(props: { cell: Cell; selected: boolean; onSelect: (cell: Cell) => void }) {
  const { cell } = props;
  const drop = useDroppable({
    id: "drop-cell:" + cell.page + ":" + cell.slot,
    data: { dropKind: "deck", target: { kind: "slot", ...cell } satisfies Target },
  });

  return (
    <button
      type="button"
      ref={drop.setNodeRef}
      data-slot-cell={`${cell.page}:${cell.slot}`}
      data-empty-slot=""
      aria-label={t.addKey}
      aria-pressed={props.selected}
      className={cn(
        "relative aspect-square bg-key-empty text-transparent shadow-[inset_0_0_0_0.75px_var(--key-empty-border)] transition-colors duration-100 hover:bg-key-empty-hover hover:text-white/45 focus-visible:text-white/45",
        keyCorner,
        focusRing,
        props.selected && cn(selectedRing, "bg-key-empty-hover text-white/60"),
        drop.isOver && cn(dropTargetRing, "bg-key-empty-hover text-white/45"),
      )}
      onClick={() => props.onSelect(cell)}
    >
      <span className="absolute inset-0 grid place-items-center [container-type:size]">
        <PlusIcon className="size-[20cqw]" />
      </span>
    </button>
  );
}

// Mirrors iOS 0.3.0 BackKey (role: .navigation): darker #171717 surface, crisp hairline, arrow + caption.
function BackKey({ page, onBack }: { page: number; onBack: () => void }) {
  const drop = useDroppable({
    id: "drop-back:" + page,
    data: { dropKind: "deck", target: { kind: "parent" } satisfies Target },
  });
  return (
    <button
      type="button"
      ref={drop.setNodeRef}
      aria-label={t.back}
      className={cn(
        "relative aspect-square bg-key-nav text-white/85 shadow-[inset_0_1px_0_rgb(255_255_255/0.18),inset_0_0_0_0.75px_rgb(255_255_255/0.08)] transition-[transform,filter] duration-100 hover:brightness-[1.18] active:scale-[0.95]",
        keyCorner,
        focusRing,
        drop.isOver && cn("scale-105", selectedRing),
      )}
      onClick={onBack}
    >
      <span className="absolute inset-0 [container-type:size]">
        <span className="flex size-full flex-col items-center gap-[4cqw] px-[6cqw] py-[8cqw]">
          <span className="grid min-h-0 w-full flex-1 place-items-center">
            <ArrowLeftIcon weight="bold" className="size-[32cqw] text-white/88" aria-hidden="true" />
          </span>
          <span className="shrink-0 text-center text-[length:clamp(10px,11cqw,18px)] leading-[1.15] font-semibold text-white/82">
            {t.back}
          </span>
        </span>
      </span>
    </button>
  );
}
