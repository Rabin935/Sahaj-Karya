import { cn } from "@/lib/utils";

/**
 * Inline SVG brand mark — no network fetch, so it can't render as a broken/grey box.
 * Monochrome: fill/stroke are `--foreground`/`--background`, which are the theme's
 * true black/white anchors, so it inverts correctly and stays high-contrast in both
 * light and dark mode (unlike `--primary`, which is achromatic grey — see globals.css).
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("shrink-0", className)} aria-hidden="true">
      <path
        d="M16 2 L28 8 V17 C28 23.5 22.8 28.6 16 30 C9.2 28.6 4 23.5 4 17 V8 Z"
        className="text-foreground"
        fill="currentColor"
      />
      <path
        d="M11 16.2 L14.6 19.8 L21.5 12.5"
        className="text-background"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}

export function Logo({ markClassName, textClassName }: { markClassName?: string; textClassName?: string }) {
  return (
    <div className="flex items-center gap-2">
      <LogoMark className={cn("size-7", markClassName)} />
      <span className={cn("font-semibold tracking-tight", textClassName)}>Sahaj-Karya</span>
    </div>
  );
}
