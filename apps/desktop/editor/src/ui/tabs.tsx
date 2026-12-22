import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "cn";

function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn("grid gap-2.5", className)} {...props} />;
}

function TabsList({ className, ...props }: TabsPrimitive.List.Props) {
  return <TabsPrimitive.List data-slot="tabs-list" className={cn("flex h-7 rounded-md bg-segment p-0.5 gap-0.5", className)} {...props} />;
}

function TabsTab({ className, ...props }: TabsPrimitive.Tab.Props) {
  return (
    <TabsPrimitive.Tab
      data-slot="tabs-tab"
      className={cn(
        "flex-1 cursor-default rounded-xs px-2 text-sm font-medium whitespace-nowrap text-muted-foreground outline-none transition-[background-color,color] duration-100 hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45 data-active:bg-segment-active data-active:text-foreground data-active:shadow-[0_1px_2px_rgb(0_0_0/0.14)] data-disabled:pointer-events-none data-disabled:opacity-38",
        className,
      )}
      {...props}
    />
  );
}

function TabsPanel({ className, ...props }: TabsPrimitive.Panel.Props) {
  return <TabsPrimitive.Panel data-slot="tabs-panel" className={cn("outline-none", className)} {...props} />;
}

export { Tabs, TabsList, TabsPanel, TabsTab };
