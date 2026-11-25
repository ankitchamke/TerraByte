import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  MapPin,
  Loader2,
  PackageSearch,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AssessmentCard, QuoteTable, TechCard, Timeline } from "@/components/repair-parts";
import { VisualDefectDiagnosticViewer } from "@/components/diagnostics/visual-defect-diagnostic-viewer";
import {
  btn,
  CallButton,
  Card,
  ClickableImage,
  ContextualBack,
  formatEtaDateTime,
  input,
  Label,
  StatusPill,
  Stepper,
} from "@/components/tb";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { isCallablePhone } from "@/lib/services/facilities";
import { renewWorkshopBayReservation } from "@/lib/services/facility-capacity";
import {
  CustodyReceiptModal,
  type CustodyReceiptData,
} from "@/components/facilities/custody-receipt-modal";
import {
  cancelRepairRequest,
  requestCancellation,
  CANCELLATION_REASONS,
  getRepairRequestById,
  getRepairDispatchLocation,
  type RepairDispatchLocation,
  type RepairRequestDetail,
} from "@/lib/services/repair-requests";
import { formatGpsAccuracy } from "@/lib/location";
import { useAuth } from "@/lib/auth";
import { QuoteComparison } from "@/components/quote-comparison";
import { RepairChat } from "@/components/repair-chat";
import {
  approveQuote,
  getQuotesForRepair,
  getQuoteVersions,
  parseClarificationNote,
  rejectQuote,
  type QuoteDetail,
  type QuoteVersionDetail,
} from "@/lib/services/quotes";
import { getRepairNotes, type RepairNoteWithAuthor } from "@/lib/services/repair-notes";
import {
  assignTechnician,
  getAssignedTechnician,
  getEligibleTechnicians,
  type ScoredTechnicianMatch,
  type VerifiedTechnicianWithProfile,
} from "@/lib/services/technicians";
import { VerifiedReviewSection } from "@/components/reviews/VerifiedReviewSection";
import { FarmerHandoverCard } from "@/components/handover/farmer-handover-card";
import { FarmerChecklistSummaryCard } from "@/components/checklists/farmer-checklist-summary";
import { fetchRepairChecklist, type RepairChecklistItemRow } from "@/lib/services/checklists";
import {
  ago,
  fmtTime,
  inr,
  quoteTotals,
  useTB,
  actions,
  type Quote,
  type Technician,
} from "@/lib/tb-store";
import { meta } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n";
import { parsePreventivePackageItems } from "@/lib/services/preventive-maintenance";
import { useRepairTicketRealtime, isUuid } from "@/hooks/use-repair-realtime";

interface RepairHubSearch {
  from?: "equipment" | undefined;
  equipmentId?: string | undefined;
}

export const Route = createFileRoute("/farmer/repair/$id")({
  validateSearch: (s: Record<string, unknown>): RepairHubSearch => ({
    from: s["from"] === "equipment" ? "equipment" : undefined,
    equipmentId: typeof s["equipmentId"] === "string" ? (s["equipmentId"] as string) : undefined,
  }),
  head: () => meta("Repair Hub", "Live status of your machine's repair."),
  component: RepairHub,
});

function toQuoteView(q: QuoteDetail): Quote {
  return {
    parts: (q.quote_items || []).map((item) => ({
      name: item.part_name,
      spec: item.part_spec || "OEM Standard",
      qty: item.quantity,
      price: Number(item.unit_price),
      source: item.part_source || "Taluka Distributor",
    })),
    labourDesc: q.labour_description || "Inspection & service labour",
    labour: Number(q.labour_amount),
    taxPct: Number(q.tax_percent),
    eta: q.estimated_completion || "TBD",
    warranty: q.warranty_terms || "90 days on parts & labour",
    version: q.version,
    sentAt: new Date(q.created_at).getTime(),
  };
}

function formatTechCardData(
  t: VerifiedTechnicianWithProfile,
  match?: Partial<ScoredTechnicianMatch>,
): Technician {
  const routingStatus =
    match?.routingStatus ?? (t.distance_km == null ? "NO_COORDINATES" : "AVAILABLE");
  return {
    id: t.profile_id,
    name: t.profile?.full_name || "Technician",
    workshop: match?.workshopName || t.workshop_name || "Authorized Service Centre",
    brands: t.brands || [],
    skills: t.skills || [],
    verified: Boolean(t.is_verified),
    distanceKm: match?.distanceKm !== undefined ? match.distanceKm : (t.distance_km ?? null),
    etaMin: match?.etaMin !== undefined ? match.etaMin : (t.eta_minutes ?? null),
    routingStatus,
    available: Boolean(t.is_available),
    rating: t.rating != null ? Number(t.rating) : null,
    jobsDone: t.jobs_completed ?? 0,
    phone: t.profile?.phone || t.phone || "",
  };
}

