import type { Meta, StoryObj } from "@storybook/react-vite";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select";

const KINDS = [
  { value: "app", label: "앱 열기" },
  { value: "hotkey", label: "단축키 보내기" },
  { value: "shell", label: "셸 명령" },
  { value: "page", label: "페이지 이동" },
];

const meta = {
  title: "Primitives/Select",
  component: Select,
  args: { items: KINDS, defaultValue: "app" },
  render: (args) => (
    <Select {...args}>
      <SelectTrigger className="w-56">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {KINDS.map((kind) => (
          <SelectItem key={kind.value} value={kind.value}>
            {kind.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  ),
} satisfies Meta<typeof Select>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
