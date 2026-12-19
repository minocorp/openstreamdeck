import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import type { ComponentProps } from "react";

const alertVariants = cva(
  "group/alert grid w-full grid-cols-[1fr_auto] items-start gap-x-2.5 gap-y-0.5 rounded-lg border bg-popover px-3 py-2.5 text-base has-[>svg]:grid-cols-[auto_1fr_auto] [&>svg]:row-span-2 [&>svg]:mt-px [&>svg]:size-4",
  {
    variants: {
      variant: {
        default: "[&>svg]:text-muted-foreground",
        destructive: "[&>svg]:text-destructive",
      },
    },
    defaultVariants: { variant: "default" },
  },
);

function Alert({ className, variant, ...props }: ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return <div data-slot="alert" role="alert" className={cn(alertVariants({ variant }), className)} {...props} />;
}

function AlertTitle({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-title" className={cn("font-medium group-has-[>svg]/alert:col-start-2", className)} {...props} />;
}

function AlertDescription({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-description" className={cn("text-muted-foreground group-has-[>svg]/alert:col-start-2", className)} {...props} />;
}

function AlertAction({ className, ...props }: ComponentProps<"div">) {
  return <div data-slot="alert-action" className={cn("col-end-[-1] row-span-2 row-start-1 self-center", className)} {...props} />;
}

export { Alert, AlertAction, AlertDescription, AlertTitle };
