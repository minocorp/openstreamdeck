import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function Inspector({ children }: { children: ReactNode }) {
  return <div className="flex min-h-full flex-col">{children}</div>;
}

export function InspectorHeader({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex h-[46px] shrink-0 items-center gap-2 px-3.5 pt-1", className)}>{children}</div>;
}

export function InspectorBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3.5 pt-2.5 pb-4", className)}>{children}</div>;
}

export function TitleField({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <Input
      className={cn(
        "-mx-1.5 h-7 w-[calc(100%+12px)] border-transparent bg-transparent px-1.5 text-base font-semibold tracking-[-0.01em] shadow-none hover:border-border focus-visible:border-focus focus-visible:bg-field",
        className,
      )}
      {...props}
    />
  );
}

export function Section({ title, accessory, separated = false, children }: { title?: string; accessory?: ReactNode; separated?: boolean; children: ReactNode }) {
  return (
    <section className={cn("grid grid-cols-1 gap-2.5", separated && "border-t pt-4")}>
      {(title || accessory) && (
        <div className="flex min-h-5 items-center justify-between gap-2">
          {title ? <h3 className="text-xs font-semibold text-faint">{title}</h3> : <span />}
          {accessory}
        </div>
      )}
      {children}
    </section>
  );
}

export function Hint({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm leading-relaxed text-muted-foreground", className)} {...props} />;
}

export function Footer({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex items-center justify-between px-3.5 py-3">{children}</div>;
}

export type Option<T extends string> = { value: T; label: string; disabled?: boolean };

export function SelectField<T extends string>(props: { label: string; value: T; options: Option<T>[]; onChange: (value: T) => void }) {
  return (
    <Select items={props.options} value={props.value} onValueChange={(value) => props.onChange(value as T)}>
      <SelectTrigger aria-label={props.label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {props.options.map((option) => (
          <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Dot({ on }: { on: boolean }) {
  return <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", on ? "bg-ok" : "bg-faint/45")} />;
}
