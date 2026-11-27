import { createFileRoute } from "@tanstack/react-router";
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sprout,
  Trash2,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Card, ContextualBack, Label, input } from "@/components/tb";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { Json } from "@/integrations/supabase/types";
import { meta } from "@/lib/seo";
import {
  adminDeleteCatalogItem,
  adminSaveChecklistTemplate,
  adminSavePreventivePackage,
  adminSavePreventiveRule,
  adminSaveVidarbhaAdvisory,
  fetchAdminCatalogData,
  type AdminCatalogSnapshot,
  type ChecklistTemplateRow,
  type MaintenanceProfileType,
  type PreventiveRuleRow,
  type PreventiveServicePackageRow,
  type SeasonAffinityType,
  type SeasonWindowType,
  type VidarbhaAdvisoryRow,
} from "@/lib/services/admin-catalog";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/catalog")({
  head: () =>
    meta(
      "Preventive Catalog Manager",
      "Create, verify, and publish preventive maintenance rules, Vidarbha advisories, service packages, and checklists.",
    ),
  component: AdminCatalogPage,
});

const PROFILES: MaintenanceProfileType[] = [
  "Tractor",
  "Harvester",
  "Power Tiller",
  "Pump",
  "Sprayer",
  "Thresher",
];
const SEASONS: SeasonAffinityType[] = [
  "ALL_SEASON",
  "PRE_KHARIF",
  "MID_SEASON",
  "HARVEST_PRE_RABI",
];
const WINDOWS: SeasonWindowType[] = ["PRE_KHARIF", "MID_SEASON", "HARVEST_PRE_RABI"];

