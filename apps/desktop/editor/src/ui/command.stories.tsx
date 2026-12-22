import { AppWindowIcon, LightningIcon } from "@phosphor-icons/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const GROUPS = [
  {
    group: "앱",
    items: [
      { icon: <AppWindowIcon />, name: "Safari" },
      { icon: <AppWindowIcon />, name: "Xcode" },
    ],
  },
  {
    group: "단축어",
    items: [{ icon: <LightningIcon />, name: "집중 모드 켜기" }],
  },
];

const meta = {
  title: "Primitives/Command",
  component: Command,
} satisfies Meta<typeof Command>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PopoverPicker: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger render={<Button size="sm" />}>고르기…</PopoverTrigger>
      <PopoverContent side="bottom" align="start" className="w-64">
        <Command>
          <CommandInput placeholder="검색" autoFocus />
          <CommandList className="mt-1">
            <CommandEmpty>맞는 항목이 없어요</CommandEmpty>
            {GROUPS.map(({ group, items }) => (
              <CommandGroup key={group} heading={group}>
                {items.map((item) => (
                  <CommandItem key={item.name}>
                    {item.icon}
                    {item.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  ),
};
