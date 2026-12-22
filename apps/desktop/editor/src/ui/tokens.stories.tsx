import type { Meta, StoryObj } from "@storybook/react-vite";
import type { ReactNode } from "react";
import { PALETTE } from "@/lib/palette";

const SURFACES = ["shell", "canvas", "background", "dock", "field", "secondary", "accent", "popover", "code", "border", "input"];
const INKS = ["faint", "muted-foreground", "foreground", "primary", "focus", "destructive", "ok", "warn"];
const DECK = ["deck", "key", "key-nav", "key-empty", "key-failure"];

function Chip({ name, value }: { name: string; value?: string }) {
  return (
    <div className="grid w-24 gap-1.5">
      <div className="h-10 rounded-md ring-1 ring-input" style={{ background: value ?? `var(--${name})` }} />
      <code className="font-mono text-xs text-muted-foreground">{name}</code>
    </div>
  );
}

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3">
      <h2 className="text-sm font-semibold text-muted-foreground">{title}</h2>
      <div className="flex flex-wrap gap-3">{children}</div>
    </section>
  );
}

const meta = {
  title: "Tokens",
  parameters: { layout: "padded" },
} satisfies Meta;

export default meta;
type Story = StoryObj<typeof meta>;

export const Color: Story = {
  render: () => (
    <div className="grid gap-8">
      <Row title="면 (Surface Ladder)">{SURFACES.map((name) => <Chip key={name} name={name} />)}</Row>
      <Row title="글자와 상태 (WCAG AA+)">{INKS.map((name) => <Chip key={name} name={name} />)}</Row>
      <Row title="덱 (다크/라이트 공통)">{DECK.map((name) => <Chip key={name} name={name} />)}</Row>
      <Row title="키 색 (흰 글자 대비 4.6:1)">{PALETTE.map((swatch) => <Chip key={swatch.hex} name={swatch.ko} value={swatch.hex} />)}</Row>
    </div>
  ),
};

export const Type: Story = {
  render: () => (
    <div className="grid gap-3">
      <p className="text-xl font-semibold">키 이름 · 16 semibold</p>
      <p className="text-lg font-semibold">프로필 제목 · 15 semibold</p>
      <p className="text-base">본문 · 13 — 키를 누르면 Mac에서 동작을 실행해요.</p>
      <p className="text-sm font-semibold text-muted-foreground">섹션 · 12 semibold</p>
      <p className="text-xs text-muted-foreground">보조 · 11</p>
      <p className="font-mono text-sm">open -a Safari · mono 12</p>
    </div>
  ),
};
