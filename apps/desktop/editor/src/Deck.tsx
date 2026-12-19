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
  type DragStartEvent,
} from "@dnd-kit/core";
import { useState } from "react";
import type { Button } from "./generated/Button";
import type { Page } from "./generated/Page";
import { t } from "./i18n";
import { KeyFace } from "./KeyFace";
import { PAGE_SIZE, type Target } from "./model";

type Props = {
  trail: string[];
  inFolder: boolean;
  pages: Page[];
  page: number;
  previews: Record<string, string>;
  selected: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onOpen: (id: string) => void;
  onTrail: (depth: number) => void;
  onPage: (page: number) => void;
  onAddPage: () => void;
  onRemovePage: () => void;
  onMove: (from: { page: number; index: number }, target: Target) => void;
};

export function Deck(props: Props) {
  const { trail, inFolder, pages, page, previews, selected } = props;
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragging, setDragging] = useState<Button | null>(null);
  const buttons = pages[page]?.buttons ?? [];
  const slots = PAGE_SIZE - (inFolder ? 1 : 0);

  const start = ({ active }: DragStartEvent) => setDragging(buttons.find((button) => button.id === active.id) ?? null);
  const end = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const index = buttons.findIndex((button) => button.id === active.id);
    const target = over?.data.current as Target | undefined;
    if (index < 0 || !target || (target.kind === "slot" && target.index === index)) return;
    props.onMove({ page, index }, target);
  };

  return (
    <section className="deck-area">
      <nav className="trail">
        {trail.map((name, depth) =>
          depth === trail.length - 1 ? (
            <span key={depth} aria-current="page">
              {name}
            </span>
          ) : (
            <span key={depth}>
              <button type="button" className="link" onClick={() => props.onTrail(depth)}>
                {name}
              </button>
              <span className="separator" aria-hidden="true">
                ›
              </span>
            </span>
          ),
        )}
      </nav>
      <DndContext sensors={sensors} collisionDetection={pointerWithin} onDragStart={start} onDragEnd={end} onDragCancel={() => setDragging(null)}>
        <div className="deck">
          {inFolder && <BackKey onBack={() => props.onTrail(trail.length - 2)} />}
          {Array.from({ length: slots }, (_, index) => {
            const button = buttons[index];
            return button ? (
              <KeySlot
                key={button.id}
                button={button}
                index={index}
                image={previews[button.id]}
                selected={button.id === selected}
                onSelect={props.onSelect}
                onOpen={props.onOpen}
              />
            ) : (
              <EmptySlot key={`empty-${index}`} index={index} onAdd={props.onAdd} />
            );
          })}
        </div>
        <div className="pager">
          {pages.length > 1 &&
            pages.map((_, index) => <PageDot key={index} index={index} current={index === page} onPage={props.onPage} />)}
          <button type="button" className="link" onClick={props.onAddPage}>
            {t.addPage}
          </button>
          {pages.length > 1 && buttons.length === 0 && (
            <button type="button" className="link" onClick={props.onRemovePage}>
              {t.removePage}
            </button>
          )}
        </div>
        <DragOverlay className="drag-overlay" dropAnimation={null}>{dragging && <KeyFace button={dragging} image={previews[dragging.id]} />}</DragOverlay>
      </DndContext>
    </section>
  );
}

function KeySlot(props: {
  button: Button;
  index: number;
  image: string | undefined;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const { button, index } = props;
  const target: Target = button.folder ? { kind: "folder", id: button.id } : { kind: "slot", index };
  const drag = useDraggable({ id: button.id });
  const drop = useDroppable({ id: `slot-${index}`, data: target });
  const classes = ["key", props.selected && "selected", drag.isDragging && "lifted", drop.isOver && !drag.isDragging && `over-${target.kind}`];
  return (
    <button
      {...drag.attributes}
      {...drag.listeners}
      type="button"
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      className={classes.filter(Boolean).join(" ")}
      aria-pressed={props.selected}
      aria-label={button.title || t.actions[button.folder ? "folder" : (button.action?.type ?? "none")]}
      onClick={() => props.onSelect(button.id)}
      onDoubleClick={() => button.folder && props.onOpen(button.id)}
    >
      <KeyFace button={button} image={props.image} />
    </button>
  );
}

function EmptySlot({ index, onAdd }: { index: number; onAdd: () => void }) {
  const drop = useDroppable({ id: `slot-${index}`, data: { kind: "slot", index } satisfies Target });
  return (
    <button type="button" ref={drop.setNodeRef} className={`key empty${drop.isOver ? " over-slot" : ""}`} aria-label={t.addKey} onClick={onAdd}>
      <span className="face-box">
        <span className="face">
          <svg className="plus" viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </span>
      </span>
    </button>
  );
}

function BackKey({ onBack }: { onBack: () => void }) {
  const drop = useDroppable({ id: "back", data: { kind: "parent" } satisfies Target });
  return (
    <button type="button" ref={drop.setNodeRef} className={`key back${drop.isOver ? " over-folder" : ""}`} aria-label={t.back} onClick={onBack}>
      <span className="face-box">
        <span className="face">
          <svg className="back-arrow" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 4l-8 8 8 8" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </span>
    </button>
  );
}

function PageDot({ index, current, onPage }: { index: number; current: boolean; onPage: (page: number) => void }) {
  const drop = useDroppable({ id: `page-${index}`, data: { kind: "page", page: index } satisfies Target });
  return (
    <button
      type="button"
      ref={drop.setNodeRef}
      className={`dot${current ? " current" : ""}${drop.isOver ? " over" : ""}`}
      aria-label={t.page(index + 1)}
      aria-current={current ? "page" : undefined}
      onClick={() => onPage(index)}
    />
  );
}
