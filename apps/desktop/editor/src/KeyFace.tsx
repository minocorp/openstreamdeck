import { cn } from "cn";
import { imageUrl } from "./api";
import { prefersDarkGlyph } from "./contrast";
import type { Button } from "./generated/Button";

// The corner of every key, as KeyFace.corner in DeckUI: the one app icons have, so they fit it exactly.
export const keyCorner = "rounded-[22.37%]";

// App icons and pictures set to fill cover the whole key; other images sit on it as icons.
export function covers(button: Button): boolean {
  return button.icon?.type === "app_icon" || (button.icon?.type === "image" && button.icon.fill === true);
}

// Mirrors KeyFace in DeckUI so the editor shows the key the phone will draw.
export function KeyFace({ button, image }: { button: Button; image: string | undefined }) {
  const titled = button.title !== "";
  const cover = image !== undefined && covers(button);
  return (
    <span className="absolute inset-0 [container-type:size]">
      <span
        className={cn(
          "absolute inset-0 overflow-hidden bg-key",
          keyCorner,
          cover || !prefersDarkGlyph(button.background_color) ? "text-white" : "text-black",
          !image && "grid place-items-center p-[8cqw]",
        )}
        style={button.background_color ? { background: button.background_color } : undefined}
      >
        {image && (
          <img
            className={cn(
              "pointer-events-none absolute",
              cover ? "inset-0 size-full object-cover" : "object-contain",
              !cover && (titled ? "top-[6cqw] left-[18cqw] size-[64cqw]" : "top-[10cqw] left-[10cqw] size-[80cqw]"),
            )}
            src={imageUrl(image)}
            alt=""
            draggable={false}
          />
        )}
        {cover && titled && <span className="absolute inset-x-0 bottom-0 h-[55%] bg-linear-to-t from-black/60 to-transparent" />}
        {titled && (
          <span
            className={cn(
              "overflow-hidden text-center leading-[1.15] wrap-anywhere",
              image
                ? "absolute inset-x-[9cqw] bottom-[9cqw] line-clamp-2 text-[length:clamp(11px,10cqw,20px)] font-semibold"
                : "line-clamp-3 text-[length:clamp(11px,17cqw,36px)] font-bold",
            )}
          >
            {button.title}
          </span>
        )}
        {button.folder && (
          <svg
            className={cn("absolute top-[11cqw] right-[11cqw] h-[clamp(10px,9cqw,18px)] opacity-85", cover && "drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]")}
            viewBox="0 0 10 16"
            aria-hidden="true"
          >
            <path d="M2 2l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    </span>
  );
}
