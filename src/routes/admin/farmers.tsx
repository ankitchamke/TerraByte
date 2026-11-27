import { createFileRoute } from "@tanstack/react-router";
import {
  CheckCircle2,
  Eye,
  FileText,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  Search,
  Tractor,
  Users,
  Wrench,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Card, ContextualBack, Label, input } from "@/components/tb";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { meta } from "@/lib/seo";
import {
  fetchAdminFarmerDetail,
  fetchAdminFarmers,
  type AdminFarmerDetail,
  type AdminFarmerSummary,
} from "@/lib/services/admin-farmers";
import { inr } from "@/lib/tb-store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/farmers")({
  head: () =>
    meta(
      "Registered Farmers",
      "Directory of registered farmers, contact details, fleet equipment, and repair history.",
    ),
  component: AdminFarmersPage,
});

function AdminFarmersPage() {
  const [farmers, setFarmers] = useState<AdminFarmerSummary[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<AdminFarmerDetail | null>(null);

  const loadFarmers = useCallback(async (query?: string) => {
    try {
      setLoading(true);
      const rows = await fetchAdminFarmers(query);
      setFarmers(rows);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load farmers directory";
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFarmers("");
  }, [loadFarmers]);

  const handleOpenDetail = async (farmerId: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    try {
      const d = await fetchAdminFarmerDetail(farmerId);
      setDetail(d);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to load farmer details";
      toast.error(msg);
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <ContextualBack to="/admin" label="Repair operations" />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
            Vidarbha Network Directory · Live Records
          </p>
          <h1 className="flex items-center gap-2 text-3xl font-bold">
            <Users className="h-7 w-7 text-primary" />
            Registered Farmers ({farmers.length})
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            View farmer contacts, active &amp; archived farm equipment, repair tickets, and service
            invoices.
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={loading}
          onClick={() => void loadFarmers(search)}
          className="gap-1.5"
        >
          <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
          Refresh
        </Button>
      </div>

      <Card className="flex flex-wrap items-center gap-3 p-4">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void loadFarmers(search);
            }}
            placeholder="Search farmer name, village, or phone…"
            className={cn(input, "pl-9")}
          />
        </div>
        <Button type="button" onClick={() => void loadFarmers(search)} disabled={loading}>
          Search
        </Button>
        {search.trim() && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSearch("");
              void loadFarmers("");
            }}
          >
            Clear
          </Button>
        )}
      </Card>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-14 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading farmers directory…</span>
        </div>
      ) : farmers.length === 0 ? (
        <Card className="p-8 text-center text-muted-foreground">
          No registered farmers match the current search filter.
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {farmers.map((f) => (
            <Card key={f.id} className="flex flex-col justify-between gap-3 p-4">
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold">{f.full_name}</h2>
                    <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5" />
                        {f.phone || "No phone"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" />
                        {f.village || "Village not specified"}
                      </span>
                    </div>
                  </div>
                  {f.active_repair_count > 0 && (
                    <Badge variant="default" className="text-[11px]">
                      {f.active_repair_count} Active Repair{f.active_repair_count > 1 ? "s" : ""}
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-xl bg-muted/50 p-2.5 text-center text-xs">
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground">Equipment</p>
                    <p className="font-bold">
                      {f.equipment_count}
                      {f.archived_equipment_count > 0
                        ? ` (+${f.archived_equipment_count} arch)`
                        : ""}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground">Repairs</p>
                    <p className="font-bold">{f.total_repair_count}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase text-muted-foreground">Invoices</p>
                    <p className="font-bold">{f.service_history_count}</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-border/60 pt-2 text-xs text-muted-foreground">
                <span>Joined {new Date(f.created_at).toLocaleDateString("en-IN")}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void handleOpenDetail(f.id)}
                  className="gap-1.5"
                >
                  <Eye className="h-3.5 w-3.5" />
                  View Details
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={detailOpen} onOpenChange={setDetailOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detail?.farmer.full_name || "Farmer Profile"}</DialogTitle>
            <DialogDescription>
              Registered contact details, agricultural machinery, repairs, and verified service
              records.
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !detail ? (
            <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Loading farmer operational history…</span>
            </div>
          ) : (
            <div className="space-y-5 text-sm">
              <div className="grid gap-3 rounded-xl border border-border bg-muted/30 p-3 sm:grid-cols-3">
                <div>
                  <Label>Phone</Label>
                  <p className="font-mono font-semibold">{detail.farmer.phone || "—"}</p>
                </div>
                <div>
                  <Label>Village</Label>
                  <p className="font-semibold">{detail.farmer.village || "—"}</p>
                </div>
                <div>
                  <Label>Joined</Label>
                  <p>{new Date(detail.farmer.created_at).toLocaleDateString("en-IN")}</p>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 font-bold">
                  <Tractor className="h-4 w-4 text-primary" />
                  Registered Equipment ({detail.equipment.length})
                </h3>
                {detail.equipment.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No machinery registered yet.</p>
                ) : (
                  <div className="space-y-2">
                    {detail.equipment.map((eq) => (
                      <div
                        key={eq.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                      >
                        <div>
                          <p className="font-bold text-foreground">
                            {eq.make} {eq.model} ({eq.type})
                          </p>
                          <p className="font-mono text-muted-foreground">
                            {eq.serial_number} · {eq.operating_hours.toLocaleString("en-IN")} hrs ·{" "}
                            {eq.maintenance_profile}
                            {eq.primary_crop ? ` · ${eq.primary_crop}` : ""}
                          </p>
                        </div>
                        <div className="flex gap-1.5">
                          <Badge variant="outline">{eq.status}</Badge>
                          {eq.archived_at && <Badge variant="secondary">Archived</Badge>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 font-bold">
                  <Wrench className="h-4 w-4 text-primary" />
                  Repair Requests ({detail.repairs.length})
                </h3>
                {detail.repairs.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No repair requests filed yet.</p>
                ) : (
                  <div className="space-y-2">
                    {detail.repairs.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                      >
                        <div>
                          <p className="font-mono font-bold">{r.job_number}</p>
                          <p className="text-muted-foreground">
                            {r.delivery_mode} · {r.request_type} ·{" "}
                            {r.technician_name || "Unassigned"} · {r.location}
                          </p>
                        </div>
                        <Badge variant="outline">{r.status}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  Service History ({detail.service_history.length})
                </h3>
                {detail.service_history.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No completed service invoices yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.service_history.map((sh) => (
                      <div
                        key={sh.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                      >
                        <div>
                          <p className="font-bold">
                            {sh.service_type} ({sh.operating_hours} hrs)
                          </p>
                          <p className="text-muted-foreground">
                            {sh.technician_name} · {sh.workshop_name} ·{" "}
                            {new Date(sh.service_date).toLocaleDateString("en-IN")}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold">{inr(Number(sh.total_cost || 0))}</p>
                          <p className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                            <FileText className="h-3 w-3" />
                            {sh.invoice_reference}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
