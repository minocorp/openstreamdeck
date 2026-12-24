import {
  ArrowSquareOutIcon,
  FolderIcon,
  HourglassIcon,
  KeyboardIcon,
  LightningIcon,
  ListNumbersIcon,
  MicrophoneIcon,
  PlayIcon,
  TerminalWindowIcon,
  TextTIcon,
} from "@phosphor-icons/react";
import type { Platform } from "@/generated/Platform";
import type { ActionKind } from "@/lib/actions";

export const ACTION_ICONS: Record<ActionKind | "folder", typeof KeyboardIcon> = {
  hotkey: KeyboardIcon,
  open: ArrowSquareOutIcon,
  media: PlayIcon,
  shell: TerminalWindowIcon,
  text: TextTIcon,
  macos_shortcut: LightningIcon,
  mic_mute: MicrophoneIcon,
  steps: ListNumbersIcon,
  wait: HourglassIcon,
  folder: FolderIcon,
};

// The kinds a key or a step can be given on this computer, in the order they are offered.
const KINDS: Exclude<ActionKind, "steps" | "wait">[] = ["hotkey", "open", "media", "text", "mic_mute", "shell", "macos_shortcut"];

export function offeredKinds(platform: Platform) {
  return KINDS.filter((kind) => kind !== "macos_shortcut" || platform === "macos");
}
