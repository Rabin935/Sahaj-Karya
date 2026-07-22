/**
 * Validated palette slots from the dataviz skill reference (references/palette.md).
 * Status colors are fixed/reserved — never reused for chart series — and always
 * paired with an icon + label, never color alone.
 */
export const STATUS_COLORS = {
  good: "#0ca30c",
  warning: "#fab219",
  serious: "#ec835a",
  critical: "#d03b3b",
} as const;

/** Fixed-order categorical hues for chart series (never cycled/reassigned). */
export const CHART_COLORS = [
  "#2a78d6", // blue
  "#008300", // green
  "#e87ba4", // magenta
  "#eda100", // yellow
  "#1baf7a", // aqua
  "#eb6834", // orange
  "#4a3aa7", // violet
  "#e34948", // red
] as const;

export type StatusTone = "good" | "warning" | "serious" | "critical" | "neutral";

const STATUS_TONE_MAP: Record<string, StatusTone> = {
  // generic
  active: "good",
  approved: "good",
  completed: "good",
  success: "good",
  verified: "good",
  closed: "good",
  // pending / in-progress
  pending: "warning",
  draft: "warning",
  in_progress: "warning",
  investigating: "warning",
  disbursing: "warning",
  submitted: "warning",
  on_leave: "warning",
  // needs attention
  changes_requested: "serious",
  partial_failure: "serious",
  open: "serious",
  // negative
  rejected: "critical",
  failed: "critical",
  terminated: "critical",
};

export function statusTone(status: string): StatusTone {
  return STATUS_TONE_MAP[status] ?? "neutral";
}
