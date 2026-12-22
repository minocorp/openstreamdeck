import type { Preview } from "@storybook/react-vite";
import { useEffect } from "react";
import "../src/ui/theme.css";

function ThemeDecorator({ scheme, children }: { scheme: unknown; children: React.ReactNode }) {
  useEffect(() => {
    if (scheme === "light" || scheme === "dark") {
      document.documentElement.dataset.theme = scheme;
    } else {
      delete document.documentElement.dataset.theme;
    }
  }, [scheme]);
  return <>{children}</>;
}

const preview: Preview = {
  globalTypes: {
    scheme: {
      description: "Appearance",
      toolbar: {
        icon: "mirror",
        dynamicTitle: true,
        items: [
          { value: "system", title: "System" },
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
      },
    },
  },
  initialGlobals: { scheme: "system" },
  decorators: [
    (Story, { globals }) => (
      <ThemeDecorator scheme={globals.scheme}>
        <Story />
      </ThemeDecorator>
    ),
  ],
  parameters: { layout: "centered" },
};

export default preview;
