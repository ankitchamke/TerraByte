import { createFileRoute, Link } from "@tanstack/react-router";
import { Camera, Plus, Tractor, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { btn, Card, ContextualBack, input, Label } from "@/components/tb";
import {
  createEquipment,
  getFarmerEquipment,
  MAINTENANCE_PROFILES,
  PRIMARY_CROPS,
  type EquipmentRow,
  type EquipmentType,
  type MaintenanceProfile,
  type PrimaryCrop,
} from "@/lib/services/equipment";
import {
  getFleetDueAlertCounts,
  type FleetAlertCountSummary,
} from "@/lib/services/preventive-maintenance";
import { supabase } from "@/integrations/supabase/client";
import { fileToSmallDataUrl } from "@/lib/image";
import { meta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";

export const Route = createFileRoute("/farmer/equipment/")({
  head: () => meta("My equipment", "Register and manage your agricultural machines."),
  component: EquipmentList,
});

const TYPES: EquipmentType[] = ["Tractor", "Harvester", "Power Tiller", "Pump", "Sprayer"];
const schema = z.object({
  make: z.string().trim().min(2, "Enter manufacturer").max(40),
  model: z.string().trim().min(1, "Enter model").max(40),
  year: z.number().int().min(1980).max(2026),
  serial: z.string().trim().min(3, "Enter serial / chassis no.").max(40),
  hours: z.number().int().min(0).max(100000),
});

function EquipmentList() {
  const { t } = useTranslation();
  const [eq, setEq] = useState<EquipmentRow[]>([]);
  const [serviceCounts, setServiceCounts] = useState<Record<string, number>>({});
  const [alertCounts, setAlertCounts] = useState<Record<string, FleetAlertCountSummary>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({
    type: "Tractor" as EquipmentType,
    make: "",
    model: "",
    year: "2022",
    serial: "",
    hours: "0",
    photo: "",
    primary_crop: "" as PrimaryCrop | "",
    maintenance_profile: "AUTO" as MaintenanceProfile,
  });

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const equipmentData = await getFarmerEquipment();
      setEq(equipmentData);

      // Load service record counts and compact preventive alert counts concurrently
      if (equipmentData.length > 0) {
        const eqIds = equipmentData.map((item) => item.id);
        const [{ data: recsData }, fleetCounts] = await Promise.all([
          supabase.from("service_history").select("equipment_id").in("equipment_id", eqIds),
          getFleetDueAlertCounts(eqIds).catch(() => ({})),
        ]);

        setAlertCounts(fleetCounts);
        if (recsData) {
          const counts: Record<string, number> = {};
          for (const item of recsData) {
            counts[item.equipment_id] = (counts[item.equipment_id] || 0) + 1;
          }
          setServiceCounts(counts);
        }
      } else {
        setServiceCounts({});
        setAlertCounts({});
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Failed to load equipment:", err);
      setError(msg || "Failed to load equipment");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const save = async () => {
    const p = schema.safeParse({ ...f, year: Number(f.year), hours: Number(f.hours) });
    if (!p.success) {
      toast.error(p.error.issues[0]?.message ?? "Check the form");
      return;
    }
    setSaving(true);
    try {
      await createEquipment({
        type: f.type,
        make: p.data.make,
        model: p.data.model,
        year: p.data.year,
        serial_number: p.data.serial,
        operating_hours: p.data.hours,
        photo_url: f.photo || null,
        primary_crop: f.primary_crop || null,
        maintenance_profile: f.maintenance_profile,
      });
      toast.success(`${p.data.make} ${p.data.model} registered`);
      setOpen(false);
      setF({
        type: "Tractor",
        make: "",
        model: "",
        year: "2022",
        serial: "",
        hours: "0",
        photo: "",
        primary_crop: "",
        maintenance_profile: "AUTO",
      });
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg || "Failed to register machine");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <ContextualBack to="/farmer" label={t("common.backToHome")} />
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold">{t("equipment.title")}</h1>
        <button onClick={() => setOpen(!open)} className={btn.primary}>
          {open ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {open ? t("common.close") : t("equipment.addBtn")}
        </button>
      </div>
      {open && (
        <Card className="space-y-4">
          <div>
            <Label>{t("equipment.typeLabel")}</Label>
            <div className="flex flex-wrap gap-2">
              {TYPES.map((typeKey) => (
                <button
                  key={typeKey}
                  onClick={() => setF({ ...f, type: typeKey })}
                  className={cn(
                    "h-11 rounded-xl border-2 px-4 text-sm font-semibold",
                    f.type === typeKey
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border",
                  )}
                >
                  {t(`equipmentTypes.${typeKey}`)}
                </button>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label>{t("equipment.makeLabel")}</Label>
              <input
                className={input}
                placeholder={t("equipment.makePlaceholder")}
                value={f.make}
                onChange={(e) => setF({ ...f, make: e.target.value })}
              />
            </div>
            <div>
              <Label>{t("equipment.modelLabel")}</Label>
              <input
                className={input}
                placeholder={t("equipment.modelPlaceholder")}
                value={f.model}
                onChange={(e) => setF({ ...f, model: e.target.value })}
              />
            </div>
            <div>
              <Label>{t("equipment.yearLabel")}</Label>
              <input
                className={input}
                inputMode="numeric"
                value={f.year}
                onChange={(e) => setF({ ...f, year: e.target.value })}
              />
            </div>
            <div>
              <Label>{t("equipment.hoursLabel")}</Label>
              <input
                className={input}
                inputMode="numeric"
                value={f.hours}
                onChange={(e) => setF({ ...f, hours: e.target.value })}
              />
            </div>
            <div>
              <Label>{t("equipment.serialLabel")}</Label>
              <input
                className={input}
                placeholder={t("equipment.serialPlaceholder")}
                value={f.serial}
                onChange={(e) => setF({ ...f, serial: e.target.value })}
              />
            </div>
            <div>
              <Label>
                {t("phase15.primaryCrops.label")} ({t("phase15.primaryCrops.optional")})
              </Label>
              <select
                className={input}
                value={f.primary_crop}
                onChange={(e) =>
                  setF({ ...f, primary_crop: (e.target.value as PrimaryCrop) || "" })
                }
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
                value={f.maintenance_profile}
                onChange={(e) =>
                  setF({ ...f, maintenance_profile: e.target.value as MaintenanceProfile })
                }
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
          </div>
          <label className={cn(btn.ghost, "w-full cursor-pointer")}>
            <Camera className="h-4 w-4" /> {f.photo ? "Photo added ✓" : t("equipment.photoLabel")}
            <input
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (file) setF({ ...f, photo: await fileToSmallDataUrl(file) });
              }}
            />
          </label>
          <button disabled={saving} onClick={save} className={cn(btn.primary, "w-full")}>
            {saving ? t("equipment.btnSaving") : t("equipment.btnSaveMachine")}
          </button>
        </Card>
      )}

      {loading ? (
        <div className="py-12 text-center text-muted-foreground">
          {t("dashboard.loadingMachines")}
        </div>
      ) : error ? (
        <Card className="text-destructive">
          <p>Failed to load equipment: {error}</p>
          <button onClick={() => void loadData()} className={cn(btn.ghost, "mt-3")}>
            Retry
          </button>
        </Card>
      ) : eq.length === 0 ? (
        <Card className="py-8 text-center text-muted-foreground">
          <Tractor className="mx-auto mb-2 h-10 w-10 opacity-40" />
          <p className="font-semibold text-foreground">{t("dashboard.noMachinesYet")}</p>
          <p className="mt-1 text-sm">{t("equipment.subtitle")}</p>
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {eq.map((e) => {
            const recs = serviceCounts[e.id] ?? 0;
            const alertSummary = alertCounts[e.id];
            return (
              <Link
                key={e.id}
                to="/farmer/equipment/$id"
                params={{ id: e.id }}
                search={{ from: "list" }}
                className="rounded-2xl border border-border bg-card p-5 hover:border-primary/50"
              >
                <div className="flex items-start justify-between gap-2">
                  {e.photo_url ? (
                    <img src={e.photo_url} alt="" className="h-16 w-16 rounded-xl object-cover" />
                  ) : (
                    <span className="grid h-16 w-16 place-items-center rounded-xl bg-muted">
                      <Tractor className="h-8 w-8 text-muted-foreground" />
                    </span>
                  )}
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs font-semibold",
                      e.status === "Operational"
                        ? "bg-success/15 text-success"
                        : "bg-destructive/15 text-destructive",
                    )}
                  >
                    {e.status === "Operational" ? t("common.operational") : t("common.broken")}
                  </span>
                </div>
                <h2 className="mt-3 text-xl font-bold">
                  {e.make} {e.model}
                </h2>
                <p className="text-sm text-muted-foreground">
                  {t(`equipmentTypes.${e.type}`)} · {e.year ?? "—"} ·{" "}
                  {(e.operating_hours ?? 0).toLocaleString("en-IN")} {t("common.hrs")}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {e.maintenance_profile === "THRESHER" && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                      {t("phase15.maintenanceProfile.thresherBadge")}
                    </span>
                  )}
                  {e.primary_crop && (
                    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground">
                      {t(`phase15.primaryCrops.${e.primary_crop}`)}
                    </span>
                  )}
                  {e.is_immobile && (
                    <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-[11px] font-semibold text-destructive">
                      {t("phase15.equipmentProfile.immobileBadge")}
                    </span>
                  )}
                  {alertSummary && alertSummary.dueCount > 0 && (
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        alertSummary.overdueCount > 0
                          ? "bg-destructive/15 text-destructive"
                          : "bg-warning/20 text-warning-foreground",
                      )}
                    >
                      {t("phase15.preventiveAlerts.dueBadge", { count: alertSummary.dueCount })}
                    </span>
                  )}
                </div>
                <p className="mt-2 font-mono text-xs text-muted-foreground">
                  {recs} {t("dashboard.serviceHistory")}
                </p>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
