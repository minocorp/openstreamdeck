import { CheckIcon } from "@phosphor-icons/react";
import { Hint } from "@/features/inspector/Inspector";
import { t } from "@/lib/i18n";

export type Run = { id: string; status: "running" | "ok" | "failed"; message?: string; output?: string | null };

export function ShellRunDrawer({ run }: { run: Run }) {
  return (
    <div role={run.status === "failed" ? "alert" : "status"} className="grid gap-1 border-t bg-background px-2.5 py-2">
      {run.status === "running" && <span className="text-xs text-muted-foreground">{t.run}…</span>}
      {run.status === "ok" && (
        <span className="flex items-center gap-1.5 text-xs font-semibold text-ok">
          <CheckIcon weight="bold" className="size-3" />
          {t.ran}
        </span>
      )}
      {run.status === "failed" && <span className="text-xs font-medium text-destructive">{run.message}</span>}
      {run.output && (
        <pre className="max-h-32 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">{run.output}</pre>
      )}
    </div>
  );
}

export function RunResult({ run }: { run: Run }) {
  if (run.status === "running") return <Hint className="text-xs">{t.run}…</Hint>;
  if (run.status === "ok") {
    return (
      <p role="status" className="flex items-center gap-1.5 text-xs font-medium text-ok">
        <CheckIcon weight="bold" className="size-3.5" />
        {t.ran}
      </p>
    );
  }
  return (
    <p role="alert" className="text-xs text-destructive">
      {run.message}
    </p>
  );
}
