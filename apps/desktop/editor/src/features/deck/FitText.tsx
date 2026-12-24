import { cn } from "cn";
import { useLayoutEffect, useRef, type CSSProperties } from "react";

// Editor keys are smaller than the phone's, so text may shrink further than the phone lets it.
const MINIMUM = 6;

// Text that shrinks until it fits its lines without breaking a word; what still does not fit ends in an ellipsis.
export function FitText({ text, lines, className }: { text: string; lines: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node?.parentElement) return;
    // scrollWidth is rounded, so a word wider by a fraction of a pixel would pass and lose its last letters.
    const range = document.createRange();
    range.selectNodeContents(node);
    const tooWide = () => {
      const { width } = node.getBoundingClientRect();
      return [...range.getClientRects()].some((line) => line.width > width);
    };
    const fit = () => {
      node.style.fontSize = "";
      let size = Number.parseFloat(getComputedStyle(node).fontSize);
      while (size > MINIMUM && (tooWide() || node.scrollHeight > node.clientHeight + 1)) {
        size = Math.max(MINIMUM, size - 0.5);
        node.style.fontSize = size + "px";
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(node.parentElement);
    return () => observer.disconnect();
  }, [text, lines, className]);

  return (
    <span
      ref={ref}
      className={cn("line-clamp-(--lines) w-full min-w-0 text-center leading-[1.15] text-ellipsis [overflow-wrap:normal]", className)}
      style={{ "--lines": lines } as CSSProperties}
    >
      {text}
    </span>
  );
}
