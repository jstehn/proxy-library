// Small pieces both Diagnostics pages show: an error group's status and source, and its last
// 14 days as bars. Presentational only.
import type { ErrorSource, ErrorStatus } from "@/modules/diagnostics";
import { Badge, type BadgeTone } from "@/ui/badge";

const STATUS_TONES: Record<ErrorStatus["kind"], BadgeTone> = {
  open: "amber",
  resolved: "green",
  ignored: "violet",
};

const SOURCE_TONES: Record<ErrorSource, BadgeTone> = {
  server: "sky",
  worker: "violet",
  browser: "amber",
};

export function StatusBadge(props: { status: ErrorStatus }) {
  return (
    <Badge tone={STATUS_TONES[props.status.kind]} size="sm">
      {props.status.kind}
    </Badge>
  );
}

export function SourceBadge(props: { source: ErrorSource }) {
  return (
    <Badge tone={SOURCE_TONES[props.source]} size="sm">
      {props.source}
    </Badge>
  );
}

/** One bar per day, oldest first; the tallest bar is the busiest day. */
export function Sparkline(props: { perDay: readonly number[] }) {
  const busiest = Math.max(1, ...props.perDay);
  const total = props.perDay.reduce((sum, count) => sum + count, 0);
  return (
    <span
      className="inline-flex h-5 items-end gap-px"
      role="img"
      aria-label={`${total} in the last ${props.perDay.length} days`}
    >
      {props.perDay.map((count, index) => (
        <span
          key={index}
          className={count > 0 ? "w-1 bg-amber-500" : "bg-border-subtle w-1"}
          style={{ height: `${Math.max(2, Math.round((count / busiest) * 20))}px` }}
        />
      ))}
    </span>
  );
}

/** "3 min ago", "5 h ago", "2 d ago": relative to when the page was rendered. */
export function ago(moment: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - moment.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}
