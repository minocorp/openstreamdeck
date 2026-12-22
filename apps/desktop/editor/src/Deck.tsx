import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CaretRightIcon, PlusIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { Fragment, useState } from "react";
import { ActionPicker, type Choice, type NewKey } from "./ActionPicker";
import { describe } from "./api";
import type { Button } from "./generated/Button";
import type { Grid } from "./generated/Grid";
import type { Page } from "./generated/Page";
import type { Platform } from "./generated/Platform";
import type { Preview } from "./generated/Preview";
import { GridMenu } from "./GridMenu";
import { t } from "./i18n";
import { keyCorner, KeyFace } from "./KeyFace";
import { buttonAt, cellCount, type Cell, type Target } from "./model";
import { shortcutBadge } from "./platform";
import { summarize } from "./summary";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "./ui/context-menu";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";

type Props = {
  trail: string[];
  inFolder: boolean;
  pages: Page[];
  grid: Grid;
  previews: Record<string, Preview>;
  platform: Platform;
  selected: string | null;
  canPaste: boolean;
  onSelect: (id: string | null) => void;
  onCreate: (cell: Cell, key: NewKey) => void;
  onOpen: (id: string) => void;
  onRemove: (id: string) => void;
  onDuplicate: (id: string) => void;
  onCopy: (id: string, cut: boolean) => void;
  onPaste: () => void;
  onRun: (id: string) => void;
  onTrail: (depth: number) => void;
  onAddPage: () => void;
  onRemovePage: (page: number) => void;
  onMove: (id: string, target: Target) => void;
  onGrid: (grid: Grid) => number;
  onError: (message: string) => void;
};

const ring = "ring-2 ring-deck-foreground ring-offset-2 ring-offset-deck";
const focus = "outline-none focus-visible:ring-2 focus-visible:ring-deck-foreground/50 focus-visible:ring-offset-2 focus-visible:ring-offset-deck";
const opened = "data-popup-open:ring-2 data-popup-open:ring-deck-foreground data-popup-open:ring-offset-2 data-popup-open:ring-offset-deck";
const target = "ring-2 ring-deck-foreground/60 ring-offset-2 ring-offset-deck";
// Wide enough to use the space, small enough that one page fits the window without scrolling.
function deckWidth(grid: Grid): string {
  return `min(100%, ${Math.min(grid.columns * 152, 1040)}px, calc((100vh - 150px) * ${grid.columns} / ${grid.rows} + 40px))`;
}

export function Deck(props: Props) {
  const { pages, grid, previews, platform } = props;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragging, setDragging] = useState<Button | null>(null);
  const [menuKey, setMenuKey] = useState<Button | null>(null);

  const find = (id: string) => pages.flatMap((page) => page.buttons).find((button) => button.id === id) ?? null;

  const end = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const into = over?.data.current as Target | undefined;
    if (into) props.onMove(String(active.id), into);
  };

  return (
    <section
      data-deck=""
      className="min-h-full px-8 pb-12"
      onClick={(event) => {
        const clicked = event.target as Element;
        if (event.currentTarget.contains(clicked) && !clicked.closest("button")) props.onSelect(null);
      }}
    >
      <div className="mx-auto" style={{ width: deckWidth(grid) }}>
      <div className="flex items-center justify-between gap-4">
        <Trail trail={props.trail} onTrail={props.onTrail} />
        <GridMenu grid={grid} onChange={props.onGrid} />
      </div>
      <TooltipProvider delay={600}>
        <ContextMenu>
          <ContextMenuTrigger
            className="grid gap-6"
            onContextMenuCapture={(event) => {
              const id = (event.target as Element).closest("[data-key]")?.getAttribute("data-key");
              const found = id ? find(id) : null;
              setMenuKey(found);
              if (found) props.onSelect(found.id);
            }}
          >
            <DndContext
              sensors={sensors}
              collisionDetection={pointerWithin}
              onDragStart={({ active }) => setDragging(find(String(active.id)))}
              onDragEnd={end}
              onDragCancel={() => setDragging(null)}
            >
              {pages.map((page, index) => (
                <section key={index} className="group/page grid gap-2.5" aria-label={t.page(index + 1)}>
                  {pages.length > 1 && (
                    <div className="flex h-5 items-center gap-3 text-sm text-deck-faint tabular-nums">
                      <span>{index + 1}</span>
                      <span className="h-px flex-1 bg-deck-line" />
                      {page.buttons.length === 0 && (
                        <button
                          type="button"
                          className="rounded-sm opacity-0 outline-none group-hover/page:opacity-100 hover:text-deck-muted focus-visible:opacity-100"
                          onClick={() => props.onRemovePage(index)}
                        >
                          {t.removePage}
                        </button>
                      )}
                    </div>
                  )}
                  <div className="grid gap-2.5" style={{ gridTemplateColumns: `repeat(${grid.columns}, minmax(0, 1fr))` }}>
                    {Array.from({ length: cellCount(grid) }, (_, slot) => {
                      if (slot === 0 && props.inFolder) return <BackKey key="back" page={index} onBack={() => props.onTrail(props.trail.length - 2)} />;
                      const button = buttonAt(page, slot);
                      return button ? (
                        <KeySlot
                          key={button.id}
                          button={button}
                          cell={{ page: index, slot }}
                          preview={previews[button.id]}
                          platform={platform}
                          selected={button.id === props.selected}
                          dragging={dragging !== null}
                          onSelect={props.onSelect}
                          onOpen={props.onOpen}
                        />
                      ) : (
                        <EmptySlot key={"empty-" + slot} cell={{ page: index, slot }} platform={platform} onCreate={props.onCreate} onError={props.onError} />
                      );
                    })}
                  </div>
                </section>
              ))}
              <DragOverlay dropAnimation={null}>
                {dragging && (
                  <div className={cn("relative size-full scale-105 shadow-[0_14px_30px_rgb(0_0_0/0.45)]", keyCorner)}>
                    <KeyFace button={dragging} preview={previews[dragging.id]} />
                  </div>
                )}
              </DragOverlay>
            </DndContext>
            <button
              type="button"
              className={cn("flex h-10 items-center justify-center gap-1.5 rounded-lg border border-dashed border-deck-line text-sm text-deck-faint hover:text-deck-muted", focus)}
              onClick={props.onAddPage}
            >
              <PlusIcon className="size-3.5" />
              {t.addPage}
            </button>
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
      </div>
    </section>
  );
}

