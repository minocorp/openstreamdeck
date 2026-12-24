import { ArrowDownIcon, ArrowUpIcon, PlusIcon, XIcon } from "@phosphor-icons/react";
import { cn } from "cn";
import { useRef, useState } from "react";
import { ActionFields } from "@/features/inspector/ActionFields";
import { ACTION_ICONS, offeredKinds } from "@/features/inspector/actionIcons";
import { Hint } from "@/features/inspector/Inspector";
import type { Action } from "@/generated/Action";
import type { InstalledApp } from "@/generated/InstalledApp";
import type { Platform } from "@/generated/Platform";
import { emptyAction, MAX_STEPS, moveItem, type ActionKind } from "@/lib/actions";
import { t } from "@/lib/i18n";
import { Button } from "@/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/ui/dropdown-menu";

export function StepsEditor({
  steps,
  platform,
  installed,
  merge,
  onChange,
  onError,
}: {
  steps: Action[];
  platform: Platform;
  installed: InstalledApp[];
  merge: string;
  onChange: (steps: Action[], merge?: string) => void;
  onError: (message: string) => void;
}) {
  // A shortcut joins the list once its keys are recorded; until then it only waits here.
  const [recording, setRecording] = useState(false);
  const [added, setAdded] = useState<number | null>(null);
  // Steps have no ids, so each row keeps one here to follow its step when the order changes.
  const rows = useRef<number[]>([]);
  const nextRow = useRef(0);
  while (rows.current.length < steps.length) rows.current.push(nextRow.current++);
  rows.current.length = steps.length;

  const add = (kind: ActionKind) => {
    setRecording(kind === "hotkey");
    if (kind === "hotkey") return;
    setAdded(steps.length);
    onChange([...steps, emptyAction(kind)]);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= steps.length) return;
    rows.current = moveItem(rows.current, from, to);
    setAdded(null);
    onChange(moveItem(steps, from, to));
  };
  const remove = (index: number) => {
    rows.current.splice(index, 1);
    setAdded(null);
    onChange(steps.filter((_, at) => at !== index));
  };

  const full = steps.length >= MAX_STEPS;
  const shown: Action[] = recording ? [...steps, { type: "hotkey", keys: "" }] : steps;

  return (
    <div className="grid gap-2">
      <Hint className="text-xs">{steps.length > 0 ? t.stepsNote : t.noSteps}</Hint>

      {shown.length > 0 && (
        <ol className="grid gap-2">
          {shown.map((step, index) => {
            const pending = index === steps.length;
            const Icon = ACTION_ICONS[step.type];
            return (
              <li key={rows.current[index] ?? "pending"} aria-label={t.step(index + 1)} className="grid gap-2 rounded-lg border p-2">
                <div className="flex items-center gap-1.5">
                  <span className="grid size-4.5 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold tabular-nums">
                    {index + 1}
                  </span>
                  <Icon className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t.actions[step.type]}</span>
                  {!pending && (
                    <>
                      <MoveButton label={t.moveUp} disabled={index === 0} onClick={() => move(index, index - 1)}>
                        <ArrowUpIcon />
                      </MoveButton>
                      <MoveButton label={t.moveDown} disabled={index === steps.length - 1} onClick={() => move(index, index + 1)}>
                        <ArrowDownIcon />
                      </MoveButton>
                    </>
                  )}
                  <Button
                    variant="destructive-ghost"
                    size="icon-sm"
                    aria-label={t.removeStep}
                    title={t.removeStep}
                    onClick={() => (pending ? setRecording(false) : remove(index))}
                  >
                    <XIcon />
                  </Button>
                </div>
                <ActionFields
                  action={step}
                  platform={platform}
                  installed={installed}
                  autoFocus={pending || index === added}
                  merge={merge + ":" + rows.current[index]}
                  onError={onError}
                  onChange={(next, key) => {
                    if (pending) {
                      setRecording(false);
                      onChange([...steps, next]);
                    } else {
                      onChange(
                        steps.map((existing, at) => (at === index ? next : existing)),
                        key,
                      );
                    }
                  }}
                />
              </li>
            );
          })}
        </ol>
      )}

      {full ? (
        <Hint className="text-xs">{t.stepLimit(MAX_STEPS)}</Hint>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button className="w-full" />}>
            <PlusIcon />
            {t.addStep}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center">
            {[...offeredKinds(platform), "wait" as const].map((kind) => {
              const Icon = ACTION_ICONS[kind];
              return (
                <DropdownMenuItem key={kind} className="justify-start gap-2" onClick={() => add(kind)}>
                  <Icon className="size-3.5 text-muted-foreground" />
                  {t.actions[kind]}
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

// Stays focusable at the ends of the list, so that moving a step there does not lose the keyboard's place.
function MoveButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-disabled={disabled}
      className={cn(disabled && "opacity-38")}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