function RepairHub() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const { from, equipmentId } = Route.useSearch();
  const backTarget =
    from === "equipment" && equipmentId
      ? { to: `/farmer/equipment/${equipmentId}`, label: t("equipment.recordTitle") }
      : { to: "/farmer", label: t("common.backToHome") };
  const navigate = useNavigate();
  const { profile } = useAuth();
  const tb = useTB();
  const [r, setR] = useState<RepairRequestDetail | null>(null);
  const [quotes, setQuotes] = useState<QuoteDetail[]>([]);
  const [quoteVersions, setQuoteVersions] = useState<QuoteVersionDetail[]>([]);
  const [notes, setNotes] = useState<RepairNoteWithAuthor[]>([]);
  const [assignedTech, setAssignedTech] = useState<VerifiedTechnicianWithProfile | null>(null);
  const [eligibleTechs, setEligibleTechs] = useState<ScoredTechnicianMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const hasLoadedRef = useRef(false);
  const [revisionReason, setRevisionReason] = useState("Too expensive");
  const [otherExplanation, setOtherExplanation] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [declining, setDeclining] = useState(false);
  const [actionInProgress, setActionInProgress] = useState(false);
  const [cancellationDialogOpen, setCancellationDialogOpen] = useState(false);
  const [cancellationReason, setCancellationReason] = useState<string>(CANCELLATION_REASONS[0]);
  const [cancellationNote, setCancellationNote] = useState("");
  const [submittingCancellation, setSubmittingCancellation] = useState(false);
  const [cancellationError, setCancellationError] = useState<string | null>(null);
  const [assigningTechId, setAssigningTechId] = useState<string | null>(null);
  const [dispatchLocation, setDispatchLocation] = useState<RepairDispatchLocation | null>(null);
  const [checklistItems, setChecklistItems] = useState<RepairChecklistItemRow[]>([]);

  // Workshop drop-off state (Phase 14 M4)
  const [facilityDetail, setFacilityDetail] = useState<{
    id: string;
    name: string;
    village: string;
    tahsil: string;
    phone?: string | null;
    owner_name?: string | null;
    operating_hours?: unknown;
    drop_off_approved?: boolean;
    is_active?: boolean;
  } | null>(null);
  const [reservationDetail, setReservationDetail] = useState<{
    id: string;
    status: string;
    expires_at: string;
    renewal_count: number;
  } | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [showReceiptModal, setShowReceiptModal] = useState(false);

  const handleFarmerRenewReservation = async () => {
    if (!reservationDetail || renewing) return;
    setRenewing(true);
    try {
      const res = await renewWorkshopBayReservation(reservationDetail.id, "24 hours");
      if (!res.success) {
        toast.error(res.message || "Could not extend reservation.");
        return;
      }
      toast.success(t("breakdown.reservationRenewed"));
      await loadData();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to renew reservation";
      toast.error(msg);
    } finally {
      setRenewing(false);
    }
  };

  const loadData = useCallback(async () => {
    try {
      if (!hasLoadedRef.current) {
        setLoading(true);
      }
      setError(null);

      let repairData = await getRepairRequestById(id).catch(() => null);
      if (!repairData) {
        // Fallback to demo store if it's a demo ticket (e.g. TB-5653 or in-memory ticket)
        const demo = tb.repairs.find((x) => x.id === id || (x as any).jobNumber === id);
        if (demo) {
          const eq = tb.equipment.find((e) => e.id === demo.equipmentId);
          const tech = tb.technicians.find((t) => t.id === demo.technicianId);
          const farmer = tb.farmers.find((f) => f.id === demo.farmerId);
          repairData = {
            id: demo.id,
            job_number: demo.id,
            farmer_id: demo.farmerId,
            technician_id: demo.technicianId || null,
            equipment_id: demo.equipmentId,
            status: demo.status,
            is_testing: Boolean(demo.testing),
            description: demo.description,
            symptoms: demo.symptoms,
            location: demo.location,
            created_at: new Date(demo.createdAt).toISOString(),
            updated_at: new Date(demo.statusSince || demo.createdAt).toISOString(),
            clarification_note: demo.clarification || null,
            parts_hold: demo.parts || null,
            completion_details: demo.completion || null,
            cancellation_reason: (demo as any).cancellation?.reason || null,
            cancellation_note: (demo as any).cancellation?.note || null,
            cancellation_requested_at: (demo as any).cancellation?.requestedAt
              ? new Date((demo as any).cancellation.requestedAt).toISOString()
              : null,
            equipment: eq
              ? {
                  id: eq.id,
                  farmer_id: eq.farmerId,
                  make: eq.make,
                  model: eq.model,
                  year: eq.year,
                  serial_number: eq.serial,
                  operating_hours: eq.hours,
                  photo_url: eq.photo || null,
                  status: eq.status,
                  created_at: new Date().toISOString(),
                  updated_at: new Date().toISOString(),
                }
              : null,
            farmer: farmer
              ? {
                  id: farmer.id,
                  full_name: farmer.name,
                  phone: farmer.phone,
                  village: farmer.village,
                }
              : null,
            technician: tech
              ? {
                  id: tech.id,
                  full_name: tech.name,
                  phone: tech.phone,
                  village: tech.workshop,
                }
              : null,
            repair_timeline: (demo.timeline || []).map((t, idx) => ({
              id: `tl-${idx}`,
              repair_request_id: demo.id,
              status: t.status,
              note: t.note || null,
              created_at: new Date(t.at).toISOString(),
              created_by_role: t.by,
              created_by_id: null,
              created_by: null,
            })),
          } as any;
        }
      }

      if (!repairData) {
        setR(null);
        return;
      }
      setR(repairData);

      const [
        quotesData,
        notesData,
        assignedTechData,
        eligibleTechsData,
        versionsData,
        dispatchLocData,
        checklistData,
      ] = await Promise.all([
        getQuotesForRepair(repairData.id).catch(() => []),
        getRepairNotes(repairData.id).catch(() => []),
        repairData.technician_id
          ? getAssignedTechnician(repairData.id).catch(() => null)
          : Promise.resolve(null),
        repairData.status === "REQUESTED" && !repairData.technician_id
          ? getEligibleTechnicians(repairData.id).catch(() => [])
          : Promise.resolve([]),
        getQuoteVersions(repairData.id).catch(() => []),
        getRepairDispatchLocation(repairData.id).catch(() => null),
        isUuid(repairData.id)
          ? fetchRepairChecklist(repairData.id).catch(() => [])
          : Promise.resolve([]),
      ]);

      setQuotes(quotesData);
      setQuoteVersions(versionsData);
      setNotes(notesData);
      setAssignedTech(assignedTechData);
      setEligibleTechs(eligibleTechsData);
      setDispatchLocation(dispatchLocData);
      setChecklistItems(checklistData);

      // Fetch workshop drop-off facility and bay reservation details
      if (repairData.delivery_mode === "WORKSHOP_DROPOFF" && repairData.facility_id) {
        const [facRes, resRes] = await Promise.all([
          supabase
            .from("repair_facilities")
            .select("id, name, village, tahsil, operating_hours, drop_off_approved, is_active")
            .eq("id", repairData.facility_id)
            .maybeSingle()
            .then((x) => x.data),
          supabase
            .from("facility_bay_reservations")
            .select("id, status, expires_at, renewal_count")
            .eq("repair_request_id", repairData.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()
            .then((x) => x.data)
            .catch(() => null),
        ]);
        setFacilityDetail(facRes);
        setReservationDetail(resRes);
      } else {
        setFacilityDetail(null);
        setReservationDetail(null);
      }

      hasLoadedRef.current = true;
    } catch (err: any) {
      console.error("[TerraByte] Failed to load repair details:", err);
      if (!hasLoadedRef.current) {
        setError(err?.message || "Failed to load repair details");
      }
    } finally {
      setLoading(false);
    }
  }, [id, tb.repairs, tb.equipment, tb.technicians, tb.farmers]);

  useEffect(() => {
    void loadData();
  }, [loadData, tb.repairs, tb.serviceCentrePartRequests]);

  // Scoped Supabase Realtime synchronization with debounced coalescing
  useRepairTicketRealtime({
    repairId: r?.id || id,
    onUpdate: loadData,
  });

  if (loading) {
    return (
      <div className="space-y-5">
        <ContextualBack to={backTarget.to} label={backTarget.label} />
        <div className="py-12 text-center text-muted-foreground">Loading repair details…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-5">
        <ContextualBack to={backTarget.to} label={backTarget.label} />
        <Card className="text-destructive">
          <p>Failed to load repair: {error}</p>
          <button onClick={() => void loadData()} className={cn(btn.ghost, "mt-3")}>
            Retry
          </button>
        </Card>
      </div>
    );
  }

  if (!r) {
    return (
      <div className="space-y-5">
        <ContextualBack to={backTarget.to} label={backTarget.label} />
        <Card>
          <p>Repair not found.</p>
          <Link to={backTarget.to as any} className="mt-2 inline-block font-semibold text-primary">
            Go to {backTarget.label.toLowerCase()}
          </Link>
        </Card>
      </div>
    );
  }

  const e = r.equipment;
  const assignedTechData: Technician | null = assignedTech
    ? formatTechCardData(assignedTech)
    : r.technician
      ? {
          id: r.technician.id,
          name: r.technician.full_name || "Technician",
          workshop: "Authorized Service Centre",
          brands: [],
          skills: [],
          verified: true,
          distanceKm: null,
          etaMin: null,
          routingStatus: "NO_COORDINATES",
          available: true,
          rating: null,
          jobsDone: 0,
          phone: r.technician.phone || "",
        }
      : null;

  const lastNote = notes[notes.length - 1];
  const partsHold = (r.parts_hold as any) || null;
  const completion = (r.completion_details as any) || null;

  const demoRepair = tb.repairs.find(
    (x) =>
      x.id === id || (x as any).jobNumber === id || (r && (x.id === r.job_number || x.id === r.id)),
  );

  const demoQuoteDetail: QuoteDetail | null = demoRepair?.quote
    ? {
        id: `demo-quote-${demoRepair.id}`,
        repair_request_id: r.id,
        technician_id: r.technician_id || "demo-tech",
        version: demoRepair.quote.version || 1,
        status: (() => {
          if (!demoRepair.quote.sentAt) return "PENDING";
          if (r.status === "QUOTE_PENDING" || r.status === "QUOTE_REVISED") return "PENDING";
          if (r.status === "WAITING_FOR_PARTS") {
            const tl = [
              ...(r.repair_timeline || []).map((t) => ({
                at: new Date(t.created_at).getTime(),
                note: t.note || "",
              })),
              ...(demoRepair.timeline || []).map((t) => ({
                at: t.at,
                note: t.note || "",
              })),
            ];
            let lastApprovalIdx = -1;
            let lastRevisionIdx = -1;
            for (let i = 0; i < tl.length; i++) {
              const note = (tl[i]?.note || "").toLowerCase();
              if (note.includes("approved")) lastApprovalIdx = i;
              if (
                note.includes("revised quote") ||
                note.includes("quote formulated") ||
                note.includes("quote sent") ||
                note.includes("parts requested")
              ) {
                lastRevisionIdx = i;
              }
            }
            if (lastApprovalIdx === -1) return "PENDING";
            if (lastRevisionIdx >= lastApprovalIdx) return "PENDING";
            const lastApprovalAt = tl[lastApprovalIdx]?.at || 0;
            if (demoRepair.quote.sentAt >= lastApprovalAt) return "PENDING";
            return "APPROVED";
          }
          return r.status === "IN_PROGRESS" || r.status === "COMPLETED" ? "APPROVED" : "PENDING";
        })(),
        labour_description: demoRepair.quote.labourDesc || "Standard Labour",
        labour_amount: demoRepair.quote.labour,
        tax_percent: demoRepair.quote.taxPct,
        estimated_completion: demoRepair.quote.eta,
        warranty_terms: demoRepair.quote.warranty,
        sent_at: new Date(demoRepair.quote.sentAt).toISOString(),
        quote_items: (demoRepair.quote.parts || []).map((p, idx) => ({
          id: `demo-item-${idx}`,
          quote_id: `demo-quote-${demoRepair.id}`,
          part_name: p.name,
          part_spec: p.spec,
          quantity: p.qty,
          unit_price: p.price,
          part_source: p.source,
          catalog_part_id: (p as any).catalogPartId || null,
          created_at: new Date().toISOString(),
        })),
        totals: (() => {
          const t = quoteTotals(demoRepair.quote);
          return {
            partsTotal: t.parts,
            labourAmount: t.labour,
            taxAmount: t.tax,
            totalAmount: t.total,
          };
        })(),
        created_at: new Date(demoRepair.quote.sentAt).toISOString(),
        updated_at: new Date(demoRepair.quote.sentAt).toISOString(),
      }
    : null;

  const sortedQuotes = [...quotes].sort((a, b) => (a.version || 1) - (b.version || 1));
  const allQuotes =
    sortedQuotes.length > 0 ? sortedQuotes : demoQuoteDetail ? [demoQuoteDetail] : [];
  const latestQuote = allQuotes.length > 0 ? allQuotes[allQuotes.length - 1] : null;
  const pendingQuote = latestQuote?.status === "PENDING" ? latestQuote : null;
  const approvedQuote = allQuotes.find((q) => q.status === "APPROVED");
  const activeQuote = pendingQuote || approvedQuote || latestQuote;
  const viewQuote = activeQuote ? toQuoteView(activeQuote) : demoRepair?.quote || null;

  const isAwaitingDecision = Boolean(
    pendingQuote &&
    pendingQuote.status === "PENDING" &&
    (r.status === "QUOTE_PENDING" || (r.status === "WAITING_FOR_PARTS" && Boolean(pendingQuote))),
  );

  const handleApproveQuote = async () => {
    if (!pendingQuote || actionInProgress) return;
    setActionInProgress(true);
    try {
      let updated: QuoteDetail | undefined;
      if (pendingQuote.id.startsWith("demo-") || !isUuid(pendingQuote.id)) {
        actions.approveQuote(r.job_number || r.id);
      } else {
        updated = await approveQuote(pendingQuote.id);
        try {
          actions.approveQuote(r.job_number || r.id);
        } catch (syncErr) {
          console.debug("[TerraByte] Demo store sync skipped:", syncErr);
        }
      }
      if (updated) {
        setQuotes((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
      }
      setR((prev) => (prev ? { ...prev, status: "IN_PROGRESS" } : null));
      toast.success("Repair authorized. Technician notified.");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to approve quote");
      await loadData();
    } finally {
      setActionInProgress(false);
    }
  };

  const handleDeclineQuote = async () => {
    if (!pendingQuote || actionInProgress) return;
    if (revisionReason === "Other" && !otherExplanation.trim()) return;

    setActionInProgress(true);
    try {
      let updated: QuoteDetail | undefined;
      const cleanReason = revisionReason === "Other" ? otherExplanation.trim() : revisionReason;
      if (pendingQuote.id.startsWith("demo-") || !isUuid(pendingQuote.id)) {
        actions.declineQuote(r.job_number || r.id, cleanReason);
      } else {
        updated = await rejectQuote(pendingQuote.id, {
          reason: revisionReason,
          explanation: revisionReason === "Other" ? otherExplanation.trim() : undefined,
          photo: photoUrl.trim() || undefined,
        });
        try {
          actions.declineQuote(r.job_number || r.id, cleanReason);
        } catch (syncErr) {
          console.debug("[TerraByte] Demo store sync skipped:", syncErr);
        }
      }
      if (updated) {
        setQuotes((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
      }
      setR((prev) =>
        prev ? { ...prev, status: "QUOTE_REVISED", clarification_note: cleanReason } : null,
      );
      setDeclining(false);
      setOtherExplanation("");
      setPhotoUrl("");
      toast.success("Sent to technician for revision");
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to request quote revision");
      await loadData();
    } finally {
      setActionInProgress(false);
    }
  };

  const handleRequestTechnician = async (techProfileId: string, techName: string) => {
    if (!r || assigningTechId) return;
    setAssigningTechId(techProfileId);
    try {
      await assignTechnician({
        repair_request_id: r.id,
        technician_id: techProfileId,
      });
      toast.success(`Request sent to ${techName}`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || "Failed to request technician");
    } finally {
      setAssigningTechId(null);
    }
  };

  const isUnassignedRequested = r.status === "REQUESTED" && !r.technician_id;
  const isGovernedCancellable =
    (r.status === "REQUESTED" && Boolean(r.technician_id)) ||
    ["ACCEPTED", "QUOTE_PENDING", "QUOTE_REVISED", "IN_PROGRESS", "WAITING_FOR_PARTS"].includes(
      r.status,
    );
  const canCancelOrRequest = isUnassignedRequested || isGovernedCancellable;

  const openCancellationDialog = () => {
    setCancellationReason(CANCELLATION_REASONS[0]);
    setCancellationNote("");
    setCancellationError(null);
    setCancellationDialogOpen(true);
  };

  const handleSubmitCancellation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!r || submittingCancellation) return;
    if (!cancellationReason) {
      setCancellationError("Please select a reason for cancellation.");
      return;
    }

    setSubmittingCancellation(true);
    setCancellationError(null);

    try {
      if (isUnassignedRequested) {
        await cancelRepairRequest(r.id, {
          reason: cancellationReason,
          note: cancellationNote.trim() || undefined,
        });
        toast.success("Repair request cancelled.");
        setCancellationDialogOpen(false);
        await navigate({ to: "/farmer" });
      } else {
        await requestCancellation(r.id, {
          reason: cancellationReason,
          note: cancellationNote.trim() || undefined,
        });
        toast.success("Cancellation request submitted. Service Centre has been notified.");
        setCancellationDialogOpen(false);
        await loadData();
      }
    } catch (err: any) {
      const msg = err?.message || "Failed to process cancellation";
      setCancellationError(msg);
      toast.error(msg);
    } finally {
      setSubmittingCancellation(false);
    }
  };

  const assessmentObj = (r.assessment as any) || {
    system: "General Mechanical",
    possibleIssue: "Inspection required",
    severity: "Moderate",
    advice: "Avoid heavy use until a technician inspects.",
    partsCategory: [],
    skill: "Engine",
  };

  return (
    <div className="space-y-5">
      <ContextualBack to={backTarget.to} label={backTarget.label} />
      <div>
        <div className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <span className="font-mono">{r.job_number || r.id}</span>
          <span>·</span>
          <span>reported {ago(new Date(r.created_at).getTime())} ago</span>
          {r.location ? (
            <>
              <span>·</span>
              <span className="font-medium text-foreground">{r.location}</span>
            </>
          ) : null}
          {dispatchLocation && (
            <span className="inline-flex items-center gap-1 rounded-md bg-success/15 px-2 py-0.5 text-xs font-semibold text-success">
              <MapPin className="h-3 w-3" /> Exact GPS saved (
              {formatGpsAccuracy(dispatchLocation.accuracy)})
            </span>
          )}
        </div>
        <h1 className="text-3xl font-bold">
          {e?.make || "Equipment"} {e?.model || ""}
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <StatusPill
            r={{ status: r.status, testing: r.is_testing, technicianId: r.technician_id }}
            audience="farmer"
          />
          {r.request_type === "PREVENTIVE" && (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("phase15.preventivePackages.repairDetailBadge")}
            </span>
          )}
        </div>
      </div>

      {r.request_type === "PREVENTIVE" && (
        <Card className="space-y-3 border-emerald-500/30 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">
                {t("phase15.preventivePackages.repairDetailScopeTitle")}
              </h2>
              <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                {r.preventive_package?.title_en || r.symptoms?.[0] || "Preventive Package"}
              </p>
            </div>
            {r.preventive_package?.package_code && (
              <Badge variant="outline" className="font-mono text-xs">
                {t("phase15.preventivePackages.repairDetailPackageCode")}:{" "}
                {r.preventive_package.package_code}
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3 py-2 text-xs text-primary">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{t("phase15.preventivePackages.inspectFirstDisclosure")}</span>
          </div>

          {r.preventive_package && (
            <>
              <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                <span>
                  <b>{t("phase15.preventivePackages.turnaroundLabel")}:</b>{" "}
                  {r.preventive_package.estimated_turnaround_label}
                </span>
                <span>
                  <b>{t("phase15.preventivePackages.coveredRulesLabel")}:</b>{" "}
                  {r.preventive_package.covered_rule_ids.length}
                </span>
              </div>

              {parsePreventivePackageItems(r.preventive_package.scope_items).length > 0 && (
                <ul className="space-y-1 text-xs text-foreground">
                  {parsePreventivePackageItems(r.preventive_package.scope_items).map(
                    (item, idx) => (
                      <li key={idx} className="flex items-start gap-1.5">
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>
                          {item.label}
                          {item.detail ? (
                            <span className="text-muted-foreground"> — {item.detail}</span>
                          ) : null}
                        </span>
                      </li>
                    ),
                  )}
                </ul>
              )}
            </>
          )}

          {r.preventive_alert_id && (
            <p className="text-xs text-muted-foreground">
              {t("phase15.preventivePackages.repairDetailAlertLinked")}
            </p>
          )}
        </Card>
      )}

      {checklistItems.length > 0 && <FarmerChecklistSummaryCard items={checklistItems} />}

      {r.status === "CANCELLATION_REQUESTED" && (
        <section className="overflow-hidden rounded-2xl border-2 border-warning bg-card">
          <div className="flex items-center gap-2 bg-warning px-5 py-3 font-display text-lg font-bold text-warning-foreground">
            <Clock className="h-5 w-5" /> Cancellation Request Under Review
          </div>
          <div className="space-y-4 p-5">
            <p className="text-sm text-foreground">
              You have requested to cancel this repair. The Service Centre has been notified and is
              currently reviewing your request. Work on your machine is temporarily{" "}
              <strong>on hold</strong>.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 rounded-xl bg-muted/50 p-4 text-sm">
              <div>
                <Label>Reason Submitted</Label>
                <p className="font-semibold">{r.cancellation_reason || "None specified"}</p>
              </div>
              <div>
                <Label>Requested At</Label>
                <p className="font-semibold">
                  {r.cancellation_requested_at
                    ? fmtTime(new Date(r.cancellation_requested_at).getTime())
                    : "Recently"}
                </p>
              </div>
              {r.cancellation_note && (
                <div className="sm:col-span-2">
                  <Label>Your Note</Label>
                  <p className="italic text-muted-foreground">"{r.cancellation_note}"</p>
                </div>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Our Service Centre team will review the request against any parts ordered or labor
              performed and finalize your ticket.
            </p>
          </div>
        </section>
      )}

      {r.status === "CANCELLED" && (
        <section className="overflow-hidden rounded-2xl border-2 border-muted-foreground/30 bg-card">
          <div className="flex items-center gap-2 bg-muted px-5 py-3 font-display text-lg font-bold text-foreground">
            <XCircle className="h-5 w-5 text-destructive" /> Repair Cancelled
          </div>
          <div className="space-y-4 p-5">
            <p className="text-sm text-foreground">
              This repair request has been cancelled. Your equipment status has been restored to
              Operational.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 rounded-xl bg-muted/50 p-4 text-sm">
              <div>
                <Label>Cancellation Reason</Label>
                <p className="font-semibold">{r.cancellation_reason || "Cancelled by user"}</p>
              </div>
              <div>
                <Label>Status</Label>
                <p className="font-semibold text-muted-foreground">Closed</p>
              </div>
              {r.cancellation_note && (
                <div className="sm:col-span-2">
                  <Label>Farmer Note</Label>
                  <p className="italic text-muted-foreground">"{r.cancellation_note}"</p>
                </div>
              )}
              {r.cancellation_admin_response && (
                <div className="sm:col-span-2">
                  <Label>Service Centre Resolution</Label>
                  <p className="font-medium text-foreground">"{r.cancellation_admin_response}"</p>
                </div>
              )}
            </div>
            {e && (
              <Link
                to="/farmer/equipment/$id"
                params={{ id: e.id }}
                search={{ from: "repair", repairId: r.id }}
                className={cn(btn.ghost, "w-full")}
              >
                View Machine Record
              </Link>
            )}
          </div>
        </section>
      )}

      {/* Workshop Drop-Off Cancelled In Bay Notice (Phase 14 M4) */}
      {r.delivery_mode === "WORKSHOP_DROPOFF" &&
        r.status === "CANCELLED" &&
        r.dropped_off_at &&
        r.handover_status !== "RELEASED" && (
          <section className="overflow-hidden rounded-2xl border-2 border-warning bg-card shadow-sm">
            <div className="flex items-center gap-2 bg-warning px-5 py-3 font-display text-lg font-bold text-warning-foreground">
              <AlertTriangle className="h-5 w-5" />
              <span>{t("breakdown.equipmentInBayCancelled")}</span>
            </div>
            <div className="space-y-4 p-5">
              <p className="text-sm text-foreground">
                Your machinery was dropped off at{" "}
                <strong>{facilityDetail?.name || "the workshop"}</strong> and is currently parked in
                a workshop bay (Receipt:{" "}
                <code className="font-mono font-bold">{r.drop_off_receipt_number || "RCP-TB"}</code>
                ).
              </p>
              <div className="rounded-xl border border-warning/30 bg-warning/10 p-3.5 text-xs text-foreground space-y-1">
                <p className="font-semibold text-warning">Pickup Instructions:</p>
                <p>
                  Please arrange to collect your equipment from the workshop during operating hours.
                  Workshop staff will record physical release when you pick up your machine.
                </p>
                {isCallablePhone(facilityDetail?.phone) && (
                  <p className="pt-1">
                    Workshop Phone:{" "}
                    <a
                      href={`tel:${String(facilityDetail?.phone ?? "").replace(/\s/g, "")}`}
                      className="font-bold underline"
                    >
                      {facilityDetail?.phone}
                    </a>
                  </p>
                )}
              </div>
              <div className="flex items-center justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs gap-1.5"
                  onClick={() => setShowReceiptModal(true)}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {t("breakdown.viewReceipt")}
                </Button>
              </div>
            </div>
          </section>
        )}

      {/* Workshop Drop-Off Active Lifecycle Card (Phase 14 M4) */}
      {r.delivery_mode === "WORKSHOP_DROPOFF" && r.status !== "CANCELLED" && (
        <>
          {r.dropped_off_at ? (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-success" />
                  <h3 className="text-base font-bold text-success">
                    {t("breakdown.dropOffConfirmed")}
                  </h3>
                </div>
                <Badge
                  variant="outline"
                  className="font-mono text-xs text-primary bg-primary/5 border-primary/30"
                >
                  {r.drop_off_receipt_number}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-0.5">
                  <span className="text-muted-foreground uppercase text-[10px] font-semibold">
                    Drop-Off Facility
                  </span>
                  <p className="font-semibold text-foreground">
                    {facilityDetail?.name || "Workshop"}
                  </p>
                  <p className="text-muted-foreground text-[11px]">
                    {facilityDetail?.village}, {facilityDetail?.tahsil}
                  </p>
                </div>
                <div className="rounded-xl border border-border/60 bg-muted/20 p-2.5 space-y-0.5">
                  <span className="text-muted-foreground uppercase text-[10px] font-semibold">
                    Intake Time
                  </span>
                  <p className="font-semibold text-foreground">
                    {new Date(r.dropped_off_at).toLocaleString("en-IN", {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </p>
                  <p className="text-muted-foreground text-[11px]">
                    Custody: {r.handover_status || "RECEIVED"}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="text-xs gap-1.5"
                  onClick={() => setShowReceiptModal(true)}
                >
                  <ShieldCheck className="h-4 w-4" />
                  {t("breakdown.viewReceipt")}
                </Button>
              </div>
            </Card>
          ) : (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/50 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-5 w-5 text-primary" />
                    <h3 className="text-base font-bold">Workshop Drop-Off Location & Details</h3>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Transport your machine to the approved workshop below.
                  </p>
                </div>
                <Badge
                  variant="outline"
                  className="text-xs border-primary/30 text-primary bg-primary/5"
                >
                  Workshop Drop-Off
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-1">
                  <span className="text-muted-foreground uppercase text-[10px] font-semibold">
                    Workshop Facility
                  </span>
                  <p className="text-sm font-bold text-foreground">
                    {facilityDetail?.name || "Workshop"}
                  </p>
                  <p className="text-muted-foreground text-[11px]">
                    {facilityDetail?.village}, {facilityDetail?.tahsil}
                  </p>
                  {isCallablePhone(facilityDetail?.phone) && (
                    <p className="text-[11px] pt-1">
                      Contact:{" "}
                      <a
                        href={`tel:${String(facilityDetail?.phone ?? "").replace(/\s/g, "")}`}
                        className="font-semibold underline"
                      >
                        {facilityDetail?.phone}
                      </a>
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-border/60 bg-muted/20 p-3 space-y-1">
                  <span className="text-muted-foreground uppercase text-[10px] font-semibold">
                    Bay Reservation
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className={
                        reservationDetail?.status === "EXPIRED"
                          ? "text-[10px] border-destructive/40 text-destructive bg-destructive/5"
                          : "text-[10px] border-amber-600/40 text-amber-600 bg-amber-600/5"
                      }
                    >
                      {reservationDetail?.status === "EXPIRED"
                        ? "Expired (Standby)"
                        : "Bay Reserved"}
                    </Badge>
                    {reservationDetail && reservationDetail.renewal_count > 0 && (
                      <span className="text-[10px] text-muted-foreground">
                        (Extended {reservationDetail.renewal_count}x)
                      </span>
                    )}
                  </div>
                  <p className="text-muted-foreground text-[11px] pt-1">
                    {reservationDetail?.status === "EXPIRED"
                      ? t("breakdown.reservationExpiredNotice")
                      : `${t("breakdown.reservationExpiresIn")} ${
                          reservationDetail?.expires_at
                            ? new Date(reservationDetail.expires_at).toLocaleString("en-IN", {
                                dateStyle: "short",
                                timeStyle: "short",
                              })
                            : "24h"
                        }`}
                  </p>
                </div>
              </div>

              {/* Farmer Self-Renewal or Limit Message */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border/40">
                <div className="text-xs text-muted-foreground">
                  {reservationDetail && reservationDetail.renewal_count >= 1 ? (
                    <span className="text-muted-foreground italic text-[11px]">
                      Self-renewal limit reached (1x). Contact workshop staff if extra time is
                      needed.
                    </span>
                  ) : (
                    <span className="text-[11px]">
                      Need more time to transport? You can extend your bay reservation once.
                    </span>
                  )}
                </div>

                {reservationDetail &&
                  reservationDetail.renewal_count < 1 &&
                  reservationDetail.status !== "EXPIRED" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={renewing}
                      onClick={() => void handleFarmerRenewReservation()}
                      className="text-xs gap-1.5"
                    >
                      {renewing ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Clock className="h-3.5 w-3.5" />
                      )}
                      {t("breakdown.renewReservation")}
                    </Button>
                  )}
              </div>
            </Card>
          )}
        </>
      )}

      {r.status === "WAITING_FOR_PARTS" && (
        <section className="overflow-hidden rounded-2xl border-2 border-warning bg-card">
          <div className="flex items-center gap-2 bg-warning px-5 py-3 font-display text-lg font-bold text-warning-foreground">
            <PackageSearch className="h-5 w-5" /> Paused: Waiting for Spare Parts
          </div>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <div>
              <Label>
                Required part{partsHold?.items && partsHold.items.length > 1 ? "s" : ""}
              </Label>
              {partsHold?.items && partsHold.items.length > 0 ? (
                <ul className="mt-1 space-y-1.5 text-sm font-semibold">
                  {partsHold.items.map((item: any, idx: number) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between rounded-lg bg-muted/40 px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2">
                        <span>
                          {item.part || item.name} {item.quantity ? `(Qty: ${item.quantity})` : ""}
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-[10px] font-bold",
                            item.status === "HANDED_OFF"
                              ? "bg-success/20 text-success"
                              : "bg-warning/20 text-warning-foreground",
                          )}
                        >
                          {item.status === "HANDED_OFF" ? "Received at Depot" : "Awaiting Arrival"}
                        </span>
                      </div>
                      {item.eta && (
                        <span className="text-xs font-normal text-muted-foreground">
                          {formatEtaDateTime(item.eta)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-lg font-bold">{partsHold?.part || "Spare part"}</p>
              )}
            </div>
            <div>
              <Label>Expected arrival</Label>
              <p className="text-lg font-bold">{formatEtaDateTime(partsHold?.eta)}</p>
            </div>
            {partsHold?.reason && (
              <div className="sm:col-span-2">
                <Label>Why paused</Label>
                <p>{partsHold.reason}</p>
              </div>
            )}
            {partsHold?.note && (
              <p className="rounded-xl bg-muted p-3 text-sm italic sm:col-span-2">
                "{partsHold.note}" — {assignedTechData?.name ?? "Technician"}
              </p>
            )}
            {(partsHold?.revised_completion || partsHold?.revisedCompletion) && (
              <div className="sm:col-span-2">
                <Label>Revised completion</Label>
                <p className="font-semibold">
                  {formatEtaDateTime(partsHold.revised_completion || partsHold.revisedCompletion)}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {r.status === "REQUESTED" && !r.technician_id && (
        <>
          <AssessmentCard r={{ assessment: assessmentObj } as any} />
          {(Boolean((r.assessment as any)?.visualDiagnostics) ||
            (r.photos && r.photos.length > 0)) && (
            <VisualDefectDiagnosticViewer
              repairId={r.id}
              visualDiagnostics={(r.assessment as any)?.visualDiagnostics}
              photos={r.photos || []}
              equipment={e ? { make: e.make, model: e.model, year: e.year } : undefined}
              userRole="farmer"
              onRefresh={loadData}
            />
          )}
        </>
      )}
      {r.status === "REQUESTED" && !r.technician_id && (
        <div className="space-y-3">
          <div>
            <h2 className="text-xl font-bold">Best-matched technicians</h2>
            <p className="text-sm text-muted-foreground">
              Ranked by {e?.make ?? "machine"} experience,{" "}
              {(assessmentObj.skill || "system").toLowerCase()} expertise, availability, then
              distance.
            </p>
          </div>
          {r.declined_by && r.declined_by.length > 0 && (
            <p className="rounded-xl bg-warning/15 p-3 text-sm">
              A technician couldn't take this job. Please choose another — the service centre has
              also been alerted.
            </p>
          )}
          {eligibleTechs.map((m, i) => (
            <TechCard
              key={m.technician.id}
              t={formatTechCardData(m.technician, m)}
              reasons={m.reasons}
            >
              <div className="mt-4 flex gap-2">
                <button
                  disabled={assigningTechId === m.technician.profile_id}
                  onClick={() =>
                    handleRequestTechnician(
                      m.technician.profile_id,
                      m.technician.profile?.full_name ?? "Technician",
                    )
                  }
                  className={cn(i === 0 ? btn.primary : btn.ghost, "flex-1 disabled:opacity-50")}
                >
                  {assigningTechId === m.technician.profile_id
                    ? "Requesting…"
                    : `Request Repair${i === 0 ? " · Best match" : ""}`}
                </button>
                {m.technician.profile?.phone ? (
                  <CallButton phone={m.technician.profile.phone} label="" className="w-12 px-0" />
                ) : null}
              </div>
            </TechCard>
          ))}
          {eligibleTechs.length === 0 && (
            <Card className="text-sm text-muted-foreground">
              No technicians matched currently. The Service Centre has been alerted to assign an
              available technician.
            </Card>
          )}
        </div>
      )}

      {r.status === "REQUESTED" && r.technician_id && (
        <Card className="flex items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
          <div>
            <p className="font-semibold">
              Waiting for {assignedTechData?.name || "Technician"} to accept
            </p>
            <p className="text-sm text-muted-foreground">
              Usually within 15 minutes. We'll notify you.
            </p>
          </div>
        </Card>
      )}

      {viewQuote && isAwaitingDecision && (
        <section className="rounded-2xl border-2 border-accent bg-card p-5">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2 className="text-2xl font-bold">
              {viewQuote.version > 1
                ? `Revised quote ready for your review (v${viewQuote.version})`
                : "Review your repair quote"}
            </h2>
            <span className="rounded-full bg-accent/15 px-3 py-1 text-xs font-semibold text-accent border border-accent/30">
              Awaiting your approval
            </span>
          </div>
          <p className="mb-4 mt-1 flex items-center gap-2 rounded-xl bg-primary/10 p-3 text-sm font-semibold text-primary">
            <ShieldCheck className="h-5 w-5 shrink-0" /> No work or charges start until you approve
            this quote.
          </p>
          {quoteVersions.length >= 2 &&
            quoteVersions[quoteVersions.length - 2] &&
            quoteVersions[quoteVersions.length - 1] && (
              <div className="mb-4">
                <QuoteComparison
                  v1={quoteVersions[quoteVersions.length - 2]}
                  v2={quoteVersions[quoteVersions.length - 1]}
                />
              </div>
            )}
          <QuoteTable q={viewQuote} />
          {!declining ? (
            <div className="mt-5 grid gap-2">
              <button
                disabled={actionInProgress}
                onClick={handleApproveQuote}
                className={cn(btn.primary, "h-14 text-lg disabled:opacity-50")}
              >
                {actionInProgress
                  ? "Authorizing repair…"
                  : `${t("repair.btnApproveQuote")} · ${inr(quoteTotals(viewQuote).total)}`}
              </button>
              <div className="grid grid-cols-2 gap-2">
                {assignedTechData?.phone ? (
                  <CallButton phone={assignedTechData.phone} label="Call to discuss" />
                ) : null}
                <button
                  disabled={actionInProgress}
                  onClick={() => setDeclining(true)}
                  className={cn(btn.ghost, "disabled:opacity-50")}
                >
                  Decline quote
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              <div>
                <Label>Reason for revision</Label>
                <div className="mt-1 flex flex-wrap gap-2">
                  {[
                    "Too expensive",
                    "Want local (non-OEM) parts",
                    "Need earlier completion",
                    "Please explain labour",
                    "Other",
                  ].map((x) => (
                    <button
                      key={x}
                      type="button"
                      onClick={() => setRevisionReason(x)}
                      className={cn(
                        "rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                        revisionReason === x
                          ? "border-primary bg-primary/10 text-primary font-semibold"
                          : "border-border text-foreground hover:bg-muted",
                      )}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>

              {revisionReason === "Other" && (
                <div>
                  <Label>What would you like changed?</Label>
                  <textarea
                    className={cn(input, "h-24 resize-none py-2 text-sm leading-relaxed")}
                    maxLength={500}
                    value={otherExplanation}
                    onChange={(ev) => setOtherExplanation(ev.target.value)}
                    placeholder="Describe what you would like changed..."
                  />
                </div>
              )}

              <div>
                <Label>Photo / reference link (Optional)</Label>
                <input
                  className={input}
                  maxLength={500}
                  value={photoUrl}
                  onChange={(ev) => setPhotoUrl(ev.target.value)}
                  placeholder="Optional image URL or reference"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={actionInProgress}
                  onClick={() => setDeclining(false)}
                  className={btn.ghost}
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={
                    (revisionReason === "Other" && !otherExplanation.trim()) || actionInProgress
                  }
                  onClick={handleDeclineQuote}
                  className={cn(btn.amber, "disabled:opacity-50")}
                >
                  {actionInProgress ? "Sending…" : "Send for revision"}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {viewQuote && !isAwaitingDecision && (
        <section className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-bold">
              {viewQuote.version > 1
                ? `Approved repair quote (v${viewQuote.version})`
                : "Approved repair quote"}
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <CheckCircle2 className="h-3.5 w-3.5" /> {t("statuses.quote_approved")}
            </span>
          </div>
          <p className="flex items-center gap-2 rounded-xl bg-emerald-500/10 p-3 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            Repair authorized under these terms. No unexpected charges without your approval.
          </p>
          {quoteVersions.length >= 2 &&
            quoteVersions[quoteVersions.length - 2] &&
            quoteVersions[quoteVersions.length - 1] && (
              <div className="mb-2">
                <QuoteComparison
                  v1={quoteVersions[quoteVersions.length - 2]}
                  v2={quoteVersions[quoteVersions.length - 1]}
                />
              </div>
            )}
          <QuoteTable q={viewQuote} />
          {quoteVersions.length > 1 && (
            <details className="mt-3 text-xs text-muted-foreground">
              <summary className="cursor-pointer font-medium hover:text-foreground">
                View previous revisions ({quoteVersions.length - 1})
              </summary>
              <div className="mt-3 space-y-3 pt-2">
                {quoteVersions.slice(0, -1).map((v) => (
                  <div key={v.id} className="rounded-lg border border-border/60 bg-muted/20 p-3">
                    <p className="font-semibold text-foreground">Version {v.version}</p>
                    <QuoteTable q={toQuoteView(v)} />
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      {r.status === "QUOTE_REVISED" && (
        <section className="rounded-2xl border-2 border-accent bg-card p-5 space-y-4">
          <div>
            <h2 className="text-2xl font-bold">The technician is revising your quote</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              You requested revisions on the previous quote. The technician is reviewing your
              feedback and preparing an updated quote. No repair work or charges will begin until
              you review and approve the revised quote.
            </p>
          </div>

          {r.clarification_note &&
            (() => {
              const parsed = parseClarificationNote(r.clarification_note);
              return (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                    Your Revision Request
                  </p>
                  {parsed.reason && (
                    <p>
                      <span className="font-semibold text-muted-foreground">Reason:</span>{" "}
                      <span className="font-medium text-foreground">{parsed.reason}</span>
                    </p>
                  )}
                  {parsed.explanation && (
                    <p className="rounded-lg bg-card/70 border border-amber-500/20 p-2.5 text-xs italic text-foreground leading-relaxed">
                      "{parsed.explanation}"
                    </p>
                  )}
                  {parsed.photo && (
                    <div className="pt-1">
                      <p className="text-xs font-semibold text-muted-foreground">Attached Photo:</p>
                      <ClickableImage
                        src={parsed.photo}
                        alt="Attached photo"
                        className="mt-1 h-20 w-20"
                        thumbnailClassName="h-20 w-20 object-cover rounded-md"
                      />
                    </div>
                  )}
                </div>
              );
            })()}

          {viewQuote && (
            <details className="rounded-xl border border-border bg-muted/30 p-3.5">
              <summary className="cursor-pointer font-semibold text-sm text-foreground">
                View previous quote (v{viewQuote.version} · {inr(quoteTotals(viewQuote).total)})
              </summary>
              <div className="mt-3 pt-3 border-t border-border">
                <QuoteTable q={viewQuote} />
              </div>
            </details>
          )}
        </section>
      )}

      {r.status === "IN_PROGRESS" && r.is_testing && (
        <Card className="border-primary/40 space-y-2">
          <div className="flex items-center gap-2 font-bold text-primary">
            <Loader2 className="h-5 w-5 animate-spin" />
            <span className="text-lg">Testing in progress</span>
          </div>
          <p className="text-sm text-muted-foreground">
            The technician is testing your machine under operational load as the final verification
            before completing the repair and saving it to service history.
          </p>
        </Card>
      )}

      {r.status === "IN_PROGRESS" && !r.is_testing && (
        <Card className="border-primary/30 space-y-2">
          <div className="flex items-center gap-2 font-bold text-primary">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-primary"></span>
            </span>
            <span className="text-lg">Repair in progress</span>
          </div>
          <p className="text-sm text-muted-foreground">
            The technician is currently carrying out the approved repair work on your equipment.
          </p>
        </Card>
      )}

      {r.status === "COMPLETED" && (
        <section className="overflow-hidden rounded-2xl border-2 border-success bg-card">
          <div className="flex items-center gap-2 bg-success px-5 py-3 font-display text-lg font-bold text-primary-foreground">
            <CheckCircle2 className="h-5 w-5" /> Repair Complete & Saved to Service History
          </div>
          <div className="space-y-4 p-5">
            {(completion?.photo_url || completion?.photo) && (
              <ClickableImage
                src={completion.photo_url || completion.photo}
                alt="Completion proof"
                className="max-h-60 w-full"
                thumbnailClassName="max-h-60 w-full object-cover"
              />
            )}
            <div>
              <Label>Work performed</Label>
              <p>{completion?.notes || "Repairs finalized and verified."}</p>
            </div>
            {viewQuote && (
              <div>
                <Label>Parts replaced</Label>
                <p>{viewQuote.parts.map((p) => p.name).join(", ") || "None"}</p>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <Label>Labour</Label>
                <p className="font-semibold">{inr(viewQuote?.labour ?? 0)}</p>
              </div>
              <div>
                <Label>Final amount</Label>
                <p className="font-display text-xl font-bold">
                  {inr(viewQuote ? quoteTotals(viewQuote).total : 0)}
                </p>
              </div>
              <div>
                <Label>Completed</Label>
                <p className="font-semibold">
                  {completion?.completed_at
                    ? fmtTime(new Date(completion.completed_at).getTime())
                    : fmtTime(new Date(r.updated_at).getTime())}
                </p>
              </div>
            </div>
            {assignedTechData && (
              <p className="text-sm">
                Technician: <b>{assignedTechData.name}</b> · {assignedTechData.workshop}
              </p>
            )}
            <p className="rounded-xl bg-success/15 p-3 text-sm font-semibold text-success">
              Repair completed and saved to the machine's permanent service history.
            </p>
            {e && (
              <Link
                to="/farmer/equipment/$id"
                params={{ id: e.id }}
                search={{ from: "repair", repairId: r.id }}
                className={cn(btn.ghost, "w-full")}
              >
                View service history
              </Link>
            )}
          </div>
        </section>
      )}

      {r.status === "COMPLETED" && <FarmerHandoverCard repair={r} onUpdate={loadData} />}

      {r.status === "COMPLETED" && (assignedTechData || r.technician_id) && (
        <VerifiedReviewSection
          repairId={r.id}
          technicianName={assignedTechData?.name || "Technician"}
          technicianProfileId={assignedTechData?.id || r.technician_id!}
          facilityId={assignedTech?.primary_facility_id || null}
          isCompleted={true}
        />
      )}

      {assignedTechData && r.status !== "REQUESTED" && r.status !== "CANCELLED" && (
        <TechCard t={assignedTechData}>
          {assignedTechData.phone ? (
            <div className="mt-4 grid grid-cols-1">
              <CallButton
                phone={assignedTechData.phone}
                label={`Call ${assignedTechData.name.split(" ")[0]}`}
              />
            </div>
          ) : null}
        </TechCard>
      )}

      {lastNote && r.status !== "COMPLETED" && r.status !== "CANCELLED" && (
        <Card>
          <Label>
            Latest note from technician · {ago(new Date(lastNote.created_at).getTime())} ago
          </Label>
          <p>{lastNote.note_text}</p>
        </Card>
      )}

      {/* Ticket Discussion */}
      <RepairChat
        repairId={r.id}
        ticketNumber={r.job_number || r.id}
        farmerId={r.farmer_id}
        farmerName={profile?.full_name || "Farmer"}
        technicianId={r.technician_id}
        technicianName={assignedTechData?.name}
      />

      <Card>
        <h2 className="mb-4 text-lg font-bold">Progress</h2>
        <Stepper
          r={
            {
              status: r.status,
              testing: r.is_testing,
              technicianId: r.technician_id,
              cancellation_previous_status: r.cancellation_previous_status,
            } as any
          }
        />
      </Card>

      {r.status !== "REQUESTED" && r.status !== "COMPLETED" && (
        <AssessmentCard r={{ assessment: assessmentObj } as any} compact />
      )}

      {r.status !== "REQUESTED" &&
        (Boolean((r.assessment as any)?.visualDiagnostics) ||
          (r.photos && r.photos.length > 0)) && (
          <VisualDefectDiagnosticViewer
            repairId={r.id}
            visualDiagnostics={(r.assessment as any)?.visualDiagnostics}
            photos={r.photos || []}
            equipment={e ? { make: e.make, model: e.model, year: e.year } : undefined}
            userRole="farmer"
            onRefresh={loadData}
          />
        )}

      {r.photos && r.photos.length > 0 && (
        <Card className="space-y-2">
          <Label>Reported breakdown photos ({r.photos.length})</Label>
          <div className="flex flex-wrap gap-2 pt-1">
            {r.photos.map((p, i) => (
              <ClickableImage
                key={i}
                src={p}
                alt={`Breakdown photo ${i + 1}`}
                className="h-24 w-24"
                thumbnailClassName="h-24 w-24 object-cover"
              />
            ))}
          </div>
        </Card>
      )}

      <details className="rounded-2xl border border-border bg-card p-5">
        <summary className="cursor-pointer font-semibold">Full activity log</summary>
        <div className="mt-4">
          <Timeline
            r={
              {
                timeline: (r.repair_timeline || []).map((t) => ({
                  status: t.status as any,
                  by: (t.created_by_role as any) || "system",
                  at: new Date(t.created_at).getTime(),
                  note: t.note || undefined,
                })),
              } as any
            }
          />
        </div>
      </details>

      {canCancelOrRequest && (
        <button
          type="button"
          onClick={openCancellationDialog}
          className="w-full py-3 text-sm text-muted-foreground hover:text-destructive underline transition-colors"
        >
          {isUnassignedRequested ? "Cancel request" : "Request cancellation"}
        </button>
      )}

      <Dialog open={cancellationDialogOpen} onOpenChange={setCancellationDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {isUnassignedRequested
                ? t("repair.cancelRepairTitle")
                : t("repair.cancelRepairTitle")}
            </DialogTitle>
            <DialogDescription>
              {isUnassignedRequested
                ? "Since no technician has been assigned to this ticket yet, your repair request will be cancelled immediately and your equipment will be restored to Operational status."
                : "This repair is currently active or assigned to a technician. Submitting this request will pause the repair and notify the Service Centre for administrative review. The repair is not cancelled until approved."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmitCancellation} className="space-y-4 py-2">
            <div>
              <Label>{t("repair.cancelReasonLabel")}</Label>
              <select
                value={cancellationReason}
                onChange={(e) => setCancellationReason(e.target.value)}
                className={cn(input, "w-full cursor-pointer bg-background")}
                disabled={submittingCancellation}
              >
                {CANCELLATION_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <Label>
                {isUnassignedRequested
                  ? "Additional details (optional)"
                  : "Explanation for Service Centre (optional)"}
              </Label>
              <textarea
                className={cn(input, "h-24 resize-none py-2 text-sm leading-relaxed")}
                maxLength={500}
                value={cancellationNote}
                onChange={(e) => setCancellationNote(e.target.value)}
                placeholder={
                  isUnassignedRequested
                    ? "Add any notes about why you are cancelling..."
                    : "Explain why you wish to cancel this active repair..."
                }
                disabled={submittingCancellation}
              />
            </div>

            {cancellationError && (
              <div className="flex items-center gap-2 rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{cancellationError}</span>
              </div>
            )}

            <DialogFooter className="mt-4 gap-2 sm:gap-0">
              <button
                type="button"
                disabled={submittingCancellation}
                onClick={() => setCancellationDialogOpen(false)}
                className={cn(btn.ghost, "h-11")}
              >
                {t("common.cancel")}
              </button>
              <button
                type="submit"
                disabled={submittingCancellation || !cancellationReason}
                className={cn(
                  isUnassignedRequested
                    ? "inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-destructive px-5 font-semibold text-sm text-destructive-foreground hover:bg-destructive/90"
                    : cn(btn.amber, "h-11 text-sm"),
                  "disabled:opacity-50",
                )}
              >
                {submittingCancellation ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {isUnassignedRequested ? "Cancelling…" : "Submitting…"}
                  </>
                ) : isUnassignedRequested ? (
                  t("repair.confirmCancelBtn")
                ) : (
                  t("common.submit")
                )}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Custody Receipt Modal (Phase 14 M4) */}
      {showReceiptModal && r.drop_off_receipt_number && (
        <CustodyReceiptModal
          open={showReceiptModal}
          onOpenChange={setShowReceiptModal}
          data={{
            receiptNumber: r.drop_off_receipt_number,
            droppedOffAt: r.dropped_off_at || new Date().toISOString(),
            jobNumber: r.job_number || r.id,
            equipmentMake: e?.make || "Equipment",
            equipmentModel: e?.model || "",
            equipmentType: e ? undefined : undefined,
            farmerName: profile?.full_name || "Farmer",
            farmerPhone: profile?.phone || undefined,
            facilityName: facilityDetail?.name || "Workshop",
            facilityAddress: facilityDetail
              ? `${facilityDetail.village}, ${facilityDetail.tahsil}`
              : undefined,
          }}
        />
      )}
    </div>
  );
}
