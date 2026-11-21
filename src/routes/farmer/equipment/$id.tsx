import { createFileRoute, Link } from "@tanstack/react-router";
import { AlertTriangle, Camera, ChevronRight, Clock, FileText, Gauge, Tractor } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { btn, Card, ContextualBack, input, Label, StatusPill } from "@/components/tb";
import {
  getEquipmentById,
  getEquipmentHourCorrections,
  getEquipmentHourLogs,
  PRIMARY_CROPS,
  recordEquipmentHours,
  requestEquipmentHourCorrection,
  updateEquipmentProfile,
  type EquipmentRow,
  type HourCorrectionRow,
  type HourLogRow,
  type PrimaryCrop,
} from "@/lib/services/equipment";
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

  // M1: Farmer profile edit state (strictly column-scoped to primary_crop & photo_url)
  const [profileCrop, setProfileCrop] = useState<PrimaryCrop | "">("");
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // M1: Operating-hour logging & downward correction request state
  const [hoursInput, setHoursInput] = useState("");
  const [hoursNotes, setHoursNotes] = useState("");
  const [correctionReason, setCorrectionReason] = useState("");
  const [savingHours, setSavingHours] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [equipmentData, serviceData, logsData, correctionsData, activeRepairRes] =
        await Promise.all([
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
        ]);

      setE(equipmentData);
      setRecs(serviceData);
      setHourLogs(logsData);
      setHourCorrections(correctionsData);

      if (equipmentData) {
        setProfileCrop((equipmentData.primary_crop as PrimaryCrop) || "");
        setProfilePhoto(equipmentData.photo_url || null);
        setHoursInput(String(equipmentData.operating_hours ?? 0));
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
      });
      toast.success(t("phase15.equipmentProfile.profileSaved"));
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to update equipment profile");
    } finally {
      setSavingProfile(false);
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
            </div>
          </div>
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

      {/* M1 Machine Profile (Primary Crop + Photo) */}
      <Card className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Tractor className="h-5 w-5 text-primary" />
          {t("phase15.equipmentProfile.title")}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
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
    </div>
  );
}
