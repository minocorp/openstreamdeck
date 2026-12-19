import { useRef, useState } from "react";
import { fromEvent, normalize, symbols } from "./hotkey";
import { t } from "./i18n";

export function HotkeyField({ value, onCommit }: { value: string; onCommit: (keys: string) => void }) {
  const [text, setText] = useState(value);
  const [recording, setRecording] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const valid = normalize(text);
  return (
    <div className="field">
      <div className="row">
        <input
          ref={input}
          className="mono"
          value={recording ? "" : text}
          placeholder={recording ? t.recording : "cmd+shift+4"}
          aria-label={t.actions.hotkey}
          aria-invalid={text !== "" && !valid}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(event) => {
            setText(event.target.value);
            const keys = normalize(event.target.value);
            if (keys) onCommit(keys);
          }}
          onKeyDown={(event) => {
            if (!recording) return;
            const keys = fromEvent(event.nativeEvent);
            if (!keys) return;
            event.preventDefault();
            event.stopPropagation();
            setRecording(false);
            setText(keys);
            onCommit(keys);
          }}
          onBlur={() => setRecording(false)}
        />
        <button
          type="button"
          aria-pressed={recording}
          onClick={() => {
            setRecording(!recording);
            input.current?.focus();
          }}
        >
          {t.record}
        </button>
      </div>
      {valid ? <p className="keycaps">{symbols(valid)}</p> : text !== "" && <p className="hint error">{t.hotkeyFormat}</p>}
    </div>
  );
}
