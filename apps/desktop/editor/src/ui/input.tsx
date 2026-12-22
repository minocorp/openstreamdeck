import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "cn";
import type { ComponentProps } from "react";

const fieldClass =
  "w-full min-w-0 rounded-md border border-input bg-field px-2.5 text-base text-foreground shadow-control transition-[border-color,box-shadow,background-color] duration-100 outline-none placeholder:text-faint hover:border-input-hover focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus-soft disabled:cursor-not-allowed disabled:opacity-38 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive-soft";

function Input({ className, ...props }: ComponentProps<"input">) {
  return <InputPrimitive data-slot="input" className={cn("h-7", fieldClass, className)} {...props} />;
}

export { Input, fieldClass };
