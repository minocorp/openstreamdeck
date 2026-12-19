import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

const meta = {
  title: "Primitives/Tooltip",
  component: Tooltip,
  args: { defaultOpen: true },
  render: (args) => (
    <TooltipProvider delay={500}>
      <Tooltip {...args}>
        <TooltipTrigger render={<Button />}>빌드</TooltipTrigger>
        <TooltipContent>단축키 · ⌘B</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  ),
} satisfies Meta<typeof Tooltip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
