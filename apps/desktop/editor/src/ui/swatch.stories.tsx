import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { keyCorner } from "@/features/deck/KeyFace";
import { PALETTE } from "@/lib/palette";
import { Swatch, SwatchGroup } from "./swatch";

function KeyColor() {
  const [color, setColor] = useState("");
  return (
    <div className="grid justify-items-start gap-4">
      <div
        className={`grid size-20 place-items-center text-xl font-semibold text-white ${keyCorner}`}
        style={{ background: color || "var(--key)" }}
      >
        Aa
      </div>
      <SwatchGroup value={color} onValueChange={(value) => setColor(value as string)} aria-label="키 색">
        <Swatch value="" color="var(--key)" aria-label="기본" />
        {PALETTE.map((swatch) => (
          <Swatch key={swatch.hex} value={swatch.hex} color={swatch.hex} aria-label={swatch.ko} />
        ))}
      </SwatchGroup>
    </div>
  );
}

const meta = {
  title: "Primitives/Swatch",
  component: SwatchGroup,
  render: () => <KeyColor />,
} satisfies Meta<typeof SwatchGroup>;

export default meta;
type Story = StoryObj<typeof meta>;

export const KeyColors: Story = {};
