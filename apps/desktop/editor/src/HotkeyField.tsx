import { cn } from "cn";
import { useEffect, useRef, useState } from "react";
import { fromEvent, normalize, symbols } from "./hotkey";
import { t } from "./i18n";
import { fieldClass, Input } from "./ui/input";

// Shows the shortcut as ⌘B; click it and press keys to record. Typing is there for keys macOS keeps for itself.
export function HotkeyField({ value, record, onCommit }: { value: string; record: boolean; onCommit: (keys: string) => void }) {
  const [recording, setRecording] = useState(record);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState(value);
  const recorder = useRef<HTMLButtonElement>(null);
  const shown = normalize(value);
  const valid = normalize(text);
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
            placeholder="cmd+shift+4"
            aria-label={t.actions.hotkey}
            aria-invalid={text !== "" && !valid}
            spellCheck={false}
            autoCapitalize="off"
            onChange={(event) => {
              setText(event.target.value);
              const keys = normalize(event.target.value);
              if (keys) onCommit(keys);
            }}
          />
          {text !== "" && !valid && <p className="text-sm text-destructive">{t.hotkeyFormat}</p>}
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
            const keys = fromEvent(event.nativeEvent);
            if (!keys) return;
            setRecording(false);
            setText(keys);
            onCommit(keys);
          }}
        >
          {recording ? (
            <span className="text-faint">{t.recording}</span>
          ) : shown ? (
            <span className="text-lg tracking-wider">{symbols(shown)}</span>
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
