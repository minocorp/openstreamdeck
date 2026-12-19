import type { Meta, StoryObj } from "@storybook/react-vite";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "./context-menu";

const meta = {
  title: "Primitives/ContextMenu",
  component: ContextMenu,
  render: (args) => (
    <ContextMenu {...args}>
      <ContextMenuTrigger className="grid size-20 place-items-center rounded-[12%] bg-key text-sm font-semibold text-white select-none">
        우클릭
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem>
          실행<ContextMenuShortcut>⌘R</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem>
          복사<ContextMenuShortcut>⌘C</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuItem disabled>
          붙여넣기<ContextMenuShortcut>⌘V</ContextMenuShortcut>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem>
          삭제<ContextMenuShortcut>⌫</ContextMenuShortcut>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ),
} satisfies Meta<typeof ContextMenu>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnKey: Story = {};
