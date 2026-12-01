"use client";

import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, CircleHelp, Scale } from "lucide-react";

export type VerdictStatus = "SUPPORTED" | "CONFLICT_RESOLVED" | "RESOLVED_BY_SCOPE" | "UNRESOLVED";

// Green = supported, amber = conflict resolved / resolved by scope, red = unresolved.
const STYLE: Record<VerdictStatus, { cls: string; Icon: typeof CheckCircle2 }> = {
  SUPPORTED: { cls: "bg-ok-soft text-ok", Icon: CheckCircle2 },
  CONFLICT_RESOLVED: { cls: "bg-warn-soft text-warn", Icon: Scale },
  RESOLVED_BY_SCOPE: { cls: "bg-warn-soft text-warn", Icon: Scale },
  UNRESOLVED: { cls: "bg-bad-soft text-bad", Icon: AlertTriangle },
};

export default function StatusBadge({ status, large = false }: { status: string; large?: boolean }) {
  const t = useTranslations("status");
  const s = STYLE[status as VerdictStatus];
  if (!s) {
    return (
      <span className="badge bg-muted text-subtle">
        <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />
        {status}
      </span>
    );
  }
  return (
    <span className={`badge ${s.cls} ${large ? "px-3 py-1 text-sm" : ""}`}>
      <s.Icon className={large ? "h-4 w-4" : "h-3.5 w-3.5"} aria-hidden="true" />
      {t(status as VerdictStatus)}
    </span>
  );
}
