import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Building2, CheckCircle2, ClipboardCheck, ShieldCheck, Truck, Wrench } from "lucide-react";
import { toast } from "sonner";
import { btn, Card, input, Label } from "@/components/tb";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getDropOffApprovedFacilities,
  type DropOffFacilityOption,
} from "@/lib/services/facilities";
import {
  bookPreventiveServicePackage,
  fetchActivePreventivePackages,
  parsePreventivePackageItems,
  resolveMaintenanceProfileClient,
  type PreventiveAlertWithRule,
  type PreventiveServicePackageRow,
} from "@/lib/services/preventive-maintenance";
import type { EquipmentRow, MaintenanceProfile } from "@/lib/services/equipment";
import { useTranslation } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface PreventivePackagesCardProps {
  equipment: EquipmentRow;
  alerts: PreventiveAlertWithRule[];
  hasActiveRepair: boolean;
  onBooked: () => Promise<void> | void;
}

const SEASON_KEYS = new Set(["PRE_KHARIF", "MID_SEASON", "HARVEST_PRE_RABI", "ALL_SEASON"]);

export function PreventivePackagesCard({
  equipment,
  alerts,
  hasActiveRepair,
  onBooked,
}: PreventivePackagesCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [packages, setPackages] = useState<PreventiveServicePackageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [facilities, setFacilities] = useState<DropOffFacilityOption[]>([]);

  const [selectedPkg, setSelectedPkg] = useState<PreventiveServicePackageRow | null>(null);
  const [deliveryMode, setDeliveryMode] = useState<"DOORSTEP" | "WORKSHOP_DROPOFF">("DOORSTEP");
  const [facilityId, setFacilityId] = useState<string>("");
  const [linkedAlertId, setLinkedAlertId] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [booking, setBooking] = useState(false);

  const isImmobile = Boolean(equipment.is_immobile);
  const maintenancePref = (
    equipment.maintenance_profile === "THRESHER" ? "THRESHER" : "AUTO"
  ) as MaintenanceProfile;
  const resolvedProfile = resolveMaintenanceProfileClient(equipment.type, maintenancePref);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const [pkgList, facList] = await Promise.all([
        fetchActivePreventivePackages(resolvedProfile).catch(() => []),
        getDropOffApprovedFacilities().catch(() => []),
      ]);
      setPackages(pkgList);
      setFacilities(facList);
    } finally {
      setLoading(false);
    }
  }, [resolvedProfile]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const openBookingModal = (pkg: PreventiveServicePackageRow) => {
    const matchingOpenAlerts = alerts.filter(
      (a) =>
        ["DUE_SOON", "DUE", "OVERDUE", "SNOOZED"].includes(a.status) &&
        pkg.covered_rule_ids.includes(a.rule_id),
    );
    setSelectedPkg(pkg);
    setDeliveryMode("DOORSTEP");
    setFacilityId(facilities[0]?.id ?? "");
    setLinkedAlertId(matchingOpenAlerts[0]?.id ?? "");
    setNotes("");
  };

  const handleConfirmBooking = async () => {
    if (!selectedPkg || booking) return;
    if (deliveryMode === "WORKSHOP_DROPOFF" && !facilityId) {
      toast.error(t("phase15.preventivePackages.facilityPlaceholder"));
      return;
    }

    setBooking(true);
    try {
      const res = await bookPreventiveServicePackage({
        equipmentId: equipment.id,
        packageId: selectedPkg.id,
        deliveryMode: isImmobile ? "DOORSTEP" : deliveryMode,
        facilityId: deliveryMode === "WORKSHOP_DROPOFF" ? facilityId : null,
        notes: notes.trim() || null,
        preventiveAlertId: linkedAlertId || null,
      });

      const msgKey =
        res.delivery_mode === "WORKSHOP_DROPOFF"
          ? "phase15.preventivePackages.bookingSuccessDropoff"
          : "phase15.preventivePackages.bookingSuccess";
      toast.success(t(msgKey).replace("{{jobNumber}}", res.job_number));

      setSelectedPkg(null);
      await onBooked();
      await navigate({ to: "/farmer/repair/$id", params: { id: res.repair_id } });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to book preventive service package");
    } finally {
      setBooking(false);
    }
  };

  const matchingAlertsForSelected = selectedPkg
    ? alerts.filter(
        (a) =>
          ["DUE_SOON", "DUE", "OVERDUE", "SNOOZED"].includes(a.status) &&
          selectedPkg.covered_rule_ids.includes(a.rule_id),
      )
    : [];

  return (
    <>
      <Card className="space-y-3 border-emerald-500/30">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <ClipboardCheck className="h-5 w-5 text-emerald-600" />
              {t("phase15.preventivePackages.sectionTitle")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("phase15.preventivePackages.sectionSubtitle")}
            </p>
          </div>
          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            {resolvedProfile}
          </span>
        </div>

        <div className="flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-primary">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>{t("phase15.preventivePackages.inspectFirstDisclosure")}</span>
        </div>

        {loading ? (
          <div className="rounded-xl border border-border/60 bg-muted/30 p-4 text-xs text-muted-foreground">
            Loading preventive service catalog…
          </div>
        ) : packages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            {t("phase15.preventivePackages.dormantNotice")}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {packages.map((pkg) => {
              const scopeItems = parsePreventivePackageItems(pkg.scope_items);
              const checklistItems = parsePreventivePackageItems(pkg.checklist_template);
              const seasonKey =
                pkg.season_tag && SEASON_KEYS.has(pkg.season_tag) ? pkg.season_tag : "ALL_SEASON";
              const bookingDisabled = hasActiveRepair || equipment.status === "In Repair";

              return (
                <div
                  key={pkg.id}
                  className="flex flex-col justify-between space-y-3 rounded-xl border border-border bg-card p-4"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                        {pkg.package_code}
                      </span>
                      <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                        {t(`phase15.preventivePackages.seasonLabels.${seasonKey}`)}
                      </span>
                    </div>

                    <h3 className="text-base font-bold text-foreground">{pkg.title_en}</h3>
                    {pkg.description_en && (
                      <p className="text-xs text-muted-foreground">{pkg.description_en}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                      <span>
                        <b>{t("phase15.preventivePackages.turnaroundLabel")}:</b>{" "}
                        {pkg.estimated_turnaround_label}
                      </span>
                      <span>
                        <b>{t("phase15.preventivePackages.coveredRulesLabel")}:</b>{" "}
                        {pkg.covered_rule_ids.length}
                      </span>
                    </div>

                    {scopeItems.length > 0 && (
                      <ul className="space-y-1 pt-1 text-xs text-foreground">
                        {scopeItems.slice(0, 4).map((item, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            <span>
                              {item.label}
                              {item.detail ? (
                                <span className="text-muted-foreground"> — {item.detail}</span>
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {checklistItems.length > 0 && (
                      <div className="rounded-lg bg-muted/40 p-2 text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {t("phase15.preventivePackages.checklistLabel")}:
                        </span>{" "}
                        {checklistItems.map((c) => c.label).join(" · ")}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={bookingDisabled}
                    onClick={() => openBookingModal(pkg)}
                    className={cn(
                      btn.primary,
                      "w-full justify-center disabled:cursor-not-allowed disabled:opacity-50",
                    )}
                  >
                    <Wrench className="h-4 w-4" />
                    {bookingDisabled
                      ? t("phase15.preventivePackages.inRepairDisabled")
                      : t("phase15.preventivePackages.bookButton")}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Dialog open={Boolean(selectedPkg)} onOpenChange={(open) => !open && setSelectedPkg(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("phase15.preventivePackages.dialogTitle")}</DialogTitle>
            <DialogDescription>
              {selectedPkg ? `${selectedPkg.package_code} — ${selectedPkg.title_en}` : ""}
            </DialogDescription>
          </DialogHeader>

          {selectedPkg && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-xs text-primary">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{t("phase15.preventivePackages.inspectFirstDisclosure")}</span>
              </div>

              {isImmobile && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                  {t("phase15.preventivePackages.immobileLockedNotice")}
                </div>
              )}

              <div className="space-y-2">
                <Label>{t("phase15.preventivePackages.deliveryModeLabel")}</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setDeliveryMode("DOORSTEP")}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-colors",
                      deliveryMode === "DOORSTEP"
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-muted/40",
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Truck className="h-4 w-4 text-primary" />
                      {t("phase15.preventivePackages.doorstepOption")}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("phase15.preventivePackages.doorstepDesc")}
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={isImmobile}
                    onClick={() => setDeliveryMode("WORKSHOP_DROPOFF")}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                      deliveryMode === "WORKSHOP_DROPOFF"
                        ? "border-primary bg-primary/10"
                        : "border-border hover:bg-muted/40",
                    )}
                  >
                    <div className="flex items-center gap-2 text-sm font-bold">
                      <Building2 className="h-4 w-4 text-primary" />
                      {t("phase15.preventivePackages.workshopDropoffOption")}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("phase15.preventivePackages.workshopDropoffDesc")}
                    </p>
                  </button>
                </div>
              </div>

              {deliveryMode === "WORKSHOP_DROPOFF" && !isImmobile && (
                <div className="space-y-1.5">
                  <Label>{t("phase15.preventivePackages.facilityLabel")}</Label>
                  {facilities.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-2.5 text-xs text-muted-foreground">
                      {t("phase15.preventivePackages.noFacilitiesNotice")}
                    </p>
                  ) : (
                    <select
                      className={input}
                      value={facilityId}
                      onChange={(ev) => setFacilityId(ev.target.value)}
                    >
                      <option value="">
                        {t("phase15.preventivePackages.facilityPlaceholder")}
                      </option>
                      {facilities.map((fac) => (
                        <option key={fac.id} value={fac.id}>
                          {fac.name} — {fac.village}, {fac.tahsil}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {matchingAlertsForSelected.length > 0 && (
                <div className="space-y-1.5">
                  <Label>{t("phase15.preventivePackages.linkedAlertLabel")}</Label>
                  <select
                    className={input}
                    value={linkedAlertId}
                    onChange={(ev) => setLinkedAlertId(ev.target.value)}
                  >
                    <option value="">{t("phase15.preventivePackages.linkedAlertAutoNone")}</option>
                    {matchingAlertsForSelected.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.rule?.title_en || a.rule_id} ({a.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label>{t("phase15.preventivePackages.notesLabel")}</Label>
                <input
                  className={input}
                  value={notes}
                  placeholder={t("phase15.preventivePackages.notesPlaceholder")}
                  onChange={(ev) => setNotes(ev.target.value)}
                />
              </div>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={booking}
              onClick={() => setSelectedPkg(null)}
            >
              {t("phase15.preventivePackages.cancelButton")}
            </Button>
            <Button
              type="button"
              disabled={
                booking || (deliveryMode === "WORKSHOP_DROPOFF" && !isImmobile && !facilityId)
              }
              onClick={() => void handleConfirmBooking()}
            >
              {booking
                ? t("phase15.preventivePackages.bookingInProgress")
                : t("phase15.preventivePackages.confirmBookingButton")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
