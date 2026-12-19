import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button } from "./button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "./dialog";

const meta = {
  title: "Primitives/Dialog",
  component: Dialog,
  args: { defaultOpen: true },
  render: (args) => (
    <Dialog {...args}>
      <DialogTrigger render={<Button variant="destructive" />}>기기 삭제</DialogTrigger>
      <DialogContent>
        <DialogTitle>iPhone을 삭제할까요?</DialogTitle>
        <DialogDescription>다시 연결하려면 iPhone에서 코드를 입력해야 해요.</DialogDescription>
        <DialogFooter>
          <DialogClose render={<Button variant="ghost" />}>취소</DialogClose>
          <DialogClose render={<Button variant="destructive" />}>삭제</DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  ),
} satisfies Meta<typeof Dialog>;

export default meta;
type Story = StoryObj<typeof meta>;

// The only confirmation in the app: removing a phone can't be undone with ⌘Z.
export const RemoveDevice: Story = {};
