import {
  closestCenter,
  pointerWithin,
  type Announcements,
  type CollisionDetection,
  type Data,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { t } from "@/lib/i18n";

// What is dragged and where it lands carry the words a screen reader says for them.
export type Draggable = { name: string } & ({ dragKind: "profile"; profileId: string; index: number } | { dragKind: "key"; buttonId: string });

function accepts(dragged: Data | undefined, target: Data | undefined): boolean {
  return dragged?.dragKind !== "profile" || target?.dropKind === "profile";
}

// A pointer drops on what is under it; the keyboard has no pointer, so the nearest target takes the key.
export const collide: CollisionDetection = (args) => {
  const droppableContainers = args.droppableContainers.filter((target) => accepts(args.active.data.current, target.data.current));
  return (args.pointerCoordinates ? pointerWithin : closestCenter)({ ...args, droppableContainers });
};

type Point = { x: number; y: number };
type Box = { left: number; top: number; width: number; height: number };

function center({ left, top, width, height }: Box): Point {
  return { x: left + width / 2, y: top + height / 2 };
}

// The closest point an arrow leads to, preferring what is straight ahead.
export function ahead(from: Point, points: Point[], arrow: string): Point | undefined {
  const [axis, other, sign] =
    arrow === "ArrowLeft" || arrow === "ArrowRight"
      ? (["x", "y", arrow === "ArrowRight" ? 1 : -1] as const)
      : (["y", "x", arrow === "ArrowDown" ? 1 : -1] as const);
  const reach = (point: Point) => (point[axis] - from[axis]) * sign + Math.abs(point[other] - from[other]) * 3;
  return points.filter((point) => (point[axis] - from[axis]) * sign > 1).sort((a, b) => reach(a) - reach(b))[0];
}

export const toNextTarget: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
  if (!event.code.startsWith("Arrow")) return undefined;
  event.preventDefault();
  const { active, collisionRect, droppableContainers, droppableRects, over } = context;
  if (!collisionRect) return currentCoordinates;
  // The preview is not the size of a key, so arrows lead on from the target it is over, not from its own middle.
  const held = center(collisionRect);
  const under = over && droppableRects.get(over.id);
  const from = under ? center(under) : held;
  const targets = droppableContainers
    .getEnabled()
    .filter((target) => accepts(active?.data.current, target.data.current))
    .flatMap((target) => {
      const rect = droppableRects.get(target.id);
      return rect ? [center(rect)] : [];
    });
  const to = ahead(from, targets, event.code);
  return to ? { x: currentCoordinates.x + to.x - held.x, y: currentCoordinates.y + to.y - held.y } : currentCoordinates;
};

const name = (data: Data | undefined): string => (data?.name as string | undefined) ?? "";
const place = (data: Data | undefined): string => (data?.label as string | undefined) ?? "";

export const accessibility: { announcements: Announcements; screenReaderInstructions: { draggable: string } } = {
  screenReaderInstructions: { draggable: t.dragInstructions },
  announcements: {
    onDragStart: ({ active }) => t.pickedUp(name(active.data.current)),
    onDragOver: ({ active, over }) => (over ? t.movedOver(name(active.data.current), place(over.data.current)) : undefined),
    onDragEnd: ({ active, over }) =>
      over ? t.dropped(name(active.data.current), place(over.data.current)) : t.putBack(name(active.data.current)),
    onDragCancel: ({ active }) => t.putBack(name(active.data.current)),
  },
};
