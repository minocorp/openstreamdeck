import { cn } from "cn";
import { useId } from "react";

const ORIGINS = [188, 416, 644];

// Mirrors DeckIconMark in iOS 0.3.0 DeckUI: 3x3 tactile grid with official #1E6EF4 center tile.
export function DeckMark({ className }: { className?: string }) {
  const gradientId = useId();
  return (
    <svg
      viewBox="0 0 1024 1024"
      aria-hidden="true"
      className={cn("size-5 shrink-0 rounded-[22.37%] shadow-[inset_0_0_0_0.75px_rgb(255_255_255/0.12)]", className)}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#212121" />
          <stop offset="100%" stopColor="#161616" />
        </linearGradient>
      </defs>
      <rect width="1024" height="1024" rx="229" fill={`url(#${gradientId})`} />
      {ORIGINS.map((y, row) =>
        ORIGINS.map((x, col) => (
          <rect
            key={`${row}-${col}`}
            x={x}
            y={y}
            width="192"
            height="192"
            rx="44"
            fill={row === 1 && col === 1 ? "#1E6EF4" : "rgba(255,255,255,0.18)"}
          />
        )),
      )}
    </svg>
  );
}
