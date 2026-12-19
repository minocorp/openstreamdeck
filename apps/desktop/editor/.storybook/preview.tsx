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
          { value: "light dark", title: "System" },
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
      },
    },
  },
  initialGlobals: { scheme: "light dark" },
  decorators: [
    (Story, { globals }) => {
      document.documentElement.style.colorScheme = globals.scheme;
      return <Story />;
    },
  ],
  parameters: { layout: "centered" },
};

export default preview;
