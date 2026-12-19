import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";
import type { ComponentProps } from "react";

const fieldClass =
  "w-full min-w-0 rounded-md border border-input bg-field px-2.5 text-base text-foreground transition-colors outline-none placeholder:text-faint focus-visible:border-ring/60 focus-visible:ring-2 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-40 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/20";

function Input({ className, ...props }: ComponentProps<"input">) {
  return <InputPrimitive data-slot="input" className={cn("h-7", fieldClass, className)} {...props} />;
}

export { Input, fieldClass };
