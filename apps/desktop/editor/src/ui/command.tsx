import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { Command as CommandPrimitive } from "cmdk";
import type { ComponentProps } from "react";

function Command({ className, ...props }: ComponentProps<typeof CommandPrimitive>) {
  return <CommandPrimitive data-slot="command" className={cn("flex flex-col text-popover-foreground", className)} {...props} />;
}

function CommandInput({ className, ...props }: ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div data-slot="command-input" className="flex h-8 items-center gap-2 rounded-md bg-field px-2.5 text-faint">
      <MagnifyingGlassIcon className="size-3.5 shrink-0" />
      <CommandPrimitive.Input className={cn("h-full w-full bg-transparent text-base text-foreground outline-none placeholder:text-faint", className)} {...props} />
    </div>
  );
}

function CommandList({ className, ...props }: ComponentProps<typeof CommandPrimitive.List>) {
  return <CommandPrimitive.List data-slot="command-list" className={cn("max-h-80 scroll-py-1 overflow-x-hidden overflow-y-auto", className)} {...props} />;
}

function CommandEmpty({ className, ...props }: ComponentProps<typeof CommandPrimitive.Empty>) {
  return <CommandPrimitive.Empty data-slot="command-empty" className={cn("py-6 text-center text-muted-foreground", className)} {...props} />;
}

function CommandGroup({ className, ...props }: ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-faint",
        className,
      )}
      {...props}
    />
  );
}

function CommandItem({ className, ...props }: ComponentProps<typeof CommandPrimitive.Item>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      className={cn(
        "flex h-7 cursor-default items-center gap-2.5 rounded-md px-2 text-base outline-none select-none data-disabled:opacity-40 data-selected:bg-accent [&_svg]:shrink-0",
        className,
      )}
      {...props}
    />
  );
}



export { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList };
