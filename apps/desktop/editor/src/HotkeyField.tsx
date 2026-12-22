import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import type { Platform } from "./generated/Platform";
import { fromEvent, normalize, symbols } from "./hotkey";
import { t } from "./i18n";
import { fieldClass, Input } from "./ui/input";

// Shows the shortcut in platform notation; click it and press keys to record. Typing is there for OS-reserved keys.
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

  return (
    <div className="grid gap-1.5">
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
          {text !== "" && !valid && <p className="text-sm text-destructive">{platform === "windows" ? t.hotkeyFormatWin : t.hotkeyFormat}</p>}
        </>
      ) : (
        <button
          ref={recorder}
          type="button"
          aria-label={t.actions.hotkey}
          aria-pressed={recording}
          className={cn(fieldClass, "flex h-9 items-center px-2.5 text-left", recording && "border-ring/60 ring-2 ring-ring/20")}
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
            <span className="text-faint">{t.recording}</span>
          ) : shown ? (
            <span className={cn(platform === "windows" ? "text-sm font-medium" : "text-lg tracking-wider")}>{symbols(shown, platform)}</span>
          ) : (
            <span className="text-faint">{t.clickToRecord}</span>
          )}
        </button>
      )}
      <button
        type="button"
        className="w-fit rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
        onClick={() => {
          setText(value);
          setTyping(!typing);
          setRecording(false);
        }}
      >
        {typing ? t.recordInstead : t.typeInstead}
      </button>
    </div>
  );
}
