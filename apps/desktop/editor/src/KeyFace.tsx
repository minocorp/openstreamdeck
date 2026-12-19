import { cn } from "cn";
import { imageUrl } from "./api";
import { prefersDarkGlyph } from "./contrast";
import type { Button } from "./generated/Button";

// Mirrors KeyFace in DeckUI so the editor shows the key the phone will draw.
export function KeyFace({ button, image }: { button: Button; image: string | undefined }) {
  const titled = button.title !== "";
  return (
    <span className="absolute inset-0 [container-type:size]">
      <span
        className={cn(
          "absolute inset-0 overflow-hidden rounded-[12cqw] bg-key",
          prefersDarkGlyph(button.background_color) ? "text-black" : "text-white",
          !image && "grid place-items-center p-[8cqw]",
        )}
        style={button.background_color ? { background: button.background_color } : undefined}
      >
        {image && (
          <img
            className={cn("pointer-events-none absolute object-contain", titled ? "top-[6cqw] left-[18cqw] size-[64cqw]" : "top-[10cqw] left-[10cqw] size-[80cqw]")}
            src={imageUrl(image)}
            alt=""
            draggable={false}
          />
        )}
        {titled && (
          <span
            className={cn(
              "overflow-hidden text-center leading-[1.15] wrap-anywhere",
              image
                ? "absolute inset-x-[6cqw] bottom-[8cqw] line-clamp-2 text-[length:clamp(11px,10cqw,20px)] font-semibold"
                : "line-clamp-3 text-[length:clamp(11px,17cqw,36px)] font-bold",
            )}
          >
            {button.title}
          </span>
        )}
        {button.folder && (
          <svg className="absolute top-[8cqw] right-[8cqw] h-[clamp(10px,9cqw,18px)] opacity-85" viewBox="0 0 10 16" aria-hidden="true">
            <path d="M2 2l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    </span>
  );
}
