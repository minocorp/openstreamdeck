import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input } from "./input";

const meta = {
  title: "Primitives/Input",
  component: Input,
  args: { placeholder: "이름", className: "w-64" },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};
export const Filled: Story = { args: { defaultValue: "Safari" } };
export const Invalid: Story = { args: { defaultValue: "/Applications/없는앱.app", "aria-invalid": true } };
export const Disabled: Story = { args: { defaultValue: "Safari", disabled: true } };
