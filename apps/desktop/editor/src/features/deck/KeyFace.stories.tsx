import type { Meta, StoryObj } from "@storybook/react-vite";
import { KeyFace } from "./KeyFace";

const meta = {
  title: "Deck/KeyFace",
  parameters: { layout: "centered" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Gallery: Story = {
  render: () => (
    <div className="grid grid-cols-4 gap-3 rounded-deck bg-deck p-4">
      <div className="relative size-24">
        <KeyFace
          button={{ id: "1", slot: 0, title: "Mute", background_color: "#C35047", icon: { type: "emoji", value: "🔇" } }}
          preview={undefined}
          previews={{}}
        />
      </div>
      <div className="relative size-24">
        <KeyFace
          button={{ id: "2", slot: 1, title: "Build", background_color: "#2E75CB", action: { type: "shell", command: "cargo test" } }}
          preview={undefined}
          previews={{}}
          status="running"
        />
      </div>
      <div className="relative size-24">
        <KeyFace
          button={{ id: "3", slot: 2, title: "Deploy", background_color: "#22854B", action: { type: "shell", command: "make deploy" } }}
          preview={undefined}
          previews={{}}
          status="ok"
        />
      </div>
      <div className="relative size-24">
        <KeyFace
          button={{
            id: "4",
            slot: 3,
            title: "Tools",
            folder: {
              pages: [
                {
                  buttons: [
                    { id: "c1", slot: 1, title: "A", background_color: "#2E75CB" },
                    { id: "c2", slot: 2, title: "B", background_color: "#22854B" },
                    { id: "c3", slot: 3, title: "C", background_color: "#C35047" },
                  ],
                },
              ],
            },
          }}
          preview={undefined}
          previews={{}}
        />
      </div>
    </div>
  ),
};
