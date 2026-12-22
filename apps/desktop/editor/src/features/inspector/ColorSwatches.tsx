import { PlusIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useEffect, useState } from "react";
import { Hint } from "@/features/inspector/Inspector";
import { prefersDarkGlyph } from "@/lib/contrast";
import { lang, t } from "@/lib/i18n";
import { PALETTE } from "@/lib/palette";
import { Input } from "@/ui/input";
import { Swatch, SwatchGroup } from "@/ui/swatch";

const HEX_PATTERN = /^#[0-9A-F]{6}$/;

export function ColorSwatches({
  value,
  mixed = false,
  showHexInput = false,
  onChange,
}: {
  value: string | undefined;
  mixed?: boolean;
  showHexInput?: boolean;
  onChange: (color: string | undefined, merge?: boolean) => void;
}) {
  const custom = !mixed && value !== undefined && !PALETTE.some((swatch) => swatch.hex === value);
  const [hexDraft, setHexDraft] = useState(value ?? "#1F1F1F");

  useEffect(() => {
    setHexDraft(value ?? "#1F1F1F");
  }, [value]);

  const commitHex = (raw: string) => {
    setHexDraft(raw);
    const cleaned = raw.trim().toUpperCase();
    const normalized = cleaned.startsWith("#") ? cleaned : `#${cleaned}`;
    if (HEX_PATTERN.test(normalized)) {
      onChange(normalized === "#1F1F1F" ? undefined : normalized, true);
    }
  };

  return (
    <div className="grid gap-2">
      <SwatchGroup
        aria-label={t.background}
        value={mixed ? "__mixed__" : (value ?? "")}
        onValueChange={(next) => onChange((next as string) || undefined, false)}
      >
        <Swatch value="" color="var(--key)" aria-label={t.none} title={t.none} />
        {PALETTE.map((swatch) => (
          <Swatch key={swatch.hex} value={swatch.hex} color={swatch.hex} aria-label={swatch[lang]} title={swatch[lang]} />
        ))}
        <label
          title={t.customColor}
          className={cn(
            "relative grid size-5 shrink-0 cursor-default place-items-center rounded-full border border-dashed border-input-hover text-faint transition-transform hover:scale-110 has-focus-visible:ring-2 has-focus-visible:ring-focus",
            custom && "border-none ring-2 ring-foreground ring-offset-2 ring-offset-background",
          )}
          style={custom ? { background: value } : undefined}
        >
          {!custom && <PlusIcon className="size-3" />}
          <input
            type="color"
            className="absolute inset-0 cursor-default opacity-0"
            aria-label={t.customColor}
            value={(value ?? "#1F1F1F").toLowerCase()}
            onChange={(event) => onChange(event.target.value.toUpperCase(), true)}
          />
        </label>
      </SwatchGroup>

      {showHexInput && (
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="size-4 shrink-0 rounded-sm border border-input"
            style={{ background: value ?? "var(--key)" }}
          />
          <Input
            aria-label={t.hexColor}
            className="h-6.5 w-24 px-2 font-mono text-xs uppercase"
            value={hexDraft}
            maxLength={7}
            spellCheck={false}
            onChange={(event) => commitHex(event.target.value)}
            onBlur={() => setHexDraft(value ?? "#1F1F1F")}
          />
        </div>
      )}

      {custom && prefersDarkGlyph(value) && <Hint className="text-xs">{t.darkGlyph}</Hint>}
    </div>
  );
}
