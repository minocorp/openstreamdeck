import { InfoIcon, WarningCircleIcon } from "@phosphor-icons/react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Alert, AlertAction, AlertDescription, AlertTitle } from "./alert";
import { Button } from "./button";

const meta = {
  title: "Primitives/Alert",
  component: Alert,
  decorators: [(Story) => <div className="w-[560px]"><Story /></div>],
} satisfies Meta<typeof Alert>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConfigError: Story = {
  render: () => (
    <Alert variant="destructive">
      <WarningCircleIcon weight="fill" />
      <AlertTitle>config.json을 읽을 수 없어요</AlertTitle>
      <AlertDescription>profiles[0].keys[3].at — 4행이 없어요. 마지막으로 읽은 설정으로 계속 동작해요.</AlertDescription>
      <AlertAction>
        <Button size="sm">Finder에서 보기</Button>
      </AlertAction>
    </Alert>
  ),
};

export const Permission: Story = {
  render: () => (
    <Alert>
      <InfoIcon weight="fill" />
      <AlertTitle>손쉬운 사용 권한 필요</AlertTitle>
      <AlertDescription>단축키를 보내려면 시스템 설정에서 허용해야 해요.</AlertDescription>
      <AlertAction>
        <Button size="sm">설정 열기</Button>
      </AlertAction>
    </Alert>
  ),
};
