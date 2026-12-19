import { cn } from "cn";
import type { ComponentProps } from "react";

function Kbd({ className, ...props }: ComponentProps<"kbd">) {
  return <kbd data-slot="kbd" className={cn("font-sans text-sm font-normal text-faint", className)} {...props} />;
}

export { Kbd };
