import { CheckCircle2, Clock, AlertTriangle, XCircle, Circle, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { statusTone, STATUS_COLORS, type StatusTone } from "@/lib/status-colors";

const TONE_ICON: Record<StatusTone, LucideIcon> = {
  good: CheckCircle2,
  warning: Clock,
  serious: AlertTriangle,
  critical: XCircle,
  neutral: Circle,
};

const TONE_STYLE: Record<StatusTone, string> = {
  good: "bg-[color-mix(in_oklab,_var(--tone),_transparent_88%)] text-[var(--tone)] border-transparent",
  warning: "bg-[color-mix(in_oklab,_var(--tone),_transparent_85%)] text-[color-mix(in_oklab,_var(--tone),_black_25%)] dark:text-[var(--tone)] border-transparent",
  serious: "bg-[color-mix(in_oklab,_var(--tone),_transparent_88%)] text-[var(--tone)] border-transparent",
  critical: "bg-[color-mix(in_oklab,_var(--tone),_transparent_88%)] text-[var(--tone)] border-transparent",
  neutral: "bg-muted text-muted-foreground border-transparent",
};

function toneColor(tone: StatusTone): string | undefined {
  if (tone === "neutral") return undefined;
  return STATUS_COLORS[tone];
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const tone = statusTone(status);
  const Icon = TONE_ICON[tone];
  const label = status.replace(/_/g, " ");
  const color = toneColor(tone);

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize",
        TONE_STYLE[tone],
        className
      )}
      style={color ? ({ "--tone": color } as React.CSSProperties) : undefined}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {label}
    </span>
  );
}
