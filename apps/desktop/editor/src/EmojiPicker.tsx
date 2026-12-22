import { cn } from "cn";
import { t } from "./i18n";
import { Input } from "./ui/input";

const EMOJIS = [
  "🚀", "⚡", "🔥", "✨", "🎯", "📌", "💡",
  "📸", "🎬", "🎙️", "🎵", "🎧", "🔇", "🔊",
  "💻", "🖥️", "⌨️", "🛠️", "🧪", "📦", "🔧",
  "🎨", "✏️", "📐", "📂", "🔗", "🌐", "📝",
  "💬", "📧", "📅", "⏰", "🔔", "🌙", "☀️",
  "🔒", "🔓", "⚙️", "✅", "❤️", "⭐", "🏁",
];

export function EmojiPicker({ value, onPick }: { value: string; onPick: (emoji: string | undefined) => void }) {
  return (
    <div className="grid gap-2.5">
      <div className="flex items-center gap-2">
        <Input
          className="h-7 w-14 text-center text-base"
          aria-label={t.emoji}
          placeholder="🚀"
          value={value}
          onChange={(event) => onPick(event.target.value || undefined)}
        />
        <span className="text-xs text-muted-foreground">{t.emoji}</span>
      </div>
      <div className="grid grid-cols-7 gap-1" role="listbox" aria-label={t.emoji}>
        {EMOJIS.map((emoji) => {
          const active = value === emoji;
          return (
            <button
              key={emoji}
              type="button"
              role="option"
              aria-selected={active}
              className={cn(
                "grid aspect-square cursor-default place-items-center rounded-md text-lg transition-colors duration-100 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-focus/45",
                active && "bg-focus-soft ring-1 ring-focus/40",
              )}
              onClick={() => onPick(emoji)}
            >
              {emoji}
            </button>
          );
        })}
      </div>
    </div>
  );
}
