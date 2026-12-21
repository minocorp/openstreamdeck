import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function Inspector({ children }: { children: ReactNode }) {
  return <div className="flex min-h-full flex-col gap-6 px-4 py-3">{children}</div>;
}

export function TitleField({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <Input
      className={cn("-mx-2 h-9 w-[calc(100%+16px)] border-transparent bg-transparent px-2 text-xl font-semibold hover:border-input", className)}
      {...props}
    />
  );
}

export function Section({ title, accessory, children }: { title: string; accessory?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid grid-cols-1 gap-2">
      <div className="flex min-h-5 items-center justify-between">
        <h3 className="text-sm font-semibold text-muted-foreground">{title}</h3>
        {accessory}
      </div>
      {children}
    </section>
  );
}

export function Hint({ className, ...props }: ComponentProps<"p">) {
  return <p className={cn("text-sm text-muted-foreground", className)} {...props} />;
}

export function Footer({ children }: { children: ReactNode }) {
  return <div className="mt-auto flex pt-6">{children}</div>;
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
  return <span aria-hidden="true" className={cn("size-[7px] shrink-0 rounded-full", on ? "bg-ok" : "bg-faint")} />;
}
