import { AppIcon } from "@/features/pickers/AppIcon";
import type { InstalledApp } from "@/generated/InstalledApp";
import { t } from "@/lib/i18n";
import { Button } from "@/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";

export function AppPickerPopover({
  apps,
  open,
  onOpenChange,
  onPick,
}: {
  apps: InstalledApp[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (app: InstalledApp) => void;
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={<Button size="sm" className="flex-1" />}>{t.apps}</PopoverTrigger>
      <PopoverContent side="left" align="start" className="w-64">
        <Command>
          <CommandInput placeholder={t.searchApps} autoFocus />
          <CommandList className="mt-1">
            <CommandEmpty>{t.noApps}</CommandEmpty>
            {apps.map((app) => (
              <CommandItem
                key={app.path}
                value={app.name + " " + app.bundle_id}
                onSelect={() => {
                  onOpenChange(false);
                  onPick(app);
                }}
              >
                <AppIcon path={app.path} />
                <span className="truncate">{app.name}</span>
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
