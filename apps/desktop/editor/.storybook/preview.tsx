import type { Preview } from "@storybook/react-vite";
import "../src/ui/theme.css";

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
    (Story, { globals }) => {
      if (globals.scheme === "light" || globals.scheme === "dark") {
        document.documentElement.dataset.theme = globals.scheme;
      } else {
        delete document.documentElement.dataset.theme;
      }
      return <Story />;
    },
  ],
  parameters: { layout: "centered" },
};

export default preview;
