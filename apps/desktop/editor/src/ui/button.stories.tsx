import { PlayIcon, PlusIcon } from "@phosphor-icons/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";

const meta = {
  title: "Primitives/Button",
  component: Button,
  args: { children: "실행", variant: "default", size: "default", disabled: false },
  argTypes: {
    variant: { control: "inline-radio", options: ["default", "primary", "ghost", "destructive", "destructive-ghost", "link"] },
    size: { control: "inline-radio", options: ["default", "sm", "icon", "icon-sm"] },
  },
} satisfies Meta<typeof Button>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {};

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary">완료</Button>
      <Button>
        <PlayIcon weight="fill" />
        실행
      </Button>
      <Button variant="ghost">취소</Button>
      <Button variant="destructive">기기 삭제</Button>
      <Button variant="destructive-ghost">해제</Button>
      <Button variant="link">Finder에서 보기</Button>
    </div>
  ),
};

export const Sizes: Story = {
  render: () => (
    <div className="flex items-center gap-2">
      <Button>기본</Button>
      <Button size="sm">작게</Button>
      <Button size="icon" variant="ghost" aria-label="추가">
        <PlusIcon />
      </Button>
      <Button size="icon-sm" variant="ghost" aria-label="추가">
        <PlusIcon />
      </Button>
    </div>
  ),
};
