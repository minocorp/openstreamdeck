import { AppWindowIcon, CommandIcon, LightningIcon, PlusIcon, SpeakerHighIcon } from "@phosphor-icons/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "./command";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";

const ACTIONS = [
  { group: "앱", items: [{ icon: <AppWindowIcon />, name: "Safari" }, { icon: <AppWindowIcon />, name: "Xcode" }] },
  { group: "단축어", items: [{ icon: <LightningIcon />, name: "집중 모드 켜기" }] },
  {
    group: "동작",
    items: [
      { icon: <CommandIcon />, name: "단축키 보내기" },
      { icon: <SpeakerHighIcon />, name: "볼륨 올리기" },
    ],
  },
];

function ActionPicker() {
  return (
    <Command>
      <CommandInput placeholder="동작 검색" autoFocus />
      <CommandList className="mt-1">
        <CommandEmpty>맞는 동작이 없어요</CommandEmpty>
        {ACTIONS.map(({ group, items }) => (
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
  );
}

const meta = {
  title: "Primitives/Command",
  component: Command,
} satisfies Meta<typeof Command>;

export default meta;
type Story = StoryObj<typeof meta>;

// What clicking an empty key slot opens.
export const FromEmptySlot: Story = {
  render: () => (
    <Popover defaultOpen>
      <PopoverTrigger
        aria-label="키 추가"
        className="grid size-20 place-items-center rounded-[12%] bg-key-empty text-white/30 outline-none hover:text-white/60 focus-visible:ring-2 focus-visible:ring-white data-popup-open:ring-2 data-popup-open:ring-white"
      >
        <PlusIcon className="size-5" />
      </PopoverTrigger>
      <PopoverContent side="right" className="w-72">
        <ActionPicker />
      </PopoverContent>
    </Popover>
  ),
};
