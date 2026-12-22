import { DotsThreeIcon, FolderPlusIcon } from "@phosphor-icons/react";
import { ColorSwatches } from "@/features/inspector/ColorSwatches";
import { Inspector, InspectorBody, InspectorHeader, Section } from "@/features/inspector/Inspector";
import { t } from "@/lib/i18n";
import { Button } from "@/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/ui/dropdown-menu";

export function BulkInspector(props: {
  count: number;
  sharedColor: { mixed: boolean; value: string | undefined };
  canGroup: boolean;
  onColor: (color: string | undefined) => void;
  onGroup: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  return (
    <Inspector>
      <InspectorHeader>
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold tabular-nums">{t.selectedCount(props.count)}</h2>
        <Button variant="ghost" size="sm" onClick={props.onClear}>
          {t.clear}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={t.moreActions} title={t.moreActions} />}>
            <DotsThreeIcon weight="bold" className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem destructive onClick={props.onDelete}>
              {t.deleteSelected(props.count)}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </InspectorHeader>

      <InspectorBody>
        <Section title={t.background}>
          <ColorSwatches value={props.sharedColor.value} mixed={props.sharedColor.mixed} onChange={(color) => props.onColor(color)} />
        </Section>

        {props.canGroup && (
          <Section title={t.actions.folder} separated>
            <Button className="w-full" onClick={props.onGroup}>
              <FolderPlusIcon />
              {t.groupIntoFolder}
            </Button>
          </Section>
        )}
      </InspectorBody>
    </Inspector>
  );
}
