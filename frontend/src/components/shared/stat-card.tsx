import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

export function StatCard({
  label,
  value,
  icon: Icon,
  hint,
  accent,
  className,
}: {
  label: string;
  value: React.ReactNode;
  icon?: LucideIcon;
  hint?: string;
  accent?: string;
  className?: string;
}) {
  return (
    <Card className={cn("relative overflow-hidden gap-2 py-5", className)}>
      {accent ? <div className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: accent }} /> : null}
      <CardContent className="flex items-start justify-between gap-4 px-5">
        <div className="min-w-0">
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {Icon ? (
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Icon className="size-4.5" aria-hidden />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
