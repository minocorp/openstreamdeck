import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { cn } from "cn";

function SwatchGroup({ className, ...props }: RadioGroupPrimitive.Props) {
  return <RadioGroupPrimitive data-slot="swatch-group" className={cn("flex items-center justify-between gap-1", className)} {...props} />;
}

function Swatch({ color, className, style, ...props }: RadioPrimitive.Root.Props & { color: string }) {
  return (
    <RadioPrimitive.Root
      data-slot="swatch"
      style={{ ...style, background: color }}
      className={cn(
        "size-5 shrink-0 cursor-default rounded-full shadow-[inset_0_0_0_1px_rgb(255_255_255/0.16)] ring-offset-2 ring-offset-background transition-transform duration-100 outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-focus data-checked:ring-2 data-checked:ring-foreground",
        className,
      )}
      {...props}
    />
  );
}

export { Swatch, SwatchGroup };
