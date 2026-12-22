import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const buttonVariants = cva(
  "inline-flex shrink-0 cursor-default items-center justify-center gap-1.5 rounded-md font-medium whitespace-nowrap transition-[background-color,color,border-color,opacity] duration-100 outline-none select-none focus-visible:ring-2 focus-visible:ring-focus/45 disabled:pointer-events-none disabled:opacity-38 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border border-input bg-field text-foreground shadow-control hover:border-input-hover hover:bg-field-hover aria-expanded:bg-accent",
        primary: "bg-primary text-primary-foreground hover:opacity-88",
        ghost: "text-muted-foreground hover:bg-secondary hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground",
        destructive: "bg-destructive-soft text-destructive hover:bg-destructive/20",
        "destructive-ghost": "text-muted-foreground hover:bg-destructive-soft hover:text-destructive",
        link: "text-muted-foreground underline decoration-input underline-offset-3 hover:text-foreground",
      },
      size: {
        default: "h-7 px-2.5 text-base [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-6 px-2 text-sm [&_svg:not([class*='size-'])]:size-3",
        icon: "size-7 [&_svg:not([class*='size-'])]:size-4",
        "icon-sm": "size-6 [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    compoundVariants: [{ variant: "link", class: "h-auto px-0" }],
    defaultVariants: { variant: "default", size: "default" },
  },
);

function Button({ className, variant, size, ...props }: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}

export { Button, buttonVariants };
