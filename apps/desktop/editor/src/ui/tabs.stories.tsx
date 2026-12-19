import type { Meta, StoryObj } from "@storybook/react-vite";
import { Input } from "./input";
import { Tabs, TabsList, TabsPanel, TabsTab } from "./tabs";

const meta = {
  title: "Primitives/Tabs",
  component: Tabs,
  args: { defaultValue: "icon" },
  render: (args) => (
    <Tabs {...args} className="w-72">
      <TabsList>
        <TabsTab value="icon">아이콘</TabsTab>
        <TabsTab value="emoji">이모지</TabsTab>
        <TabsTab value="picture">그림 파일</TabsTab>
        <TabsTab value="app" disabled>
          앱 아이콘
        </TabsTab>
      </TabsList>
      <TabsPanel value="icon">
        <Input placeholder="아이콘 검색" />
      </TabsPanel>
      <TabsPanel value="emoji">
        <Input className="w-16 text-center text-lg" defaultValue="🚀" />
      </TabsPanel>
      <TabsPanel value="picture" />
    </Tabs>
  ),
} satisfies Meta<typeof Tabs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
