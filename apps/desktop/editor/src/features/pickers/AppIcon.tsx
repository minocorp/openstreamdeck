import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import { fetchAppIcon } from "@/lib/apps";

// The OS icon of an app or file, fetched once it scrolls into view.
export function AppIcon({ path, className }: { path: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    setSrc(null);
    const node = ref.current;
    if (!node || !path) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      void fetchAppIcon(path).then((url) => live && setSrc(url));
    });
    observer.observe(node);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [path]);

  return (
    <span ref={ref} aria-hidden="true" className={cn("inline-block size-4 shrink-0", className)}>
      {src && <img src={src} alt="" className="size-full" draggable={false} />}
    </span>
  );
}
