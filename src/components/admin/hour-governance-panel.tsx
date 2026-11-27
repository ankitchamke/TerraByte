import { AlertTriangle, CheckCircle2, Clock, RefreshCw, ShieldAlert, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { btn, Card, input, Label } from "@/components/tb";
import {
  adminModerateEquipmentHours,
  getAllEquipmentForAdminModeration,
  getPendingHourCorrectionsAdmin,
  reviewEquipmentHourCorrection,
  type EquipmentRow,
  type HourCorrectionWithDetails,
  type ModerationCategory,
} from "@/lib/services/equipment";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const MODERATION_CATEGORIES: ModerationCategory[] = [
  "TYPO_REVERSAL",
  "METER_REPLACEMENT",
  "DISPUTED_READING_FIX",
];

export function HourGovernancePanel() {
  const { t } = useTranslation();
  const [pending, setPending] = useState<HourCorrectionWithDetails[]>([]);
  const [fleet, setFleet] = useState<EquipmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewingId, setReviewingId] = useState<string | null>(null);

  const [selectedEquipmentId, setSelectedEquipmentId] = useState("");
  const [moderatedHours, setModeratedHours] = useState("");
  const [category, setCategory] = useState<ModerationCategory>("TYPO_REVERSAL");
  const [reason, setReason] = useState("");
  const [evidenceRef, setEvidenceRef] = useState("");
  const [moderating, setModerating] = useState(false);

  const loadGovernanceData = useCallback(async () => {
    try {
      setLoading(true);
      const [pendingRows, equipmentRows] = await Promise.all([
        getPendingHourCorrectionsAdmin().catch(() => []),
        getAllEquipmentForAdminModeration().catch(() => []),
      ]);
      setPending(pendingRows);
      setFleet(equipmentRows);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  const handleReview = async (correctionId: string, decision: "APPROVED" | "REJECTED") => {
    if (reviewingId) return;
    setReviewingId(correctionId);
    try {
      const res = await reviewEquipmentHourCorrection({
        correctionId,
        decision,
        reviewNote: reviewNotes[correctionId] || null,
      });
      if (res.stale || res.code === "STALE_CORRECTION_REQUEST") {
        toast.warning(t("phase15.adminGovernance.staleToast"));
      } else if (decision === "APPROVED") {
        toast.success(t("phase15.adminGovernance.approvedToast"));
      } else {
        toast(t("phase15.adminGovernance.rejectedToast"));
      }
      await loadGovernanceData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to review hour correction");
    } finally {
      setReviewingId(null);
    }
  };

  const handleModerate = async () => {
    if (!selectedEquipmentId || moderating) return;
    const parsedHours = Number(moderatedHours);
    if (!Number.isInteger(parsedHours) || parsedHours < 0 || parsedHours > 100000) {
      toast.error("Enter a valid whole number between 0 and 100,000.");
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 15) {
      toast.error("Moderation reason must be at least 15 characters.");
      return;
    }
    if (category === "METER_REPLACEMENT" && evidenceRef.trim().length < 5) {
      toast.error("Evidence reference (>= 5 chars) is required for Meter Replacement.");
      return;
    }

    setModerating(true);
    try {
      await adminModerateEquipmentHours({
        equipmentId: selectedEquipmentId,
        moderatedHours: parsedHours,
        category,
        reason: trimmedReason,
        evidenceReference: evidenceRef.trim() || null,
      });
      toast.success(t("phase15.adminGovernance.moderationSuccess"));
      setModeratedHours("");
      setReason("");
      setEvidenceRef("");
      await loadGovernanceData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to execute meter moderation");
    } finally {
      setModerating(false);
    }
  };

  const selectedMachine = fleet.find((eq) => eq.id === selectedEquipmentId) || null;
  const parsedHours = moderatedHours.trim() === "" ? NaN : Number(moderatedHours.trim());
  const isUnchangedHours =
    Boolean(selectedMachine) &&
    Number.isInteger(parsedHours) &&
    parsedHours === selectedMachine?.operating_hours;
  const isInvalidHours = !Number.isInteger(parsedHours) || parsedHours < 0 || parsedHours > 100000;
  const isShortReason = reason.trim().length < 15;
  const needsEvidenceRef = category === "METER_REPLACEMENT" && evidenceRef.trim().length < 5;
  const canSubmitModeration =
    Boolean(selectedMachine) &&
    !isInvalidHours &&
    !isUnchangedHours &&
    !isShortReason &&
    !needsEvidenceRef &&
    !moderating;

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Clock className="h-5 w-5 text-primary" />
            {t("phase15.adminGovernance.sectionTitle")}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t("phase15.adminGovernance.sectionSubtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadGovernanceData()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-muted disabled:opacity-50"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-border/70 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        {t("phase15.hourLogging.adminReadOnlyNote")}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="space-y-3 border-border/80">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-bold">
              <AlertTriangle className="h-4 w-4 text-warning-foreground" />
              {t("phase15.adminGovernance.pendingTitle")} ({pending.length})
            </h3>
          </div>

          {pending.length === 0 ? (
            <p className="py-4 text-xs text-muted-foreground">
              {t("phase15.adminGovernance.pendingEmpty")}
            </p>
          ) : (
            <div className="space-y-3">
              {pending.map((corr) => {
                const eqName = corr.equipment
                  ? `${corr.equipment.make} ${corr.equipment.model}`
                  : corr.equipment_id;
                const isBusy = reviewingId === corr.id;
                return (
                  <div
                    key={corr.id}
                    className="space-y-2.5 rounded-xl border border-warning/30 bg-warning/5 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-foreground">{eqName}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          Requested by {corr.requester?.full_name || corr.requested_by_role} (
                          {corr.requested_by_role})
                        </p>
                      </div>
                      <span className="rounded-full bg-warning/20 px-2.5 py-0.5 font-mono font-bold text-warning-foreground">
                        {corr.current_hours_at_request} -&gt; {corr.proposed_hours} hrs
                      </span>
                    </div>
                    <p className="rounded-lg border border-border/60 bg-background/80 p-2 text-foreground">
                      "{corr.reason}"
                    </p>
                    {corr.equipment &&
                      corr.equipment.operating_hours !== corr.current_hours_at_request && (
                        <p className="font-semibold text-destructive">
                          Live meter is now {corr.equipment.operating_hours} hrs (stale request).
                        </p>
                      )}
                    <input
                      className={cn(input, "h-9 text-xs")}
                      placeholder={t("phase15.adminGovernance.reviewNotePlaceholder")}
                      value={reviewNotes[corr.id] || ""}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [corr.id]: e.target.value }))
                      }
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReview(corr.id, "REJECTED")}
                        className={cn(btn.ghost, "h-9 text-xs text-destructive")}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        {t("phase15.adminGovernance.rejectBtn")}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleReview(corr.id, "APPROVED")}
                        className={cn(btn.primary, "h-9 text-xs")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {t("phase15.adminGovernance.approveBtn")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="space-y-3 border-border/80">
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <ShieldAlert className="h-4 w-4 text-primary" />
            {t("phase15.adminGovernance.moderationTitle")}
          </h3>

          <div className="space-y-3 text-xs">
            <div>
              <Label>{t("phase15.adminGovernance.selectMachine")}</Label>
              <select
                className={cn(input, "h-10 text-xs")}
                value={selectedEquipmentId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedEquipmentId(id);
                  const found = fleet.find((eq) => eq.id === id);
                  if (found) {
                    setModeratedHours(String(found.operating_hours));
                  }
                }}
              >
                <option value="">-- {t("phase15.adminGovernance.selectMachine")} --</option>
                {fleet.map((eq) => (
                  <option key={eq.id} value={eq.id}>
                    {eq.make} {eq.model} ({eq.serial_number}) — {eq.operating_hours} hrs
                  </option>
                ))}
              </select>
            </div>

            {selectedMachine && (
              <p className="font-mono text-[11px] text-muted-foreground">
                {t("phase15.hourLogging.currentMeter")}:{" "}
                <strong className="text-foreground">{selectedMachine.operating_hours} hrs</strong> ·{" "}
                {t("phase15.hourLogging.baselineHours")}:{" "}
                <strong className="text-foreground">{selectedMachine.baseline_hours} hrs</strong>
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>{t("phase15.adminGovernance.moderatedHoursLabel")}</Label>
                <input
                  className={cn(input, "h-10 text-xs")}
                  inputMode="numeric"
                  value={moderatedHours}
                  onChange={(e) => setModeratedHours(e.target.value)}
                  placeholder="0 - 100000"
                />
              </div>
              <div>
                <Label>{t("phase15.adminGovernance.categoryLabel")}</Label>
                <select
                  className={cn(input, "h-10 text-xs")}
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ModerationCategory)}
                >
                  {MODERATION_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {t(`phase15.adminGovernance.categories.${cat}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <Label>{t("phase15.adminGovernance.reasonLabel")}</Label>
              <textarea
                rows={2}
                maxLength={500}
                className={cn(input, "text-xs")}
                placeholder={t("phase15.adminGovernance.reasonPlaceholder")}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              {reason.trim().length > 0 && isShortReason && (
                <p className="mt-1 text-[11px] font-medium text-warning-foreground">
                  Moderation reason must be at least 15 characters ({reason.trim().length}/15).
                </p>
              )}
            </div>

            <div>
              <Label>{t("phase15.adminGovernance.evidenceLabel")}</Label>
              <input
                maxLength={250}
                className={cn(input, "h-10 text-xs")}
                placeholder={t("phase15.adminGovernance.evidencePlaceholder")}
                value={evidenceRef}
                onChange={(e) => setEvidenceRef(e.target.value)}
              />
              {category === "METER_REPLACEMENT" && needsEvidenceRef && (
                <p className="mt-1 text-[11px] font-medium text-warning-foreground">
                  Evidence reference (&gt;= 5 characters) is required for Meter Replacement.
                </p>
              )}
            </div>

            {selectedMachine && isUnchangedHours && (
              <p className="rounded-lg border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-[11px] font-medium text-warning-foreground">
                New reading must differ from current meter ({selectedMachine.operating_hours} hrs).
              </p>
            )}

            <button
              type="button"
              disabled={!canSubmitModeration}
              onClick={() => void handleModerate()}
              className={cn(btn.primary, "h-10 w-full text-xs disabled:opacity-50")}
            >
              {moderating ? "Applying…" : t("phase15.adminGovernance.submitModeration")}
            </button>
          </div>
        </Card>
      </div>
    </section>
  );
}
