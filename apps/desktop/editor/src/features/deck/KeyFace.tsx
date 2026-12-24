import { CheckIcon, XIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { FitText } from "@/features/deck/FitText";
import type { Button } from "@/generated/Button";
import type { Preview } from "@/generated/Preview";
import { imageUrl } from "@/lib/api";
import { prefersDarkGlyph } from "@/lib/contrast";
import { colorOf, faceOf } from "@/lib/face";

// The corner of every key, as KeyFace.corner in DeckUI: the one app icons have, so they fit it exactly.
export const keyCorner = "rounded-[22.37%]";

export type KeyStatus = "running" | "ok" | "failed";

// The height cap leaves the symbol its room: a title that would take more shrinks instead.
const captionClass = "max-h-[40cqh] text-[length:clamp(10px,11cqw,18px)] font-semibold";

// 4-stop silky scrim matching iOS 0.3.0 DeckUI KeyFace.coverArt
const COVER_SCRIM =
  "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.14) 38%, rgba(0,0,0,0.55) 72%, rgba(0,0,0,0.80) 100%)";

export function KeyFace({
  button,
  preview,
  previews,
  status,
  compact = false,
}: {
  button: Button;
  preview: Preview | undefined;
  previews?: Record<string, Preview>;
  status?: KeyStatus;
  compact?: boolean;
}) {
  const { title } = faceOf(button, preview);
  const color = colorOf(button, preview);
  const image = preview?.image?.id;
  const isFailed = status === "failed";
  const titled = title !== "" && !compact;
  const cover = preview?.image?.covers ?? false;
  const darkGlyph = !isFailed && !cover && prefersDarkGlyph(color);
  const folderChildren = button.folder && !image ? (button.folder.pages[0]?.buttons ?? []).slice(0, 4) : [];
  const showFolderGrid = Boolean(button.folder && !image && folderChildren.length > 0);
  const hasVisual = Boolean(image || showFolderGrid);

  const hairlineShadow = cover
    ? "shadow-[inset_0_1px_0_rgb(255_255_255/0.16),inset_0_0_0_0.75px_rgb(255_255_255/0.07)]"
    : darkGlyph
      ? "shadow-[inset_0_0_0_0.75px_rgb(0_0_0/0.08)]"
      : "shadow-[inset_0_1px_0_rgb(255_255_255/0.14),inset_0_0_0_0.75px_rgb(255_255_255/0.05)]";

  return (
    <span className="absolute inset-0 [container-type:size]">
      <span
        className={cn(
          "absolute inset-0 overflow-hidden",
          keyCorner,
          isFailed ? "bg-key-failure text-white" : "bg-key",
          !isFailed && (darkGlyph ? "text-black" : "text-white"),
        )}
        style={!isFailed && color ? { background: color } : undefined}
      >
        {image && cover && (
          <>
            <img className="pointer-events-none absolute inset-0 size-full object-cover" src={imageUrl(image)} alt="" draggable={false} />
            {titled && <span className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%]" style={{ background: COVER_SCRIM }} />}
            {isFailed ? (
              <span className="pointer-events-none absolute inset-0 bg-key-failure/90" />
            ) : (
              status && <span className="pointer-events-none absolute inset-0 bg-black/55" />
            )}
          </>
        )}

        {status ? (
          <span className="relative flex size-full flex-col items-center gap-[4cqw] px-[6cqw] py-[8cqw]">
            <span className="grid min-h-0 w-full flex-1 place-items-center">
              {status === "running" && (
                <span className="size-[28cqw] animate-spin rounded-full border-2 border-current/25 border-t-current" aria-hidden="true" />
              )}
              {status === "ok" && (
                <CheckIcon
                  weight="bold"
                  className={cn("size-[34cqw]", !color && !cover && "text-ok")}
                  aria-hidden="true"
                />
              )}
              {status === "failed" && <XIcon weight="bold" className="size-[34cqw] text-white" aria-hidden="true" />}
            </span>
            {titled && (
              <FitText text={title} lines={2} className={cn("shrink-0", captionClass)} />
            )}
          </span>
        ) : cover ? (
          titled && (
            <span className="relative flex size-full items-end justify-center px-[6cqw] pb-[8cqw]">
              <FitText text={title} lines={2} className={cn("text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.65)]", captionClass)} />
            </span>
          )
        ) : !hasVisual ? (
          <span className="relative grid size-full place-items-center p-[8cqw]">
            {title &&
              (compact ? (
                <span className="w-full truncate text-center text-[10px] leading-[1.15] font-bold">{title}</span>
              ) : (
                <FitText text={title} lines={3} className="text-[length:clamp(10px,18cqw,32px)] font-bold" />
              ))}
          </span>
        ) : (
          <span className={cn("relative flex size-full flex-col items-center gap-[4cqw]", compact ? "p-[10cqw]" : "px-[6cqw] py-[8cqw]")}>
            <span className="relative grid min-h-0 w-full flex-1 place-items-center">
              {image && (
                <img
                  className={cn("pointer-events-none absolute inset-0 m-auto size-full object-contain", titled ? "max-h-[92%] max-w-[68%]" : "max-h-[82%] max-w-[82%]")}
                  src={imageUrl(image)}
                  alt=""
                  draggable={false}
                />
              )}
              {showFolderGrid && (
                <span
                  className={cn(
                    "grid aspect-square grid-cols-2 grid-rows-2 gap-[3cqw] rounded-[22%] bg-black/32 p-[4cqw] shadow-[inset_0_0_0_0.75px_rgb(255_255_255/0.07)]",
                    titled ? "w-[48cqw]" : "w-[58cqw]",
                  )}
                >
                  {[0, 1, 2, 3].map((index) => {
                    const child = folderChildren[index];
                    if (!child) return <span key={index} className="rounded-[24%] bg-white/8" />;
                    const childPreview = previews?.[child.id];
                    const childImage = childPreview?.image;
                    const childColor = colorOf(child, childPreview);
                    return (
                      <span
                        key={child.id}
                        className="relative overflow-hidden rounded-[24%] bg-white/12"
                        style={childColor ? { background: childColor } : undefined}
                      >
                        {childImage && (
                          <img
                            className={childImage.covers ? "absolute inset-0 size-full object-cover" : "absolute inset-[14%] size-[72%] object-contain"}
                            src={imageUrl(childImage.id)}
                            alt=""
                            draggable={false}
                          />
                        )}
                      </span>
                    );
                  })}
                </span>
              )}
            </span>
            {titled && (
              <FitText text={title} lines={2} className={cn("shrink-0", captionClass)} />
            )}
          </span>
        )}

        {button.folder && !compact && (
          <svg
            className={cn(
              "pointer-events-none absolute top-[11cqw] right-[11cqw] h-[clamp(9px,9cqw,15px)] opacity-85",
              cover && "drop-shadow-[0_1px_2px_rgb(0_0_0/0.7)]",
            )}
            viewBox="0 0 10 16"
            aria-hidden="true"
          >
            <path d="M2 2l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}

        <span className={cn("pointer-events-none absolute inset-0", keyCorner, hairlineShadow)} />
      </span>
    </span>
  );
}