function AdminCatalogPage() {
  const [catalog, setCatalog] = useState<AdminCatalogSnapshot>({
    rules: [],
    advisories: [],
    packages: [],
    checklistTemplates: [],
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Rule form state
  const [editRuleId, setEditRuleId] = useState<string | null>(null);
  const [ruleCode, setRuleCode] = useState("");
  const [ruleProfile, setRuleProfile] = useState<MaintenanceProfileType>("Tractor");
  const [ruleTitle, setRuleTitle] = useState("");
  const [ruleSummary, setRuleSummary] = useState("");
  const [ruleIntervalHours, setRuleIntervalHours] = useState("250");
  const [ruleDueSoonHours, setRuleDueSoonHours] = useState("25");
  const [ruleOverdueHours, setRuleOverdueHours] = useState("25");
  const [ruleMaxDays, setRuleMaxDays] = useState("180");
  const [ruleDueSoonDays, setRuleDueSoonDays] = useState("14");
  const [ruleOverdueDays, setRuleOverdueDays] = useState("14");
  const [ruleSeason, setRuleSeason] = useState<SeasonAffinityType>("ALL_SEASON");
  const [ruleRef, setRuleRef] = useState("");
  const [ruleVerified, setRuleVerified] = useState(true);
  const [ruleActive, setRuleActive] = useState(true);

  // Advisory form state
  const [editAdvId, setEditAdvId] = useState<string | null>(null);
  const [advCode, setAdvCode] = useState("");
  const [advWindow, setAdvWindow] = useState<SeasonWindowType>("PRE_KHARIF");
  const [advProfile, setAdvProfile] = useState<MaintenanceProfileType>("Tractor");
  const [advCrops, setAdvCrops] = useState("Cotton, Soybean");
  const [advTitle, setAdvTitle] = useState("");
  const [advSummary, setAdvSummary] = useState("");
  const [advPriority, setAdvPriority] = useState("10");
  const [advRef, setAdvRef] = useState("");
  const [advValidated, setAdvValidated] = useState(true);
  const [advActive, setAdvActive] = useState(true);

  // Package form state
  const [editPkgId, setEditPkgId] = useState<string | null>(null);
  const [pkgCode, setPkgCode] = useState("");
  const [pkgProfile, setPkgProfile] = useState<MaintenanceProfileType>("Tractor");
  const [pkgTitle, setPkgTitle] = useState("");
  const [pkgDescription, setPkgDescription] = useState("");
  const [pkgTurnaround, setPkgTurnaround] = useState("4-6 hours");
  const [pkgSeason, setPkgSeason] = useState<SeasonAffinityType>("ALL_SEASON");
  const [pkgRuleIds, setPkgRuleIds] = useState<string[]>([]);
  const [pkgScopeText, setPkgScopeText] = useState("Engine oil change\nPrimary fuel filter check");
  const [pkgChecklistText, setPkgChecklistText] = useState(
    "oil_change | Engine | Drain & replace engine oil",
  );
  const [pkgActive, setPkgActive] = useState(true);

  // Checklist template form state
  const [editTplId, setEditTplId] = useState<string | null>(null);
  const [tplCode, setTplCode] = useState("");
  const [tplProfile, setTplProfile] = useState<MaintenanceProfileType>("Tractor");
  const [tplReqType, setTplReqType] = useState<"BREAKDOWN" | "PREVENTIVE">("BREAKDOWN");
  const [tplTitle, setTplTitle] = useState("");
  const [tplItemsText, setTplItemsText] = useState(
    "eng_oil_level | Engine | Check engine oil level & contamination | required\nbelt_tension | Cooling | Inspect alternator & fan belt tension | required",
  );
  const [tplRef, setTplRef] = useState("");
  const [tplVerified, setTplVerified] = useState(true);
  const [tplActive, setTplActive] = useState(true);

  const loadCatalog = useCallback(async () => {
    try {
      setLoading(true);
      const data = await fetchAdminCatalogData();
      setCatalog(data);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to load catalog");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const matchingActiveRules = useMemo(
    () =>
      catalog.rules.filter(
        (r) => r.maintenance_profile === pkgProfile && r.is_active && r.source_verified,
      ),
    [catalog.rules, pkgProfile],
  );

  const parseNullableInt = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isInteger(n) ? n : null;
  };

  const resetRuleForm = () => {
    setEditRuleId(null);
    setRuleCode("");
    setRuleProfile("Tractor");
    setRuleTitle("");
    setRuleSummary("");
    setRuleIntervalHours("250");
    setRuleDueSoonHours("25");
    setRuleOverdueHours("25");
    setRuleMaxDays("180");
    setRuleDueSoonDays("14");
    setRuleOverdueDays("14");
    setRuleSeason("ALL_SEASON");
    setRuleRef("");
    setRuleVerified(true);
    setRuleActive(true);
  };

  const handleSaveRule = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await adminSavePreventiveRule({
        id: editRuleId,
        ruleCode: ruleCode.trim(),
        maintenanceProfile: ruleProfile,
        titleEn: ruleTitle.trim(),
        actionSummaryEn: ruleSummary.trim(),
        intervalHours: parseNullableInt(ruleIntervalHours),
        dueSoonHours: parseNullableInt(ruleIntervalHours)
          ? parseNullableInt(ruleDueSoonHours)
          : null,
        overdueGraceHours: parseNullableInt(ruleIntervalHours)
          ? parseNullableInt(ruleOverdueHours)
          : null,
        maxDaysFallback: parseNullableInt(ruleMaxDays),
        dueSoonDays: parseNullableInt(ruleMaxDays) ? parseNullableInt(ruleDueSoonDays) : null,
        overdueGraceDays: parseNullableInt(ruleMaxDays) ? parseNullableInt(ruleOverdueDays) : null,
        seasonAffinity: ruleSeason,
        sourceReference: ruleRef.trim(),
        sourceVerified: ruleVerified,
        isActive: ruleActive,
      });
      toast.success(editRuleId ? "Preventive rule updated." : "Preventive rule created.");
      resetRuleForm();
      await loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save rule");
    } finally {
      setBusy(false);
    }
  };

  const loadRuleIntoForm = (r: PreventiveRuleRow) => {
    setEditRuleId(r.id);
    setRuleCode(r.rule_code);
    setRuleProfile(r.maintenance_profile as MaintenanceProfileType);
    setRuleTitle(r.title_en);
    setRuleSummary(r.action_summary_en);
    setRuleIntervalHours(r.interval_hours !== null ? String(r.interval_hours) : "");
    setRuleDueSoonHours(r.due_soon_hours !== null ? String(r.due_soon_hours) : "");
    setRuleOverdueHours(r.overdue_grace_hours !== null ? String(r.overdue_grace_hours) : "");
    setRuleMaxDays(r.max_days_fallback !== null ? String(r.max_days_fallback) : "");
    setRuleDueSoonDays(r.due_soon_days !== null ? String(r.due_soon_days) : "");
    setRuleOverdueDays(r.overdue_grace_days !== null ? String(r.overdue_grace_days) : "");
    setRuleSeason((r.season_affinity as SeasonAffinityType) || "ALL_SEASON");
    setRuleRef(r.source_reference);
    setRuleVerified(r.source_verified);
    setRuleActive(r.is_active);
  };

  const handleSaveAdvisory = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const crops = advCrops
        .split(",")
        .map((c) => c.trim())
        .filter(Boolean);
      await adminSaveVidarbhaAdvisory({
        id: editAdvId,
        advisoryCode: advCode.trim(),
        seasonWindow: advWindow,
        maintenanceProfile: advProfile,
        applicableCrops: crops.length > 0 ? crops : ["ALL"],
        titleEn: advTitle.trim(),
        summaryEn: advSummary.trim(),
        priority: Number(advPriority) || 10,
        agronomicReference: advRef.trim(),
        agronomicValidated: advValidated,
        isActive: advActive,
      });
      toast.success(editAdvId ? "Vidarbha advisory updated." : "Vidarbha advisory created.");
      setEditAdvId(null);
      setAdvCode("");
      setAdvTitle("");
      setAdvSummary("");
      setAdvRef("");
      await loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save advisory");
    } finally {
      setBusy(false);
    }
  };

  const loadAdvIntoForm = (a: VidarbhaAdvisoryRow) => {
    setEditAdvId(a.id);
    setAdvCode(a.advisory_code);
    setAdvWindow(a.season_window as SeasonWindowType);
    setAdvProfile(a.maintenance_profile as MaintenanceProfileType);
    setAdvCrops(a.applicable_crops.join(", "));
    setAdvTitle(a.title_en);
    setAdvSummary(a.summary_en);
    setAdvPriority(String(a.priority));
    setAdvRef(a.agronomic_reference);
    setAdvValidated(a.agronomic_validated);
    setAdvActive(a.is_active);
  };

  const parsePipeItems = (raw: string): Json => {
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, idx) => {
        const parts = line.split("|").map((p) => p.trim());
        const item_key = parts[0] || `item_${idx + 1}`;
        const category = parts[1] || "General";
        const label = parts[2] || parts[0] || "Inspection point";
        const is_required = (parts[3] || "required").toLowerCase() !== "optional";
        return { item_key, category, label, is_required, sort_order: idx + 1 };
      }) as unknown as Json;
  };

  const handleSavePackage = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const scope = pkgScopeText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((label) => ({ label })) as unknown as Json;

      await adminSavePreventivePackage({
        id: editPkgId,
        packageCode: pkgCode.trim(),
        maintenanceProfile: pkgProfile,
        coveredRuleIds: pkgRuleIds,
        seasonTag: pkgSeason,
        titleEn: pkgTitle.trim(),
        descriptionEn: pkgDescription.trim(),
        scopeItems: scope,
        checklistTemplate: parsePipeItems(pkgChecklistText),
        estimatedTurnaroundLabel: pkgTurnaround.trim(),
        isActive: pkgActive,
      });
      toast.success(editPkgId ? "Service package updated." : "Service package created.");
      setEditPkgId(null);
      setPkgCode("");
      setPkgTitle("");
      setPkgDescription("");
      setPkgRuleIds([]);
      await loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save package");
    } finally {
      setBusy(false);
    }
  };

  const loadPkgIntoForm = (p: PreventiveServicePackageRow) => {
    setEditPkgId(p.id);
    setPkgCode(p.package_code);
    setPkgProfile(p.maintenance_profile as MaintenanceProfileType);
    setPkgTitle(p.title_en);
    setPkgDescription(p.description_en || "");
    setPkgTurnaround(p.estimated_turnaround_label);
    setPkgSeason((p.season_tag as SeasonAffinityType) || "ALL_SEASON");
    setPkgRuleIds(p.covered_rule_ids || []);
    setPkgActive(p.is_active);
    if (Array.isArray(p.scope_items)) {
      setPkgScopeText(
        p.scope_items
          .map((s) =>
            typeof s === "string" ? s : ((s as Record<string, unknown>)?.["label"] as string) || "",
          )
          .filter(Boolean)
          .join("\n"),
      );
    }
    if (Array.isArray(p.checklist_template)) {
      setPkgChecklistText(
        p.checklist_template
          .map((c) => {
            const obj = c as Record<string, unknown>;
            return `${String(obj["item_key"] || "")} | ${String(obj["category"] || "General")} | ${String(obj["label"] || "")}`;
          })
          .join("\n"),
      );
    }
  };

  const handleSaveTemplate = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await adminSaveChecklistTemplate({
        id: editTplId,
        templateCode: tplCode.trim(),
        maintenanceProfile: tplProfile,
        requestType: tplReqType,
        titleEn: tplTitle.trim(),
        items: parsePipeItems(tplItemsText),
        sourceReference: tplRef.trim(),
        sourceVerified: tplVerified,
        isActive: tplActive,
      });
      toast.success(editTplId ? "Checklist template updated." : "Checklist template created.");
      setEditTplId(null);
      setTplCode("");
      setTplTitle("");
      setTplRef("");
      await loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Failed to save checklist template");
    } finally {
      setBusy(false);
    }
  };

  const loadTplIntoForm = (tpl: ChecklistTemplateRow) => {
    setEditTplId(tpl.id);
    setTplCode(tpl.template_code);
    setTplProfile(tpl.maintenance_profile as MaintenanceProfileType);
    setTplReqType(tpl.request_type as "BREAKDOWN" | "PREVENTIVE");
    setTplTitle(tpl.title_en);
    setTplRef(tpl.source_reference);
    setTplVerified(tpl.source_verified);
    setTplActive(tpl.is_active);
    if (Array.isArray(tpl.items)) {
      setTplItemsText(
        tpl.items
          .map((it) => {
            const obj = it as Record<string, unknown>;
            return `${String(obj["item_key"] || "")} | ${String(obj["category"] || "General")} | ${String(obj["label"] || "")} | ${obj["is_required"] === false ? "optional" : "required"}`;
          })
          .join("\n"),
      );
    }
  };

  const handleDelete = async (
    type: "RULE" | "ADVISORY" | "PACKAGE" | "CHECKLIST_TEMPLATE",
    id: string,
  ) => {
    if (busy) return;
    setBusy(true);
    try {
      await adminDeleteCatalogItem(type, id);
      toast.success("Catalog entry deleted.");
      await loadCatalog();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <ContextualBack to="/admin" label="Repair operations" />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            ADR-010 Verified Source Governance
          </p>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <BookOpen className="h-7 w-7 text-primary" />
            Preventive &amp; Advisory Catalog Manager
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Author and activate OEM maintenance rules, Vidarbha advisories, service packages, and
            inspection checklists.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void loadCatalog()}
          disabled={loading}
        >
          <RefreshCw className={cn("mr-1.5 h-4 w-4", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading preventive catalog tables…</span>
        </div>
      ) : (
        <Tabs defaultValue="rules" className="space-y-4">
          <TabsList className="grid w-full grid-cols-2 gap-1 sm:grid-cols-4">
            <TabsTrigger value="rules" className="gap-1.5 text-xs">
              <Wrench className="h-3.5 w-3.5" /> Rules ({catalog.rules.length})
            </TabsTrigger>
            <TabsTrigger value="advisories" className="gap-1.5 text-xs">
              <Sprout className="h-3.5 w-3.5" /> Advisories ({catalog.advisories.length})
            </TabsTrigger>
            <TabsTrigger value="packages" className="gap-1.5 text-xs">
              <Package className="h-3.5 w-3.5" /> Packages ({catalog.packages.length})
            </TabsTrigger>
            <TabsTrigger value="checklists" className="gap-1.5 text-xs">
              <ClipboardCheck className="h-3.5 w-3.5" /> Checklists (
              {catalog.checklistTemplates.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="rules" className="grid gap-5 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h2 className="flex items-center gap-1.5 text-base font-bold">
                <Plus className="h-4 w-4 text-primary" />
                {editRuleId ? "Edit Maintenance Rule" : "New Maintenance Rule"}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Rule Code</Label>
                  <input
                    className={input}
                    value={ruleCode}
                    onChange={(e) => setRuleCode(e.target.value)}
                    placeholder="e.g. TRAC_OIL_250"
                  />
                </div>
                <div>
                  <Label>Equipment Profile</Label>
                  <select
                    className={input}
                    value={ruleProfile}
                    onChange={(e) => setRuleProfile(e.target.value as MaintenanceProfileType)}
                  >
                    {PROFILES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <Label>Title (English)</Label>
                <input
                  className={input}
                  value={ruleTitle}
                  onChange={(e) => setRuleTitle(e.target.value)}
                  placeholder="e.g. Engine Oil & Spin-On Filter Change"
                />
              </div>
              <div>
                <Label>Action Summary</Label>
                <textarea
                  rows={2}
                  className={input}
                  value={ruleSummary}
                  onChange={(e) => setRuleSummary(e.target.value)}
                  placeholder="Drain warm crankcase oil, fit genuine OEM spin-on filter…"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label>Interval (hrs)</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={ruleIntervalHours}
                    onChange={(e) => setRuleIntervalHours(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Due Soon (-hrs)</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={ruleDueSoonHours}
                    onChange={(e) => setRuleDueSoonHours(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Overdue (+hrs)</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={ruleOverdueHours}
                    onChange={(e) => setRuleOverdueHours(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <Label>Max Days</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={ruleMaxDays}
                    onChange={(e) => setRuleMaxDays(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Due Soon (-days)</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={ruleDueSoonDays}
                    onChange={(e) => setRuleDueSoonDays(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Overdue (+days)</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={ruleOverdueDays}
                    onChange={(e) => setRuleOverdueDays(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Season Affinity</Label>
                  <select
                    className={input}
                    value={ruleSeason}
                    onChange={(e) => setRuleSeason(e.target.value as SeasonAffinityType)}
                  >
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>OEM / ICAR Reference (&gt;= 5 chars to activate)</Label>
                  <input
                    className={input}
                    value={ruleRef}
                    onChange={(e) => setRuleRef(e.target.value)}
                    placeholder="Mahindra 575 DI Operator Manual p.42"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Switch checked={ruleVerified} onCheckedChange={setRuleVerified} /> Source
                  Verified
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Switch checked={ruleActive} onCheckedChange={setRuleActive} /> Active
                </label>
              </div>
              <div className="flex gap-2">
                <Button type="button" disabled={busy} onClick={() => void handleSaveRule()}>
                  {editRuleId ? "Update Rule" : "Create Rule"}
                </Button>
                {editRuleId && (
                  <Button type="button" variant="ghost" onClick={resetRuleForm}>
                    Cancel Edit
                  </Button>
                )}
              </div>
            </Card>

            <Card className="space-y-2.5 p-4">
              <h2 className="text-base font-bold">
                Saved Maintenance Rules ({catalog.rules.length})
              </h2>
              {catalog.rules.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No rules authored yet (`0` pre-seeded rows per ADR-010). Create the first rule on
                  the left.
                </p>
              ) : (
                catalog.rules.map((r) => (
                  <div
                    key={r.id}
                    className="space-y-1.5 rounded-xl border border-border p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold">
                          {r.rule_code} · {r.maintenance_profile}
                        </p>
                        <p className="text-sm font-semibold text-foreground">{r.title_en}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant={r.is_active ? "default" : "secondary"}>
                          {r.is_active ? "Active" : "Draft"}
                        </Badge>
                        {r.source_verified && <CheckCircle2 className="h-4 w-4 text-success" />}
                      </div>
                    </div>
                    <p className="text-muted-foreground">{r.action_summary_en}</p>
                    <p className="font-mono text-[11px] text-muted-foreground">
                      Ref: {r.source_reference || "—"}
                    </p>
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => loadRuleIntoForm(r)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => void handleDelete("RULE", r.id)}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Card>
          </TabsContent>

          <TabsContent value="advisories" className="grid gap-5 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h2 className="text-base font-bold">
                {editAdvId ? "Edit Vidarbha Advisory" : "New Vidarbha Advisory"}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Advisory Code</Label>
                  <input
                    className={input}
                    value={advCode}
                    onChange={(e) => setAdvCode(e.target.value)}
                    placeholder="e.g. KHARIF_PRE_CLEANER"
                  />
                </div>
                <div>
                  <Label>Season Window</Label>
                  <select
                    className={input}
                    value={advWindow}
                    onChange={(e) => setAdvWindow(e.target.value as SeasonWindowType)}
                  >
                    {WINDOWS.map((w) => (
                      <option key={w} value={w}>
                        {w}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Equipment Profile</Label>
                  <select
                    className={input}
                    value={advProfile}
                    onChange={(e) => setAdvProfile(e.target.value as MaintenanceProfileType)}
                  >
                    {PROFILES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>Applicable Crops (comma-separated)</Label>
                  <input
                    className={input}
                    value={advCrops}
                    onChange={(e) => setAdvCrops(e.target.value)}
                    placeholder="Cotton, Soybean, ALL"
                  />
                </div>
              </div>
              <div>
                <Label>Advisory Title (English)</Label>
                <input
                  className={input}
                  value={advTitle}
                  onChange={(e) => setAdvTitle(e.target.value)}
                />
              </div>
              <div>
                <Label>Summary</Label>
                <textarea
                  rows={2}
                  className={input}
                  value={advSummary}
                  onChange={(e) => setAdvSummary(e.target.value)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Priority (lower = higher)</Label>
                  <input
                    className={input}
                    inputMode="numeric"
                    value={advPriority}
                    onChange={(e) => setAdvPriority(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Agronomic Reference (&gt;= 5 chars to activate)</Label>
                  <input
                    className={input}
                    value={advRef}
                    onChange={(e) => setAdvRef(e.target.value)}
                    placeholder="PDKV Akola Kharif Bulletin 2025"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-6">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Switch checked={advValidated} onCheckedChange={setAdvValidated} /> Agronomic
                  Validated
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Switch checked={advActive} onCheckedChange={setAdvActive} /> Active
                </label>
              </div>
              <Button type="button" disabled={busy} onClick={() => void handleSaveAdvisory()}>
                {editAdvId ? "Update Advisory" : "Create Advisory"}
              </Button>
            </Card>

            <Card className="space-y-2.5 p-4">
              <h2 className="text-base font-bold">
                Saved Vidarbha Advisories ({catalog.advisories.length})
              </h2>
              {catalog.advisories.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No Vidarbha crop advisories authored yet.
                </p>
              ) : (
                catalog.advisories.map((a) => (
                  <div
                    key={a.id}
                    className="space-y-1.5 rounded-xl border border-border p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono font-bold">
                        {a.advisory_code} · {a.season_window} · {a.maintenance_profile}
                      </p>
                      <Badge variant={a.is_active ? "default" : "secondary"}>
                        {a.is_active ? "Active" : "Draft"}
                      </Badge>
                    </div>
                    <p className="text-sm font-semibold text-foreground">{a.title_en}</p>
                    <p className="text-muted-foreground">{a.summary_en}</p>
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => loadAdvIntoForm(a)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => void handleDelete("ADVISORY", a.id)}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Card>
          </TabsContent>

          <TabsContent value="packages" className="grid gap-5 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h2 className="text-base font-bold">
                {editPkgId ? "Edit Service Package" : "New Service Package"}
              </h2>
              <p className="text-xs text-muted-foreground">
                Packages require at least one active verified maintenance rule of the matching
                profile; quotes stay technician-inspected (`requires_quote = TRUE`).
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Package Code</Label>
                  <input
                    className={input}
                    value={pkgCode}
                    onChange={(e) => setPkgCode(e.target.value)}
                    placeholder="e.g. PKG_TRAC_250"
                  />
                </div>
                <div>
                  <Label>Equipment Profile</Label>
                  <select
                    className={input}
                    value={pkgProfile}
                    onChange={(e) => {
                      setPkgProfile(e.target.value as MaintenanceProfileType);
                      setPkgRuleIds([]);
                    }}
                  >
                    {PROFILES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <Label>Package Title</Label>
                <input
                  className={input}
                  value={pkgTitle}
                  onChange={(e) => setPkgTitle(e.target.value)}
                  placeholder="e.g. 250-Hour Tractor Care Pack"
                />
              </div>
              <div>
                <Label>Description</Label>
                <textarea
                  rows={2}
                  className={input}
                  value={pkgDescription}
                  onChange={(e) => setPkgDescription(e.target.value)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Turnaround Label</Label>
                  <input
                    className={input}
                    value={pkgTurnaround}
                    onChange={(e) => setPkgTurnaround(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Season Tag</Label>
                  <select
                    className={input}
                    value={pkgSeason}
                    onChange={(e) => setPkgSeason(e.target.value as SeasonAffinityType)}
                  >
                    {SEASONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <Label>
                  Covered Active Rules ({matchingActiveRules.length} available for {pkgProfile})
                </Label>
                <div className="mt-1 space-y-1.5 rounded-xl border border-border p-2.5 text-xs">
                  {matchingActiveRules.length === 0 ? (
                    <p className="text-muted-foreground">
                      Create &amp; activate a rule for {pkgProfile} first.
                    </p>
                  ) : (
                    matchingActiveRules.map((rule) => {
                      const checked = pkgRuleIds.includes(rule.id);
                      return (
                        <label key={rule.id} className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(ev) =>
                              setPkgRuleIds((prev) =>
                                ev.target.checked
                                  ? [...prev, rule.id]
                                  : prev.filter((x) => x !== rule.id),
                              )
                            }
                          />
                          <span className="font-mono">{rule.rule_code}</span> — {rule.title_en}
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
              <div>
                <Label>Scope Bullets (1 per line)</Label>
                <textarea
                  rows={2}
                  className={input}
                  value={pkgScopeText}
                  onChange={(e) => setPkgScopeText(e.target.value)}
                />
              </div>
              <div>
                <Label>Checklist Items (`item_key | category | label` per line)</Label>
                <textarea
                  rows={2}
                  className={input}
                  value={pkgChecklistText}
                  onChange={(e) => setPkgChecklistText(e.target.value)}
                />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <Switch checked={pkgActive} onCheckedChange={setPkgActive} /> Active
              </label>
              <Button type="button" disabled={busy} onClick={() => void handleSavePackage()}>
                {editPkgId ? "Update Package" : "Create Package"}
              </Button>
            </Card>

            <Card className="space-y-2.5 p-4">
              <h2 className="text-base font-bold">
                Saved Service Packages ({catalog.packages.length})
              </h2>
              {catalog.packages.length === 0 ? (
                <p className="text-xs text-muted-foreground">No service packages authored yet.</p>
              ) : (
                catalog.packages.map((p) => (
                  <div
                    key={p.id}
                    className="space-y-1.5 rounded-xl border border-border p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono font-bold">
                        {p.package_code} · {p.maintenance_profile}
                      </p>
                      <Badge variant={p.is_active ? "default" : "secondary"}>
                        {p.is_active ? "Active" : "Draft"}
                      </Badge>
                    </div>
                    <p className="text-sm font-semibold text-foreground">{p.title_en}</p>
                    <p className="text-muted-foreground">
                      {p.covered_rule_ids.length} rule(s) · Est. {p.estimated_turnaround_label}
                    </p>
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => loadPkgIntoForm(p)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => void handleDelete("PACKAGE", p.id)}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Card>
          </TabsContent>

          <TabsContent value="checklists" className="grid gap-5 lg:grid-cols-2">
            <Card className="space-y-3 p-4">
              <h2 className="text-base font-bold">
                {editTplId ? "Edit Checklist Template" : "New Checklist Template"}
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>Template Code</Label>
                  <input
                    className={input}
                    value={tplCode}
                    onChange={(e) => setTplCode(e.target.value)}
                    placeholder="TPL_TRAC_BRK"
                  />
                </div>
                <div>
                  <Label>Equipment Profile</Label>
                  <select
                    className={input}
                    value={tplProfile}
                    onChange={(e) => setTplProfile(e.target.value as MaintenanceProfileType)}
                  >
                    {PROFILES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>Request Type</Label>
                  <select
                    className={input}
                    value={tplReqType}
                    onChange={(e) => setTplReqType(e.target.value as "BREAKDOWN" | "PREVENTIVE")}
                  >
                    <option value="BREAKDOWN">BREAKDOWN</option>
                    <option value="PREVENTIVE">PREVENTIVE</option>
                  </select>
                </div>
              </div>
              <div>
                <Label>Template Title (English)</Label>
                <input
                  className={input}
                  value={tplTitle}
                  onChange={(e) => setTplTitle(e.target.value)}
                  placeholder="Tractor Breakdown 8-Point Inspection"
                />
              </div>
              <div>
                <Label>Items (`item_key | category | label | required/optional`)</Label>
                <textarea
                  rows={4}
                  className={input}
                  value={tplItemsText}
                  onChange={(e) => setTplItemsText(e.target.value)}
                />
              </div>
              <div>
                <Label>Source Reference (&gt;= 5 chars to activate)</Label>
                <input
                  className={input}
                  value={tplRef}
                  onChange={(e) => setTplRef(e.target.value)}
                  placeholder="TerraByte Service Standard 2025"
                />
              </div>
              <div className="flex flex-wrap items-center gap-6">
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Switch checked={tplVerified} onCheckedChange={setTplVerified} /> Source Verified
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold">
                  <Switch checked={tplActive} onCheckedChange={setTplActive} /> Active
                </label>
              </div>
              <Button type="button" disabled={busy} onClick={() => void handleSaveTemplate()}>
                {editTplId ? "Update Template" : "Create Template"}
              </Button>
            </Card>

            <Card className="space-y-2.5 p-4">
              <h2 className="text-base font-bold">
                Saved Checklist Templates ({catalog.checklistTemplates.length})
              </h2>
              {catalog.checklistTemplates.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No checklist templates authored yet.
                </p>
              ) : (
                catalog.checklistTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="space-y-1.5 rounded-xl border border-border p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-mono font-bold">
                        {tpl.template_code} · {tpl.maintenance_profile} · {tpl.request_type}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <Badge variant={tpl.is_active ? "default" : "secondary"}>
                          {tpl.is_active ? "Active" : "Draft"}
                        </Badge>
                        {tpl.source_verified && <ShieldCheck className="h-4 w-4 text-success" />}
                      </div>
                    </div>
                    <p className="text-sm font-semibold text-foreground">{tpl.title_en}</p>
                    <p className="text-muted-foreground">
                      {Array.isArray(tpl.items) ? tpl.items.length : 0} item(s) · Ref:{" "}
                      {tpl.source_reference || "—"}
                    </p>
                    <div className="flex gap-2 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => loadTplIntoForm(tpl)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => void handleDelete("CHECKLIST_TEMPLATE", tpl.id)}
                      >
                        <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
