import { CheckCircle2, ClipboardCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/tb";
import { useTranslation } from "@/lib/i18n";
import {
  summarizeChecklist,
  type ChecklistItemState,
  type RepairChecklistItemRow,
} from "@/lib/services/checklists";
import { cn } from "@/lib/utils";

interface FarmerChecklistSummaryCardProps {
  items: RepairChecklistItemRow[];
}

function stateBadgeClass(state: string): string {
  switch (state) {
    case "PASS":
      return "border-success/40 bg-success/10 text-success";
    case "ATTENTION_NEEDED":
      return "border-warning/50 bg-warning/10 text-warning-foreground";
    case "REPLACED":
      return "border-primary/40 bg-primary/10 text-primary";
    case "NOT_APPLICABLE":
      return "border-border bg-muted text-muted-foreground";
    default:
      return "border-border bg-secondary/40 text-muted-foreground";
  }
}

export function FarmerChecklistSummaryCard({ items }: FarmerChecklistSummaryCardProps) {
  const { t } = useTranslation();
  if (items.length === 0) return null;

  const summary = summarizeChecklist(items);

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <ClipboardCheck className="h-5 w-5 text-primary" />
            <span>{t("phase15.checklists.sectionTitle")}</span>
          </h2>
          <p className="text-xs text-muted-foreground">{t("phase15.checklists.sectionSubtitle")}</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {summary.attentionNeededCount > 0 && (
            <Badge variant="outline" className="border-warning text-xs text-warning-foreground">
              {t("phase15.checklists.attentionBadge", {
                count: String(summary.attentionNeededCount),
              })}
            </Badge>
          )}
          {summary.replacedCount > 0 && (
            <Badge variant="outline" className="border-primary/40 text-xs text-primary">
              {t("phase15.checklists.replacedBadge", { count: String(summary.replacedCount) })}
            </Badge>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/50 px-3 py-2 text-xs">
        <span className="font-medium text-foreground">
          {t("phase15.checklists.progressSummary", {
            completed: String(summary.completedTotal),
            total: String(summary.total),
            requiredCompleted: String(summary.requiredCompleted),
            requiredTotal: String(summary.requiredTotal),
          })}
        </span>
        {summary.allRequiredComplete && (
          <span className="inline-flex items-center gap-1 font-semibold text-success">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t("phase15.checklists.allMandatoryComplete")}
          </span>
        )}
      </div>

      <ul className="space-y-2">
        {items.map((item) => {
          const stateKey = item.state as ChecklistItemState;
          const labelKey = `phase15.checklists.stateLabels.${stateKey}`;
          return (
            <li
              key={item.id}
              className="rounded-xl border border-border/80 bg-card/60 px-3 py-2.5 text-xs space-y-1"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {item.category}
                    </span>
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                      {item.is_required
                        ? t("phase15.checklists.mandatoryTag")
                        : t("phase15.checklists.optionalTag")}
                    </Badge>
                  </div>
                  <p className="text-sm font-medium text-foreground">{item.label}</p>
                </div>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                    stateBadgeClass(item.state),
                  )}
                >
                  {t(labelKey)}
                </span>
              </div>
              {item.notes && (
                <p className="text-xs text-muted-foreground">
                  <b>{t("phase15.checklists.notesLabel")}:</b> {item.notes}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
