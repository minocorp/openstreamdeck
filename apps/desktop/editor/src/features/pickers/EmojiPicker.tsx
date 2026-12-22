import { cn } from "cn";
import type { Platform } from "@/generated/Platform";
import { t } from "@/lib/i18n";
import { Input } from "@/ui/input";

const EMOJIS = [
  "🚀", "⚡", "🔥", "✨", "🎯", "📌", "💡",
  "📸", "🎬", "🎙️", "🎵", "🎧", "🔇", "🔊",
  "💻", "🖥️", "⌨️", "🛠️", "🧪", "📦", "🔧",
  "🎨", "✏️", "📐", "📂", "🔗", "🌐", "📝",
  "💬", "📧", "📅", "⏰", "🔔", "🌙", "☀️",
  "🔒", "🔓", "⚙️", "✅", "❤️", "⭐", "🏁",
];

export function EmojiPicker({
  value,
  platform,
  onPick,
}: {
  value: string;
  platform: Platform;
  onPick: (emoji: string | undefined, merge?: boolean) => void;
}) {
  return (
    <div className="grid gap-2.5">
      <div className="flex items-center gap-2">
        <Input
          className="h-7 w-14 text-center text-base"
          aria-label={t.emoji}
          placeholder="🚀"
          value={value}
          onChange={(event) => onPick(event.target.value || undefined, true)}
        />
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          {platform === "windows" ? t.emojiHintWin : t.emojiHint}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1" role="group" aria-label={t.emoji}>
        {EMOJIS.map((emoji) => {
          const active = value === emoji;
          return (
            <button
              key={emoji}
              type="button"
              aria-pressed={active}
              className={cn(
                "grid aspect-square cursor-default place-items-center rounded-md text-lg transition-colors duration-100 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45",
                active && "bg-focus-soft ring-1 ring-focus/40",
              )}
              onClick={() => onPick(emoji, false)}
            >
              {emoji}
            </button>
          );
        })}
      </div>
    </div>
  );
}
