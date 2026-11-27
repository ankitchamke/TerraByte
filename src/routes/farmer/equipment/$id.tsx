import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Calendar,
  Camera,
  ChevronRight,
  Clock,
  FileText,
  Gauge,
  PauseCircle,
  Pencil,
  RefreshCw,
  ShieldAlert,
  Tractor,
  Trash2,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { btn, Card, ContextualBack, input, Label, StatusPill } from "@/components/tb";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PreventivePackagesCard } from "@/components/preventive-packages-card";
import {
  deleteFarmerEquipment,
  getEquipmentById,
  getEquipmentHourCorrections,
  getEquipmentHourLogs,
  MAINTENANCE_PROFILES,
  PRIMARY_CROPS,
  recordEquipmentHours,
  requestEquipmentHourCorrection,
  updateEquipmentProfile,
  type EquipmentRow,
  type HourCorrectionRow,
  type HourLogRow,
  type MaintenanceProfile,
  type PrimaryCrop,
} from "@/lib/services/equipment";
import {
  amendFarmerExternalMaintenance,
  deleteFarmerExternalMaintenance,
  evaluateEquipmentAlerts,
  getEquipmentAlerts,
  getEquipmentExternalLogs,
  getEquipmentVidarbhaAdvisories,
  getVerifiedRulesForProfile,
  recordExternalMaintenance,
  resolveMaintenanceProfileClient,
  snoozeAlert,
  type ExternalMaintenanceLogRow,
  type PreventiveAlertWithRule,
  type PreventiveRuleRow,
  type VidarbhaAdvisoryRow,
} from "@/lib/services/preventive-maintenance";
import {
  getServiceHistoryForEquipment,
  type ServiceHistoryRow,
} from "@/lib/services/service-history";
import { supabase } from "@/integrations/supabase/client";
import { fileToSmallDataUrl } from "@/lib/image";
import { inr, type RepairStatus } from "@/lib/tb-store";
import { meta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";

interface EquipmentDetailSearch {
  from?: "home" | "list" | "repair" | undefined;
  repairId?: string | undefined;
}

export const Route = createFileRoute("/farmer/equipment/$id")({
  validateSearch: (s: Record<string, unknown>): EquipmentDetailSearch => {
    const from = s["from"];
    const validFrom = from === "home" || from === "list" || from === "repair" ? from : undefined;
    return {
      from: validFrom,
      repairId: typeof s["repairId"] === "string" ? (s["repairId"] as string) : undefined,
    };
  },
  head: () =>
    meta("Machine record", "Machine details, operating hours ledger, and service history."),
  component: EquipmentDetail,
});

const fmtDate = (d: string | number) =>
  new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

function EquipmentDetail() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { id } = Route.useParams();
  const { from, repairId } = Route.useSearch();
  const backTarget =
    from === "repair" && repairId
      ? { to: `/farmer/repair/${repairId}`, label: t("repair.jobHeader") }
      : from === "home"
        ? { to: "/farmer", label: t("common.backToHome") }
        : { to: "/farmer/equipment", label: t("equipment.title") };

  const [e, setE] = useState<EquipmentRow | null>(null);
  const [recs, setRecs] = useState<ServiceHistoryRow[]>([]);
  const [hourLogs, setHourLogs] = useState<HourLogRow[]>([]);
  const [hourCorrections, setHourCorrections] = useState<HourCorrectionRow[]>([]);
  const [activeRepair, setActiveRepair] = useState<{
    id: string;
    status: RepairStatus;
    testing: boolean;
    technicianId?: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // M1: Farmer profile edit state (column-scoped to primary_crop, photo_url, maintenance_profile)
  const [profileCrop, setProfileCrop] = useState<PrimaryCrop | "">("");
  const [profileMaintenance, setProfileMaintenance] = useState<MaintenanceProfile>("AUTO");
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // M1: Operating-hour logging & downward correction request state
  const [hoursInput, setHoursInput] = useState("");
  const [hoursNotes, setHoursNotes] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [savingHours, setSavingHours] = useState(false);

  // M2: Preventive maintenance alerts, Vidarbha advisories & external logs
  const [alerts, setAlerts] = useState<PreventiveAlertWithRule[]>([]);
  const [verifiedRules, setVerifiedRules] = useState<PreventiveRuleRow[]>([]);
  const [advisories, setAdvisories] = useState<VidarbhaAdvisoryRow[]>([]);
  const [extLogs, setExtLogs] = useState<ExternalMaintenanceLogRow[]>([]);
  const [refreshingAlerts, setRefreshingAlerts] = useState(false);

  // M2: Snooze UI state
  const [snoozingAlertId, setSnoozingAlertId] = useState<string | null>(null);
  const [snoozeDays, setSnoozeDays] = useState<7 | 14 | 30>(7);
  const [snoozeNote, setSnoozeNote] = useState("");
  const [savingSnooze, setSavingSnooze] = useState(false);

  // M2: External maintenance log form state
  const todayIso = new Date().toISOString().slice(0, 10);
  const [extDate, setExtDate] = useState(todayIso);
  const [extHours, setExtHours] = useState("");
  const [extRuleId, setExtRuleId] = useState("");
  const [extSummary, setExtSummary] = useState("");
  const [extProviderNote, setExtProviderNote] = useState("");
  const [savingExtLog, setSavingExtLog] = useState(false);

  // M7: Equipment remove/archive dialog & unverified external log edit/delete state
  const [showRemoveDialog, setShowRemoveDialog] = useState(false);
  const [removingEquipment, setRemovingEquipment] = useState(false);
  const [editingExtLogId, setEditingExtLogId] = useState<string | null>(null);
  const [editExtDate, setEditExtDate] = useState("");
  const [editExtHours, setEditExtHours] = useState("");
  const [editExtRuleId, setEditExtRuleId] = useState("");
  const [editExtSummary, setEditExtSummary] = useState("");
  const [editExtProviderNote, setEditExtProviderNote] = useState("");
  const [savingExtEdit, setSavingExtEdit] = useState(false);
  const [deletingExtLogId, setDeletingExtLogId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [
        equipmentData,
        serviceData,
        logsData,
        correctionsData,
        activeRepairRes,
        alertsData,
        advisoriesData,
        extLogsData,
      ] = await Promise.all([
        getEquipmentById(id),
        getServiceHistoryForEquipment(id).catch(() => []),
        getEquipmentHourLogs(id).catch(() => []),
        getEquipmentHourCorrections(id).catch(() => []),
        supabase
          .from("repair_requests")
          .select("id, job_number, status, is_testing, technician_id")
          .eq("equipment_id", id)
          .not("status", "in", '("COMPLETED","CANCELLED")')
          .maybeSingle(),
        getEquipmentAlerts(id).catch(() => []),
        getEquipmentVidarbhaAdvisories(id).catch(() => []),
        getEquipmentExternalLogs(id).catch(() => []),
      ]);

      setE(equipmentData);
      setRecs(serviceData);
      setHourLogs(logsData);
      setHourCorrections(correctionsData);
      setAlerts(alertsData);
      setAdvisories(advisoriesData);
      setExtLogs(extLogsData);

      if (equipmentData) {
        const nextMaint: MaintenanceProfile =
          equipmentData.maintenance_profile === "THRESHER" ? "THRESHER" : "AUTO";
        setProfileCrop((equipmentData.primary_crop as PrimaryCrop) || "");
        setProfileMaintenance(nextMaint);
        setProfilePhoto(equipmentData.photo_url || null);
        setHoursInput(String(equipmentData.operating_hours ?? 0));
        setExtHours(String(equipmentData.operating_hours ?? 0));

        const resolvedProfile = resolveMaintenanceProfileClient(equipmentData.type, nextMaint);
        const rulesData = await getVerifiedRulesForProfile(resolvedProfile).catch(() => []);
        setVerifiedRules(rulesData);
      } else {
        setVerifiedRules([]);
      }

      if (activeRepairRes?.data) {
        setActiveRepair({
          id: activeRepairRes.data.job_number || activeRepairRes.data.id,
          status: activeRepairRes.data.status as RepairStatus,
          testing: activeRepairRes.data.is_testing,
          technicianId: activeRepairRes.data.technician_id,
        });
      } else {
        setActiveRepair(null);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Failed to load equipment details:", err);
      setError(msg || "Failed to load equipment details");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveProfile = async () => {
    if (!e || savingProfile) return;
    setSavingProfile(true);
    try {
      await updateEquipmentProfile(e.id, {
        primary_crop: profileCrop || null,
        photo_url: profilePhoto,
        maintenance_profile: profileMaintenance,
      });
      await evaluateEquipmentAlerts(e.id).catch(() => null);
      toast.success(t("phase15.equipmentProfile.profileSaved"));
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to update equipment profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRefreshAlerts = async () => {
    if (!e || refreshingAlerts) return;
    setRefreshingAlerts(true);
    try {
      await evaluateEquipmentAlerts(e.id);
      toast.success(t("phase15.preventiveAlerts.refreshedToast"));
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to refresh maintenance alerts");
    } finally {
      setRefreshingAlerts(false);
    }
  };

  const handleConfirmSnooze = async () => {
    if (!snoozingAlertId || savingSnooze) return;
    setSavingSnooze(true);
    try {
      await snoozeAlert(snoozingAlertId, snoozeDays, snoozeNote.trim() || null);
      toast.success(t("phase15.preventiveAlerts.snoozeSuccess"));
      setSnoozingAlertId(null);
      setSnoozeNote("");
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to snooze maintenance alert");
    } finally {
      setSavingSnooze(false);
    }
  };

  const handleExternalSubmit = async () => {
    if (!e || savingExtLog) return;
    const parsedMeter = extHours.trim() === "" ? NaN : Number(extHours.trim());
    if (!extDate) {
      toast.error("Please select a service date.");
      return;
    }
    if (!Number.isInteger(parsedMeter) || parsedMeter < 0 || parsedMeter > 100000) {
      toast.error("Meter hours must be a whole number between 0 and 100,000.");
      return;
    }
    if (extSummary.trim().length < 5) {
      toast.error("Please describe the work performed (at least 5 characters).");
      return;
    }

    setSavingExtLog(true);
    try {
      const res = await recordExternalMaintenance({
        equipmentId: e.id,
        serviceDate: extDate,
        meterHours: parsedMeter,
        workSummary: extSummary.trim(),
        ruleId: extRuleId || null,
        providerNote: extProviderNote.trim() || null,
      });
      if (res.meter_sync_skipped_historical) {
        toast.info(t("phase15.externalMaintenance.historicalConflictNote"));
      } else {
        toast.success(t("phase15.externalMaintenance.saveSuccess"));
      }
      setExtSummary("");
      setExtProviderNote("");
      setExtRuleId("");
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to log external maintenance");
    } finally {
      setSavingExtLog(false);
    }
  };

  const handleConfirmRemoveEquipment = async () => {
    if (!e || removingEquipment) return;
    setRemovingEquipment(true);
    try {
      const res = await deleteFarmerEquipment(e.id);
      toast.success(
        res.action === "ARCHIVED"
          ? t("phase15.equipmentRemoval.archivedToast")
          : t("phase15.equipmentRemoval.deletedToast"),
      );
      setShowRemoveDialog(false);
      await nav({ to: "/farmer/equipment" });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to remove machine");
    } finally {
      setRemovingEquipment(false);
    }
  };

  const startEditExternalLog = (log: ExternalMaintenanceLogRow) => {
    setEditingExtLogId(log.id);
    setEditExtDate(log.service_date);
    setEditExtHours(String(log.meter_hours_at_service ?? 0));
    setEditExtRuleId(log.rule_id || "");
    setEditExtSummary(log.work_summary || "");
    setEditExtProviderNote(log.provider_note || "");
  };

  const handleSaveExternalAmend = async () => {
    if (!editingExtLogId || savingExtEdit) return;
    const parsedMeter = editExtHours.trim() === "" ? NaN : Number(editExtHours.trim());
    if (!editExtDate) {
      toast.error("Please select a service date.");
      return;
    }
    if (!Number.isInteger(parsedMeter) || parsedMeter < 0 || parsedMeter > 100000) {
      toast.error("Meter hours must be a whole number between 0 and 100,000.");
      return;
    }
    if (editExtSummary.trim().length < 5) {
      toast.error("Please describe the work performed (at least 5 characters).");
      return;
    }

    setSavingExtEdit(true);
    try {
      await amendFarmerExternalMaintenance({
        logId: editingExtLogId,
        serviceDate: editExtDate,
        meterHours: parsedMeter,
        workSummary: editExtSummary.trim(),
        ruleId: editExtRuleId || null,
        providerNote: editExtProviderNote.trim() || null,
      });
      toast.success(t("phase15.externalMaintenance.amendSuccess"));
      setEditingExtLogId(null);
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to update external maintenance log");
    } finally {
      setSavingExtEdit(false);
    }
  };

  const handleDeleteExternalLog = async (logId: string) => {
    if (deletingExtLogId) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(t("phase15.externalMaintenance.deleteConfirm"))
    ) {
      return;
    }
    setDeletingExtLogId(logId);
    try {
      await deleteFarmerExternalMaintenance(logId);
      toast.success(t("phase15.externalMaintenance.deleteSuccess"));
      if (editingExtLogId === logId) {
        setEditingExtLogId(null);
      }
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to delete external maintenance log");
    } finally {
      setDeletingExtLogId(null);
    }
  };

  const parsedHours = hoursInput.trim() === "" ? NaN : Number(hoursInput.trim());
  const isDownwardCorrection =
    Boolean(e) &&
    Number.isInteger(parsedHours) &&
    parsedHours >= 0 &&
    parsedHours < (e?.operating_hours ?? 0);

  const handleHoursSubmit = async () => {
    if (!e || savingHours) return;
    if (!Number.isInteger(parsedHours) || parsedHours < 0 || parsedHours > 100000) {
      toast.error("Operating hours must be a whole number between 0 and 100,000.");
      return;
    }

    setSavingHours(true);
    try {
      if (isDownwardCorrection) {
        if (correctionReason.trim().length < 10) {
          toast.error("Please enter a downward correction reason (at least 10 characters).");
          setSavingHours(false);
          return;
        }
        await requestEquipmentHourCorrection({
          equipmentId: e.id,
          proposedHours: parsedHours,
          reason: correctionReason.trim(),
        });
        toast.success(t("phase15.hourLogging.correctionSuccess"));
        setCorrectionReason("");
      } else {
        await recordEquipmentHours({
          equipmentId: e.id,
          recordedHours: parsedHours,
          notes: hoursNotes.trim() || null,
        });
        await evaluateEquipmentAlerts(e.id).catch(() => null);
        toast.success(t("phase15.hourLogging.logSuccess"));
        setHoursNotes("");
      }
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to update operating hours");
    } finally {
      setSavingHours(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-5">
        <ContextualBack to={backTarget.to} label={backTarget.label} />
        <div className="py-12 text-center text-muted-foreground">Loading machine record…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <ContextualBack to={backTarget.to} label={backTarget.label} />
        <Card className="text-destructive">
          <p>Failed to load machine record: {error}</p>
          <button onClick={() => void loadData()} className={cn(btn.ghost, "mt-3")}>
            Retry
          </button>
        </Card>
      </div>
    );
  }

  if (!e) {
    return (
      <div className="space-y-5">
        <ContextualBack to={backTarget.to} label={backTarget.label} />
        <Card>
          <p>Machine not found.</p>
          {from === "repair" && repairId ? (
            <Link
              to="/farmer/repair/$id"
              params={{ id: repairId }}
              className={cn(btn.ghost, "mt-3")}
            >
              Back to {backTarget.label.toLowerCase()}
            </Link>
          ) : (
            <Link
              to={from === "home" ? "/farmer" : "/farmer/equipment"}
              className={cn(btn.ghost, "mt-3")}
            >
              Back to {backTarget.label.toLowerCase()}
            </Link>
          )}
        </Card>
      </div>
    );
  }

  const spend = recs.reduce((a, r) => a + Number(r.total_cost || 0), 0);
  const down = recs.reduce((a, r) => a + Number(r.downtime_hours || 0), 0);

  return (
    <div className="space-y-5">
      <ContextualBack to={backTarget.to} label={backTarget.label} />
      <div className="overflow-hidden rounded-2xl bg-soil text-soil-foreground">
        <div className="flex gap-4 p-5">
          {e.photo_url ? (
            <img src={e.photo_url} alt="" className="h-20 w-20 rounded-xl object-cover" />
          ) : (
            <span className="grid h-20 w-20 shrink-0 place-items-center rounded-xl bg-soil-foreground/10">
              <Tractor className="h-10 w-10" />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="font-mono text-xs uppercase tracking-widest opacity-60">
              {t(`equipmentTypes.${e.type}`)}
            </p>
            <h1 className="text-3xl font-extrabold">
              {e.make} {e.model}
            </h1>
            <p className="font-mono text-xs opacity-70">{e.serial_number}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {e.maintenance_profile === "THRESHER" && (
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                  {t("phase15.maintenanceProfile.thresherBadge")}
                </span>
              )}
              {e.primary_crop && (
                <span className="rounded-full bg-soil-foreground/15 px-2.5 py-0.5 text-[11px] font-semibold">
                  {t(`phase15.primaryCrops.${e.primary_crop}`)}
                </span>
              )}
              {e.is_immobile && (
                <span className="rounded-full bg-destructive px-2.5 py-0.5 text-[11px] font-semibold text-destructive-foreground">
                  {t("phase15.equipmentProfile.immobileBadge")}
                </span>
              )}
              {e.archived_at && (
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                  Archived
                </span>
              )}
            </div>
          </div>
          {!e.archived_at && (
            <button
              type="button"
              onClick={() => setShowRemoveDialog(true)}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-soil-foreground/20 bg-soil-foreground/10 px-3 text-xs font-semibold text-soil-foreground hover:bg-destructive hover:text-destructive-foreground"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {t("phase15.equipmentRemoval.button")}
            </button>
          )}
        </div>
        <div className="grid grid-cols-4 border-t border-soil-foreground/10 text-center">
          {[
            [t("equipment.yearLabel"), e.year ?? "—"],
            [t("equipment.hoursLabel"), (e.operating_hours ?? 0).toLocaleString("en-IN")],
            ["Spend", inr(spend)],
            ["Downtime", `${down}h`],
          ].map(([k, v]) => (
            <div key={String(k)} className="border-r border-soil-foreground/10 p-3 last:border-0">
              <p className="text-[10px] uppercase tracking-wider opacity-60">{k}</p>
              <p className="font-display text-lg font-bold">{v}</p>
            </div>
          ))}
        </div>
      </div>

      {activeRepair ? (
        <Link
          to="/farmer/repair/$id"
          params={{ id: activeRepair.id }}
          search={{ from: "equipment", equipmentId: e.id }}
          className="flex items-center gap-3 rounded-2xl border-2 border-destructive/40 bg-destructive/5 p-4"
        >
          <AlertTriangle className="h-6 w-6 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">
              {t("common.activeRepair")} <span className="font-mono">{activeRepair.id}</span>
            </p>
            <StatusPill r={activeRepair} audience="farmer" />
          </div>
          <ChevronRight className="h-5 w-5" />
        </Link>
      ) : (
        <Link
          to="/farmer/report-breakdown"
          search={{ equipment: e.id }}
          className={cn(btn.urgent, "w-full")}
        >
          <AlertTriangle className="h-6 w-6" /> {t("dashboard.reportBreakdownBtn")}
        </Link>
      )}

      {/* M1 + M2 Machine Profile (Primary Crop, Maintenance Profile & Photo) */}
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Tractor className="h-5 w-5 text-primary" />
          {t("phase15.equipmentProfile.title")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <Label>
              {t("phase15.primaryCrops.label")} ({t("phase15.primaryCrops.optional")})
            </Label>
            <select
              className={input}
              value={profileCrop}
              onChange={(ev) => setProfileCrop((ev.target.value as PrimaryCrop) || "")}
            >
              <option value="">{t("phase15.primaryCrops.notSet")}</option>
              {PRIMARY_CROPS.map((crop) => (
                <option key={crop} value={crop}>
                  {t(`phase15.primaryCrops.${crop}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>{t("phase15.maintenanceProfile.label")}</Label>
            <select
              className={input}
              value={profileMaintenance}
              onChange={(ev) => setProfileMaintenance(ev.target.value as MaintenanceProfile)}
            >
              {MAINTENANCE_PROFILES.map((mp) => (
                <option key={mp} value={mp}>
                  {mp === "THRESHER"
                    ? t("phase15.maintenanceProfile.thresher")
                    : t("phase15.maintenanceProfile.auto")}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <label className={cn(btn.ghost, "w-full cursor-pointer")}>
              <Camera className="h-4 w-4" />
              {profilePhoto ? "Photo ready ✓" : t("equipment.photoLabel")}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={async (ev) => {
                  const file = ev.target.files?.[0];
                  if (file) setProfilePhoto(await fileToSmallDataUrl(file));
                }}
              />
            </label>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("phase15.maintenanceProfile.helperText")}
        </p>
        <button
          type="button"
          disabled={savingProfile}
          onClick={() => void handleSaveProfile()}
          className={cn(btn.ghost, "w-full sm:w-auto disabled:opacity-50")}
        >
          {savingProfile
            ? t("phase15.equipmentProfile.savingProfile")
            : t("phase15.equipmentProfile.saveProfile")}
        </button>
      </Card>

      {/* M3 Curated Preventive Service Packages */}
      <PreventivePackagesCard
        equipment={e}
        alerts={alerts}
        hasActiveRepair={Boolean(activeRepair)}
        onBooked={loadData}
      />

      {/* M2 Preventive Maintenance Alerts Card */}
      <Card className="space-y-3 border-amber-500/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <ShieldAlert className="h-5 w-5 text-amber-600" />
              {t("phase15.preventiveAlerts.sectionTitle")}
            </h2>
            <p className="text-xs text-muted-foreground">
              {t("phase15.preventiveAlerts.sectionSubtitle")}
            </p>
          </div>
          <button
            type="button"
            disabled={refreshingAlerts}
            onClick={() => void handleRefreshAlerts()}
            className={cn(btn.ghost, "h-9 px-3 text-xs disabled:opacity-50")}
          >
            <RefreshCw className={cn("h-3.5 w-3.5", refreshingAlerts && "animate-spin")} />
            {refreshingAlerts
              ? t("phase15.preventiveAlerts.evaluatingBtn")
              : t("phase15.preventiveAlerts.evaluateBtn")}
          </button>
        </div>

        {alerts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            {verifiedRules.length === 0
              ? t("phase15.preventiveAlerts.dormantNotice")
              : t("phase15.preventiveAlerts.noDueAlerts")}
          </div>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => {
              const sevKey = alert.status as
                | "DUE_SOON"
                | "DUE"
                | "OVERDUE"
                | "SNOOZED"
                | "RESOLVED_TERRABYTE"
                | "RESOLVED_EXTERNAL";
              const isOverdue = alert.status === "OVERDUE";
              const isSnoozed = alert.status === "SNOOZED";
              const hoursDiff =
                alert.target_hours !== null ? alert.target_hours - (e.operating_hours ?? 0) : null;
              const isSnoozingThis = snoozingAlertId === alert.id;

              return (
                <div
                  key={alert.id}
                  className={cn(
                    "space-y-2 rounded-xl border p-3.5",
                    isOverdue
                      ? "border-destructive/40 bg-destructive/5"
                      : isSnoozed
                        ? "border-border bg-muted/40"
                        : "border-warning/40 bg-warning/10",
                  )}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold",
                            isOverdue
                              ? "bg-destructive text-destructive-foreground"
                              : isSnoozed
                                ? "bg-muted text-muted-foreground"
                                : alert.status === "DUE"
                                  ? "bg-amber-600 text-white"
                                  : "bg-warning/30 text-warning-foreground",
                          )}
                        >
                          {t(`phase15.preventiveAlerts.severity.${sevKey}`)}
                        </span>
                        {alert.rule?.rule_code && (
                          <span className="font-mono text-[11px] text-muted-foreground">
                            {alert.rule.rule_code}
                          </span>
                        )}
                      </div>
                      <h3 className="mt-1 font-bold text-foreground">
                        {alert.rule?.title_en || alert.rule_id}
                      </h3>
                      {alert.rule?.action_summary_en && (
                        <p className="text-xs text-muted-foreground">
                          {alert.rule.action_summary_en}
                        </p>
                      )}
                    </div>
                    {!isSnoozed && (
                      <button
                        type="button"
                        onClick={() => {
                          setSnoozingAlertId(isSnoozingThis ? null : alert.id);
                          setSnoozeDays(7);
                          setSnoozeNote("");
                        }}
                        className={cn(btn.ghost, "h-8 shrink-0 px-2.5 text-xs")}
                      >
                        <PauseCircle className="h-3.5 w-3.5" />
                        {t("phase15.preventiveAlerts.snoozeAction")}
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-3 font-mono text-[11px] text-muted-foreground">
                    {hoursDiff !== null && (
                      <span>
                        {hoursDiff > 0
                          ? t("phase15.preventiveAlerts.hoursRemaining", { hours: hoursDiff })
                          : t("phase15.preventiveAlerts.hoursOverdue", {
                              hours: Math.abs(hoursDiff),
                            })}
                      </span>
                    )}
                    {alert.target_hours !== null && (
                      <span>
                        {t("phase15.preventiveAlerts.targetMeter", {
                          hours: alert.target_hours,
                        })}
                      </span>
                    )}
                    {alert.target_date && (
                      <span>
                        {t("phase15.preventiveAlerts.targetDate", {
                          date: fmtDate(alert.target_date),
                        })}
                      </span>
                    )}
                    {isSnoozed && alert.snoozed_until && (
                      <span className="font-semibold text-foreground">
                        {t("phase15.preventiveAlerts.snoozedUntil", {
                          date: fmtDate(alert.snoozed_until),
                        })}
                      </span>
                    )}
                  </div>

                  {isSnoozingThis && (
                    <div className="mt-2 space-y-2 rounded-lg border border-border bg-background p-3">
                      <Label>{t("phase15.preventiveAlerts.snoozeDaysLabel")}</Label>
                      <div className="flex flex-wrap gap-2">
                        {([7, 14, 30] as const).map((daysOpt) => (
                          <button
                            key={daysOpt}
                            type="button"
                            onClick={() => setSnoozeDays(daysOpt)}
                            className={cn(
                              "rounded-lg border px-3 py-1 text-xs font-semibold",
                              snoozeDays === daysOpt
                                ? "border-primary bg-primary text-primary-foreground"
                                : "border-border bg-card text-foreground",
                            )}
                          >
                            {t(`phase15.preventiveAlerts.days${daysOpt}`)}
                          </button>
                        ))}
                      </div>
                      <div>
                        <Label>{t("phase15.preventiveAlerts.snoozeNoteLabel")}</Label>
                        <input
                          className={input}
                          maxLength={250}
                          placeholder={t("phase15.preventiveAlerts.snoozeNotePlaceholder")}
                          value={snoozeNote}
                          onChange={(ev) => setSnoozeNote(ev.target.value)}
                        />
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={savingSnooze}
                          onClick={() => void handleConfirmSnooze()}
                          className={cn(btn.primary, "h-8 px-3 text-xs disabled:opacity-50")}
                        >
                          {t("phase15.preventiveAlerts.confirmSnooze")}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSnoozingAlertId(null)}
                          className={cn(btn.ghost, "h-8 px-3 text-xs")}
                        >
                          {t("phase15.preventiveAlerts.cancelSnooze")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* M2 Vidarbha Seasonal & Crop Advisories Card */}
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Calendar className="h-5 w-5 text-primary" />
          {t("phase15.vidarbhaAdvisories.cardTitle")}
        </h2>
        {advisories.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            {t("phase15.vidarbhaAdvisories.dormantNotice")}
          </p>
        ) : (
          <div className="space-y-2.5">
            {advisories.map((adv) => (
              <div
                key={adv.id}
                className="space-y-1.5 rounded-xl border border-border bg-card p-3.5"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                    {t(`phase15.vidarbhaAdvisories.seasonLabels.${adv.season_window}`)}
                  </span>
                  {adv.core_peak_month === 8 && (
                    <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700">
                      {t("phase15.vidarbhaAdvisories.peakMonthTag")}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {t("phase15.vidarbhaAdvisories.cropScope")}:{" "}
                    {adv.applicable_crops.includes("ALL")
                      ? t("phase15.vidarbhaAdvisories.allCrops")
                      : adv.applicable_crops.join(", ")}
                  </span>
                </div>
                <h3 className="font-bold text-foreground">{adv.title_en}</h3>
                <p className="text-xs text-muted-foreground">{adv.summary_en}</p>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* M1 Operating Hours Logger & Downward Correction Request */}
      <Card className="space-y-3 border-primary/30">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Gauge className="h-5 w-5 text-primary" />
            {t("phase15.hourLogging.cardTitle")}
          </h2>
          <div className="text-right font-mono text-xs text-muted-foreground">
            {t("phase15.hourLogging.currentMeter")}:{" "}
            <strong className="text-foreground">{e.operating_hours} hrs</strong> ·{" "}
            {t("phase15.hourLogging.baselineHours")}:{" "}
            <strong className="text-foreground">{e.baseline_hours} hrs</strong>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>{t("phase15.hourLogging.hoursInputLabel")}</Label>
            <input
              className={input}
              inputMode="numeric"
              value={hoursInput}
              onChange={(ev) => setHoursInput(ev.target.value)}
            />
          </div>
          {!isDownwardCorrection && (
            <div>
              <Label>{t("phase15.hourLogging.notesLabel")}</Label>
              <input
                className={input}
                maxLength={250}
                placeholder={t("phase15.hourLogging.notesPlaceholder")}
                value={hoursNotes}
                onChange={(ev) => setHoursNotes(ev.target.value)}
              />
            </div>
          )}
        </div>

        {isDownwardCorrection && (
          <div className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 p-3">
            <p className="text-xs font-semibold text-warning-foreground">
              {t("phase15.hourLogging.correctionModeHint")}
            </p>
            <div>
              <Label>{t("phase15.hourLogging.correctionReasonLabel")}</Label>
              <textarea
                rows={2}
                maxLength={500}
                className={input}
                placeholder={t("phase15.hourLogging.correctionReasonPlaceholder")}
                value={correctionReason}
                onChange={(ev) => setCorrectionReason(ev.target.value)}
              />
            </div>
          </div>
        )}

        <button
          type="button"
          disabled={savingHours}
          onClick={() => void handleHoursSubmit()}
          className={cn(
            isDownwardCorrection ? btn.amber : btn.primary,
            "w-full sm:w-auto disabled:opacity-50",
          )}
        >
          {savingHours
            ? t("phase15.hourLogging.submittingButton")
            : isDownwardCorrection
              ? t("phase15.hourLogging.submitCorrectionButton")
              : t("phase15.hourLogging.submitButton")}
        </button>
      </Card>

      {/* M1 Operating-Hour Audit Ledger */}
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Clock className="h-5 w-5 text-primary" />
          {t("phase15.hourLogging.ledgerTitle")}
        </h2>
        {hourLogs.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("phase15.hourLogging.ledgerEmpty")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-xs">
              <thead className="border-b border-border text-left font-mono uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">{t("phase15.hourLogging.dateCol")}</th>
                  <th className="py-2 pr-3">{t("phase15.hourLogging.previousCol")}</th>
                  <th className="py-2 pr-3">{t("phase15.hourLogging.recordedCol")}</th>
                  <th className="py-2 pr-3">{t("phase15.hourLogging.sourceCol")}</th>
                  <th className="py-2 pr-3">{t("phase15.hourLogging.roleCol")}</th>
                  <th className="py-2">{t("phase15.hourLogging.notesCol")}</th>
                </tr>
              </thead>
              <tbody>
                {hourLogs.map((log) => (
                  <tr key={log.id} className="border-b border-border/50 last:border-0">
                    <td className="py-2 pr-3 font-mono">{fmtDate(log.created_at)}</td>
                    <td className="py-2 pr-3 font-mono">{log.previous_hours}</td>
                    <td className="py-2 pr-3 font-mono font-bold text-foreground">
                      {log.recorded_hours}
                    </td>
                    <td className="py-2 pr-3 font-mono text-[11px]">{log.entry_type}</td>
                    <td className="py-2 pr-3 capitalize">{log.submitted_by_role}</td>
                    <td className="py-2 text-muted-foreground">{log.notes || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* M1 Correction & Moderation History */}
      {hourCorrections.length > 0 && (
        <Card className="space-y-3">
          <h2 className="text-lg font-bold">{t("phase15.hourLogging.correctionsTitle")}</h2>
          <div className="space-y-2 text-xs">
            {hourCorrections.map((corr) => (
              <div
                key={corr.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3"
              >
                <div className="space-y-0.5">
                  <p className="font-mono font-bold">
                    {corr.current_hours_at_request} -&gt; {corr.proposed_hours} hrs
                    {corr.moderation_category ? ` · ${corr.moderation_category}` : ""}
                  </p>
                  <p className="text-muted-foreground">{corr.reason}</p>
                  {corr.review_note && (
                    <p className="italic text-muted-foreground">Note: {corr.review_note}</p>
                  )}
                </div>
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold",
                    corr.status === "APPROVED"
                      ? "bg-success/15 text-success"
                      : corr.status === "REJECTED"
                        ? "bg-destructive/15 text-destructive"
                        : "bg-warning/20 text-warning-foreground",
                  )}
                >
                  {corr.status}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* M2 External Maintenance Self-Log Form & History */}
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Wrench className="h-5 w-5 text-primary" />
            {t("phase15.externalMaintenance.cardTitle")}
          </h2>
          <span className="rounded-full border border-border bg-muted px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            {t("phase15.externalMaintenance.unverifiedBadge")}
          </span>
        </div>

        <div className="space-y-3 rounded-xl border border-border bg-muted/25 p-3.5">
          <h3 className="text-sm font-bold">{t("phase15.externalMaintenance.formTitle")}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{t("phase15.externalMaintenance.serviceDateLabel")}</Label>
              <input
                type="date"
                max={todayIso}
                className={input}
                value={extDate}
                onChange={(ev) => setExtDate(ev.target.value)}
              />
            </div>
            <div>
              <Label>{t("phase15.externalMaintenance.meterHoursLabel")}</Label>
              <input
                className={input}
                inputMode="numeric"
                value={extHours}
                onChange={(ev) => setExtHours(ev.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{t("phase15.externalMaintenance.ruleSelectLabel")}</Label>
              <select
                className={input}
                value={extRuleId}
                onChange={(ev) => setExtRuleId(ev.target.value)}
              >
                <option value="">{t("phase15.externalMaintenance.ruleNoneOption")}</option>
                {verifiedRules.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.title_en}
                    {rule.interval_hours ? ` (${rule.interval_hours}h)` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label>{t("phase15.externalMaintenance.providerNoteLabel")}</Label>
              <input
                className={input}
                maxLength={250}
                placeholder={t("phase15.externalMaintenance.providerNotePlaceholder")}
                value={extProviderNote}
                onChange={(ev) => setExtProviderNote(ev.target.value)}
              />
            </div>
          </div>

          <div>
            <Label>{t("phase15.externalMaintenance.workSummaryLabel")}</Label>
            <textarea
              rows={2}
              maxLength={500}
              className={input}
              placeholder={t("phase15.externalMaintenance.workSummaryPlaceholder")}
              value={extSummary}
              onChange={(ev) => setExtSummary(ev.target.value)}
            />
          </div>

          <button
            type="button"
            disabled={savingExtLog}
            onClick={() => void handleExternalSubmit()}
            className={cn(btn.primary, "w-full sm:w-auto disabled:opacity-50")}
          >
            {savingExtLog
              ? t("phase15.externalMaintenance.submittingButton")
              : t("phase15.externalMaintenance.submitButton")}
          </button>
        </div>

        {extLogs.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("phase15.externalMaintenance.emptyHistory")}
          </p>
        ) : (
          <div className="space-y-2.5">
            {extLogs.map((log) => (
              <div key={log.id} className="space-y-1.5 rounded-xl border border-border p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono font-bold text-foreground">
                    {fmtDate(log.service_date)} ·{" "}
                    {(log.meter_hours_at_service ?? 0).toLocaleString("en-IN")} hrs
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {t("phase15.externalMaintenance.unverifiedBadge")}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold",
                        log.meter_sync_status === "HISTORICAL_CONFLICT_RETAINED"
                          ? "bg-warning/20 text-warning-foreground"
                          : "bg-primary/10 text-primary",
                      )}
                    >
                      {t(`phase15.externalMaintenance.syncStatusLabels.${log.meter_sync_status}`)}
                    </span>
                  </div>
                </div>
                <p className="text-sm text-foreground">{log.work_summary}</p>
                {log.provider_note && (
                  <p className="italic text-muted-foreground">{log.provider_note}</p>
                )}
                {log.meter_sync_status === "HISTORICAL_CONFLICT_RETAINED" && (
                  <p className="rounded-lg bg-warning/15 p-2 text-[11px] font-medium text-warning-foreground">
                    <b>{t("phase15.externalMaintenance.historicalConflictTitle")}:</b>{" "}
                    {t("phase15.externalMaintenance.historicalConflictNote")}
                  </p>
                )}
                {!e.archived_at && log.verification_status === "FARMER_REPORTED_UNVERIFIED" && (
                  <div className="pt-1">
                    {editingExtLogId === log.id ? (
                      <div className="mt-2 space-y-2.5 rounded-lg border border-border bg-muted/30 p-3">
                        <p className="font-semibold text-foreground">
                          {t("phase15.externalMaintenance.editTitle")}
                        </p>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <div>
                            <Label>{t("phase15.externalMaintenance.serviceDateLabel")}</Label>
                            <input
                              type="date"
                              max={todayIso}
                              className={cn(input, "h-9 text-xs")}
                              value={editExtDate}
                              onChange={(ev) => setEditExtDate(ev.target.value)}
                            />
                          </div>
                          <div>
                            <Label>{t("phase15.externalMaintenance.meterHoursLabel")}</Label>
                            <input
                              className={cn(input, "h-9 text-xs")}
                              inputMode="numeric"
                              value={editExtHours}
                              onChange={(ev) => setEditExtHours(ev.target.value)}
                            />
                          </div>
                        </div>
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <div>
                            <Label>{t("phase15.externalMaintenance.ruleSelectLabel")}</Label>
                            <select
                              className={cn(input, "h-9 text-xs")}
                              value={editExtRuleId}
                              onChange={(ev) => setEditExtRuleId(ev.target.value)}
                            >
                              <option value="">
                                {t("phase15.externalMaintenance.ruleNoneOption")}
                              </option>
                              {verifiedRules.map((rule) => (
                                <option key={rule.id} value={rule.id}>
                                  {rule.title_en}
                                  {rule.interval_hours ? ` (${rule.interval_hours}h)` : ""}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <Label>{t("phase15.externalMaintenance.providerNoteLabel")}</Label>
                            <input
                              className={cn(input, "h-9 text-xs")}
                              maxLength={250}
                              value={editExtProviderNote}
                              onChange={(ev) => setEditExtProviderNote(ev.target.value)}
                            />
                          </div>
                        </div>
                        <div>
                          <Label>{t("phase15.externalMaintenance.workSummaryLabel")}</Label>
                          <textarea
                            rows={2}
                            maxLength={500}
                            className={cn(input, "text-xs")}
                            value={editExtSummary}
                            onChange={(ev) => setEditExtSummary(ev.target.value)}
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={savingExtEdit}
                            onClick={() => void handleSaveExternalAmend()}
                            className={cn(btn.primary, "h-8 px-3 text-xs disabled:opacity-50")}
                          >
                            {savingExtEdit
                              ? t("phase15.externalMaintenance.savingEditButton")
                              : t("phase15.externalMaintenance.saveEditButton")}
                          </button>
                          <button
                            type="button"
                            disabled={savingExtEdit}
                            onClick={() => setEditingExtLogId(null)}
                            className={cn(btn.ghost, "h-8 px-3 text-xs")}
                          >
                            {t("phase15.externalMaintenance.cancelEditButton")}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => startEditExternalLog(log)}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-border px-2.5 text-[11px] font-semibold hover:bg-muted"
                        >
                          <Pencil className="h-3 w-3" />
                          {t("phase15.externalMaintenance.editButton")}
                        </button>
                        <button
                          type="button"
                          disabled={deletingExtLogId === log.id}
                          onClick={() => void handleDeleteExternalLog(log.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-destructive/30 px-2.5 text-[11px] font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          {t("phase15.externalMaintenance.deleteButton")}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <div>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xl font-bold">{t("equipment.serviceHistoryTitle")}</h2>
        </div>
        {recs.length === 0 && (
          <Card className="text-sm text-muted-foreground">{t("equipment.noHistoryYet")}</Card>
        )}
        <ol className="relative space-y-4 border-l-2 border-primary/30 pl-5">
          {recs.map((r) => (
            <li key={r.id} className="relative">
              <span className="absolute -left-[27px] top-5 h-3 w-3 rounded-full border-2 border-background bg-primary" />
              <Card>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-lg font-bold">{r.service_type}</h3>
                  <span className="font-mono text-sm">{fmtDate(r.service_date)}</span>
                </div>
                <p className="text-sm text-muted-foreground">
                  {r.issue_description} · at {(r.operating_hours ?? 0).toLocaleString("en-IN")} hrs
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                  <div>
                    <Label>Total</Label>
                    <p className="font-bold">{inr(Number(r.total_cost || 0))}</p>
                  </div>
                  <div>
                    <Label>Labour</Label>
                    <p>{inr(Number(r.labour_cost || 0))}</p>
                  </div>
                  <div>
                    <Label>Downtime</Label>
                    <p>{r.downtime_hours} h</p>
                  </div>
                  <div>
                    <Label>Invoice</Label>
                    <p className="flex items-center gap-1 font-mono text-xs">
                      <FileText className="h-3 w-3" />
                      {r.invoice_reference}
                    </p>
                  </div>
                </div>
                <div className="mt-3">
                  <Label>Parts replaced</Label>
                  <p className="text-sm">
                    {r.parts_replaced && r.parts_replaced.length > 0
                      ? r.parts_replaced.join(", ")
                      : "None"}
                  </p>
                </div>
                <div className="mt-3">
                  <Label>Technician</Label>
                  <p className="text-sm">
                    {r.technician_name} · {r.workshop_name}
                  </p>
                </div>
                {r.technician_notes && (
                  <p className="mt-3 text-sm italic text-muted-foreground">
                    "{r.technician_notes}"
                  </p>
                )}
                {r.maintenance_advice && (
                  <p className="mt-3 rounded-lg bg-primary/8 p-2 text-sm">
                    <b>Advice:</b> {r.maintenance_advice}
                  </p>
                )}
              </Card>
            </li>
          ))}
        </ol>
      </div>

      <AlertDialog open={showRemoveDialog} onOpenChange={setShowRemoveDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("phase15.equipmentRemoval.dialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {activeRepair
                ? t("phase15.equipmentRemoval.activeRepairBlocked")
                : recs.length > 0 || extLogs.length > 0
                  ? t("phase15.equipmentRemoval.dialogBodyHistory")
                  : t("phase15.equipmentRemoval.dialogBodyClean")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingEquipment}>
              {t("phase15.equipmentRemoval.cancelButton")}
            </AlertDialogCancel>
            {!activeRepair && (
              <button
                type="button"
                disabled={removingEquipment}
                onClick={() => void handleConfirmRemoveEquipment()}
                className={cn(btn.urgent, "h-10 px-4 text-sm font-semibold disabled:opacity-50")}
              >
                {removingEquipment
                  ? t("phase15.equipmentRemoval.deletingButton")
                  : recs.length > 0 || extLogs.length > 0
                    ? t("phase15.equipmentRemoval.confirmArchiveButton")
                    : t("phase15.equipmentRemoval.confirmDeleteButton")}
              </button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