function Trail({ trail, onTrail }: { trail: string[]; onTrail: (depth: number) => void }) {
  return (
    <nav className="flex h-14 min-w-0 items-center gap-2 text-lg font-semibold">
      {trail.map((name, depth) =>
        depth === trail.length - 1 ? (
          <span key={depth} aria-current="page" className="truncate">
            {name}
          </span>
        ) : (
          <Fragment key={depth}>
            <button type="button" className="truncate text-deck-muted outline-none hover:text-deck-foreground focus-visible:text-deck-foreground" onClick={() => onTrail(depth)}>
              {name}
            </button>
            <CaretRightIcon className="size-3.5 shrink-0 text-deck-faint" aria-hidden="true" />
          </Fragment>
        ),
      )}
    </nav>
  );
}

function KeySlot(props: {
  button: Button;
  cell: Cell;
  preview: Preview | undefined;
  platform: Platform;
  selected: boolean;
  dragging: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { button, cell } = props;
  const into: Target = button.folder ? { kind: "folder", id: button.id } : { kind: "slot", ...cell };
  const drag = useDraggable({ id: button.id });
  const drop = useDroppable({ id: "cell-" + cell.page + "-" + cell.slot, data: into });
  const over = drop.isOver && !drag.isDragging;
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
        className={cn(
          "relative aspect-square touch-none transition-[scale,filter] duration-100 hover:brightness-[1.18]",
          keyCorner,
          focus,
          props.selected && ring,
          drag.isDragging && "opacity-25",
          over && (button.folder ? cn("scale-105", ring) : target),
        )}
        aria-pressed={props.selected}
        aria-label={button.title || summary || t.blankKey}
        onClick={() => props.onSelect(button.id)}
        onDoubleClick={() => button.folder && props.onOpen(button.id)}
      >
        <KeyFace button={button} preview={props.preview} />
      </TooltipTrigger>
      {summary && !props.dragging && <TooltipContent>{summary}</TooltipContent>}
    </Tooltip>
  );
}

function EmptySlot(props: { cell: Cell; platform: Platform; onCreate: (cell: Cell, key: NewKey) => void; onError: (message: string) => void }) {
  const { cell } = props;
  const drop = useDroppable({ id: "cell-" + cell.page + "-" + cell.slot, data: { kind: "slot", ...cell } satisfies Target });
  const [open, setOpen] = useState(false);
  const choose = async (choice: Choice) => {
    setOpen(false);
    try {
      const chosen = typeof choice === "function" ? await choice() : choice;
      if (chosen) props.onCreate(cell, chosen);
    } catch (failure) {
      props.onError(describe(failure));
    }
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={drop.setNodeRef}
        aria-label={t.addKey}
        className={cn(
          "relative grid aspect-square place-items-center bg-key-empty text-transparent transition-[filter] duration-100 [container-type:size] hover:brightness-[1.4] hover:text-white/45 focus-visible:text-white/45 data-popup-open:text-white/45",
          keyCorner,
          focus,
          opened,
          drop.isOver && cn(target, "text-white/45"),
        )}
      >
        <PlusIcon className="size-[22cqw]" />
      </PopoverTrigger>
      <PopoverContent side="right" align="start" className="w-72">
        <ActionPicker platform={props.platform} onChoose={(choice) => void choose(choice)} />
      </PopoverContent>
    </Popover>
  );
}

function BackKey({ page, onBack }: { page: number; onBack: () => void }) {
  const drop = useDroppable({ id: "back-" + page, data: { kind: "parent" } satisfies Target });
  return (
    <button
      type="button"
      ref={drop.setNodeRef}
      aria-label={t.back}
      className={cn(
        "relative grid aspect-square place-items-center bg-key text-white transition-[scale,filter] duration-100 [container-type:size] hover:brightness-[1.18]",
        keyCorner,
        focus,
        drop.isOver && cn("scale-105", ring),
      )}
      onClick={onBack}
    >
      <svg className="size-[34cqw]" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
