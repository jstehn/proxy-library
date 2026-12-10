import Link from "next/link";

type DiagnosticsTab = "errors" | "outcomes" | "performance";

const TABS: readonly Readonly<{ id: DiagnosticsTab; label: string; href: string }>[] = [
  { id: "errors", label: "Errors", href: "/admin/diagnostics" },
  { id: "outcomes", label: "Outcomes", href: "/admin/diagnostics/outcomes" },
  { id: "performance", label: "Performance", href: "/admin/performance" },
];

export function DiagnosticsTabs(props: { active: DiagnosticsTab }) {
  return (
    <nav
      aria-label="Diagnostics sections"
      className="border-border-subtle flex gap-4 border-b text-sm"
    >
      {TABS.map((tab) => {
        const isCurrent = tab.id === props.active;
        return (
          <Link
            key={tab.id}
            href={tab.href}
            aria-current={isCurrent ? "page" : undefined}
            className={
              isCurrent
                ? "border-accent text-ink -mb-px border-b-2 pb-2 font-medium"
                : "text-muted hover:text-ink pb-2"
            }
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
