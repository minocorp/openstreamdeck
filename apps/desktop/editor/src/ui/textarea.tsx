import { cn } from "cn";
import type { ComponentProps } from "react";
import { fieldClass } from "./input";

function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea data-slot="textarea" className={cn(fieldClass, "field-sizing-content min-h-16 resize-none py-1.5", className)} {...props} />;
}

export { Textarea };
