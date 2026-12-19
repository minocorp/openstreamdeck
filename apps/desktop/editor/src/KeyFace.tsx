import { imageUrl } from "./api";
import { prefersDarkGlyph } from "./contrast";
import type { Button } from "./generated/Button";

export function KeyFace({ button, image }: { button: Button; image: string | undefined }) {
  const dark = prefersDarkGlyph(button.background_color);
  const classes = ["face", dark && "dark", !image && "text-only", button.title && "titled"].filter(Boolean).join(" ");
  return (
    <span className="face-box">
      <span className={classes} style={button.background_color ? { background: button.background_color } : undefined}>
        {image && <img className="artwork" src={imageUrl(image)} alt="" draggable={false} />}
        {button.title && <span className="caption">{button.title}</span>}
        {button.folder && (
          <svg className="chevron" viewBox="0 0 10 16" aria-hidden="true">
            <path d="M2 2l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </span>
    </span>
  );
}
