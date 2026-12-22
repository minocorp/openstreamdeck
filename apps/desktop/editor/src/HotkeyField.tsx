import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import type { Platform } from "./generated/Platform";
import { fromEvent, normalize, symbols } from "./hotkey";
import { t } from "./i18n";
import { Input } from "./ui/input";

function keycaps(shown: string, platform: Platform): string[] {
  const formatted = symbols(shown, platform);
  if (platform === "windows") return formatted.split("+").filter(Boolean);
  return Array.from(formatted);
}

// Sculptural 60px capture well with physical macOS keycaps; click anywhere to record live.
export function HotkeyField({ value, platform, record, onCommit }: { value: string; platform: Platform; record: boolean; onCommit: (keys: string) => void }) {
  const [recording, setRecording] = useState(record);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState(value);
  const recorder = useRef<HTMLButtonElement>(null);
  const shown = normalize(value, platform);
  const valid = normalize(text, platform);

  useEffect(() => {
    if (record) recorder.current?.focus();
  }, [record]);

  useEffect(() => {
    if (!typing) setText(value);
  }, [value, typing]);

  return (
    <div className="grid gap-2">
      {typing ? (
        <>
          <Input
            autoFocus
            className="font-mono text-sm"
            value={text}
            placeholder={platform === "windows" ? "ctrl+shift+s" : "cmd+shift+4"}
            aria-label={t.actions.hotkey}
            aria-invalid={text !== "" && !valid}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(event) => {
              setText(event.target.value);
              const keys = normalize(event.target.value, platform);
              if (keys) onCommit(keys);
            }}
          />
          {text !== "" && !valid && <p className="text-xs text-destructive">{platform === "windows" ? t.hotkeyFormatWin : t.hotkeyFormat}</p>}
        </>
      ) : (
        <button
          ref={recorder}
          type="button"
          aria-label={t.actions.hotkey}
          aria-pressed={recording}
          className={cn(
            "flex h-15 w-full cursor-default flex-col items-center justify-center gap-1 rounded-lg border border-input bg-code px-3 transition-colors outline-none hover:border-input-hover focus-visible:border-focus focus-visible:ring-3 focus-visible:ring-focus-soft",
            recording && "border-focus ring-3 ring-focus-soft",
          )}
          onClick={() => setRecording(true)}
          onBlur={() => setRecording(false)}
          onKeyDown={(event) => {
            if (!recording) return;
            event.preventDefault();
            event.stopPropagation();
            const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
            if (event.key === "Escape" && plain) {
              setRecording(false);
              return;
            }
            const keys = fromEvent(event.nativeEvent, platform);
            if (!keys) return;
            setRecording(false);
            setText(keys);
            onCommit(keys);
          }}
        >
          {recording ? (
            <>
              <span className="text-sm font-medium text-focus">{t.recording}</span>
              <span className="font-mono text-xs text-faint">ESC</span>
            </>
          ) : shown ? (
            <span className="flex flex-wrap items-center justify-center gap-1.5">
              {keycaps(shown, platform).map((cap, index) => (
                <span
                  key={`${cap}-${index}`}
                  className="inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-input bg-background px-2 font-mono text-base font-semibold text-foreground shadow-[0_1.5px_0_var(--input),inset_0_0.5px_0_rgb(255_255_255/0.08)]"
                >
                  {cap}
                </span>
              ))}
            </span>
          ) : (
            <span className="text-sm text-faint">{t.clickToRecord}</span>
          )}
        </button>
      )}

      <div className="flex items-center justify-between text-xs text-faint">
        <span>{!typing && shown ? (recording ? t.recording : t.record) : ""}</span>
        <button
          type="button"
          className="cursor-default rounded-xs text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus/45"
          onClick={() => {
            setText(value);
            setTyping(!typing);
            setRecording(false);
          }}
        >
          {typing ? t.recordInstead : t.typeInstead}
        </button>
      </div>
    </div>
  );
}
