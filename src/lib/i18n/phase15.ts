import type { SupportedLanguage } from "./types";

export const PHASE15_DICTIONARIES: Record<
  SupportedLanguage,
  {
    phase15: {
      primaryCrops: {
        label: string;
        optional: string;
        notSet: string;
        COTTON: string;
        SOYBEAN: string;
        PADDY: string;
        CITRUS: string;
        WHEAT_GRAM: string;
        MIXED: string;
      };
      equipmentProfile: {
        title: string;
        saveProfile: string;
        savingProfile: string;
        profileSaved: string;
        immobileBadge: string;
      };
      hourLogging: {
        cardTitle: string;
        techCardTitle: string;
        currentMeter: string;
        baselineHours: string;
        hoursInputLabel: string;
        notesLabel: string;
        notesPlaceholder: string;
        submitButton: string;
        submittingButton: string;
        logSuccess: string;
        correctionModeHint: string;
        correctionReasonLabel: string;
        correctionReasonPlaceholder: string;
        submitCorrectionButton: string;
        correctionSuccess: string;
        ledgerTitle: string;
        ledgerEmpty: string;
        correctionsTitle: string;
        correctionsEmpty: string;
        previousCol: string;
        recordedCol: string;
        sourceCol: string;
        roleCol: string;
        notesCol: string;
        dateCol: string;
        statusCol: string;
        adminReadOnlyNote: string;
      };
      preAcceptanceLock: {
        title: string;
        description: string;
      };
      adminGovernance: {
        sectionTitle: string;
        sectionSubtitle: string;
        pendingTitle: string;
        pendingEmpty: string;
        approveBtn: string;
        rejectBtn: string;
        reviewNotePlaceholder: string;
        approvedToast: string;
        rejectedToast: string;
        staleToast: string;
        moderationTitle: string;
        selectMachine: string;
        moderatedHoursLabel: string;
        categoryLabel: string;
        categories: {
          TYPO_REVERSAL: string;
          METER_REPLACEMENT: string;
          DISPUTED_READING_FIX: string;
        };
        reasonLabel: string;
        reasonPlaceholder: string;
        evidenceLabel: string;
        evidencePlaceholder: string;
        submitModeration: string;
        moderationSuccess: string;
      };
      facilityGovernance: {
        soloClosureNoticeTitle: string;
        soloClosureNoticeBody: string;
        ownershipTransferRequired: string;
        activeRepairsExist: string;
        unreleasedCustodyExists: string;
        activeReservationsExist: string;
        soloClosureRequired: string;
        closedWorkshopBadge: string;
        closedWorkshopNotice: string;
        contactRedacted: string;
        closeWorkshopButton: string;
        closeWorkshopConfirmTitle: string;
        closeWorkshopConfirmWarning: string;
        closeWorkshopPrerequisites: string;
        typeWorkshopNameToConfirm: string;
        closeWorkshopPermanentAction: string;
        closingWorkshop: string;
        workshopClosedSuccess: string;
        unassignedClosedOwner: string;
      };
      maintenanceProfile: {
        label: string;
        auto: string;
        thresher: string;
        thresherBadge: string;
        helperText: string;
      };
      preventiveAlerts: {
        sectionTitle: string;
        sectionSubtitle: string;
        dormantNotice: string;
        noDueAlerts: string;
        evaluateBtn: string;
        evaluatingBtn: string;
        dueBadge: string;
        snoozedBadge: string;
        severity: {
          DUE_SOON: string;
          DUE: string;
          OVERDUE: string;
          SNOOZED: string;
          RESOLVED_TERRABYTE: string;
          RESOLVED_EXTERNAL: string;
        };
        hoursRemaining: string;
        hoursOverdue: string;
        targetMeter: string;
        targetDate: string;
        snoozedUntil: string;
        snoozeAction: string;
        snoozeDaysLabel: string;
        days7: string;
        days14: string;
        days30: string;
        snoozeNoteLabel: string;
        snoozeNotePlaceholder: string;
        confirmSnooze: string;
        cancelSnooze: string;
        snoozeSuccess: string;
        refreshedToast: string;
      };
      vidarbhaAdvisories: {
        cardTitle: string;
        dormantNotice: string;
        cropScope: string;
        allCrops: string;
        peakMonthTag: string;
        seasonLabels: {
          PRE_KHARIF: string;
          MID_SEASON: string;
          HARVEST_PRE_RABI: string;
          OFF_SEASON: string;
        };
      };
      externalMaintenance: {
        cardTitle: string;
        formTitle: string;
        unverifiedBadge: string;
        historicalConflictTitle: string;
        historicalConflictNote: string;
        serviceDateLabel: string;
        meterHoursLabel: string;
        ruleSelectLabel: string;
        ruleNoneOption: string;
        workSummaryLabel: string;
        workSummaryPlaceholder: string;
        providerNoteLabel: string;
        providerNotePlaceholder: string;
        submitButton: string;
        submittingButton: string;
        saveSuccess: string;
        emptyHistory: string;
        editButton: string;
        deleteButton: string;
        editTitle: string;
        saveEditButton: string;
        savingEditButton: string;
        cancelEditButton: string;
        amendSuccess: string;
        deleteConfirm: string;
        deleteSuccess: string;
        syncStatusLabels: {
          ADVANCED_CURRENT_METER: string;
          MATCHED_CURRENT_METER: string;
          HISTORICAL_RETAINED_BELOW_CURRENT: string;
          HISTORICAL_CONFLICT_RETAINED: string;
        };
      };
      equipmentRemoval: {
        button: string;
        dialogTitle: string;
        dialogBodyClean: string;
        dialogBodyHistory: string;
        activeRepairBlocked: string;
        confirmDeleteButton: string;
        confirmArchiveButton: string;
        deletingButton: string;
        cancelButton: string;
        deletedToast: string;
        archivedToast: string;
      };
      preventivePackages: {
        sectionTitle: string;
        sectionSubtitle: string;
        dormantNotice: string;
        inspectFirstDisclosure: string;
        coveredRulesLabel: string;
        checklistLabel: string;
        turnaroundLabel: string;
        bookButton: string;
        inRepairDisabled: string;
        dialogTitle: string;
        deliveryModeLabel: string;
        doorstepOption: string;
        doorstepDesc: string;
        workshopDropoffOption: string;
        workshopDropoffDesc: string;
        immobileLockedNotice: string;
        facilityLabel: string;
        facilityPlaceholder: string;
        noFacilitiesNotice: string;
        linkedAlertLabel: string;
        linkedAlertAutoNone: string;
        notesLabel: string;
        notesPlaceholder: string;
        confirmBookingButton: string;
        bookingInProgress: string;
        cancelButton: string;
        bookingSuccess: string;
        bookingSuccessDropoff: string;
        repairDetailBadge: string;
        repairDetailScopeTitle: string;
        repairDetailPackageCode: string;
        repairDetailAlertLinked: string;
        seasonLabels: {
          PRE_KHARIF: string;
          MID_SEASON: string;
          HARVEST_PRE_RABI: string;
          ALL_SEASON: string;
        };
      };
      checklists: {
        sectionTitle: string;
        sectionSubtitle: string;
        progressSummary: string;
        mandatoryTag: string;
        optionalTag: string;
        attentionBadge: string;
        replacedBadge: string;
        notesLabel: string;
        emptyNotice: string;
        allMandatoryComplete: string;
        stateLabels: {
          PENDING: string;
          PASS: string;
          ATTENTION_NEEDED: string;
          REPLACED: string;
          NOT_APPLICABLE: string;
        };
      };
    };
  }
> = {
  en: {
    phase15: {
      primaryCrops: {
        label: "Primary Crop",
        optional: "Optional",
        notSet: "Not set",
        COTTON: "Cotton",
        SOYBEAN: "Soybean",
        PADDY: "Paddy / Rice",
        CITRUS: "Citrus / Orange",
        WHEAT_GRAM: "Wheat / Gram",
        MIXED: "Mixed Crops",
      },
      equipmentProfile: {
        title: "Machine Profile & Primary Crop",
        saveProfile: "Save Profile",
        savingProfile: "Saving…",
        profileSaved: "Equipment profile updated.",
        immobileBadge: "Immobile Breakdown",
      },
      hourLogging: {
        cardTitle: "Log Operating Hours",
        techCardTitle: "Record Machine Operating Hours",
        currentMeter: "Current Meter",
        baselineHours: "Baseline Hours",
        hoursInputLabel: "Hour Meter Reading (hrs)",
        notesLabel: "Reading Notes (optional)",
        notesPlaceholder: "e.g. Post-sowing meter check, pre-repair inspection…",
        submitButton: "Save Operating Hours",
        submittingButton: "Saving…",
        logSuccess: "Operating hours updated.",
        correctionModeHint:
          "Entered value is below the current meter. Submitting will create a downward correction request for Service Centre Admin verification.",
        correctionReasonLabel: "Reason for Downward Correction (min 10 chars)",
        correctionReasonPlaceholder:
          "Explain why the reading is lower than the current meter (e.g. typo entry, gauge glitch)…",
        submitCorrectionButton: "Request Hour Correction",
        correctionSuccess: "Downward correction request sent to Service Centre Admin for review.",
        ledgerTitle: "Operating-Hour Audit Ledger",
        ledgerEmpty: "No operating-hour entries recorded yet.",
        correctionsTitle: "Hour Correction & Moderation History",
        correctionsEmpty: "No hour correction or moderation records.",
        previousCol: "Previous",
        recordedCol: "Recorded",
        sourceCol: "Source",
        roleCol: "Role",
        notesCol: "Notes",
        dateCol: "Date",
        statusCol: "Status",
        adminReadOnlyNote:
          "Routine meter logging is handled by owning farmers or actively assigned technicians. Service Centre admins review corrections and execute audited moderation only.",
      },
      preAcceptanceLock: {
        title: "Pre-Acceptance Restriction",
        description:
          "Accept this repair job before submitting operating-hour readings, repair notes, or checklists.",
      },
      adminGovernance: {
        sectionTitle: "Hour Governance & Meter Moderation",
        sectionSubtitle:
          "Review downward hour correction requests and execute audited meter moderations. Routine farmer/technician meter updates are restricted to the owner and assigned technician.",
        pendingTitle: "Pending Downward Hour Corrections",
        pendingEmpty: "No pending hour correction requests.",
        approveBtn: "Approve Correction",
        rejectBtn: "Reject Correction",
        reviewNotePlaceholder: "Optional admin review note…",
        approvedToast: "Hour correction approved and applied.",
        rejectedToast: "Hour correction rejected.",
        staleToast: "Correction auto-rejected: equipment meter changed prior to your review.",
        moderationTitle: "Audited Direct Meter Moderation",
        selectMachine: "Select Equipment",
        moderatedHoursLabel: "Corrected Meter Reading (hrs)",
        categoryLabel: "Moderation Category",
        categories: {
          TYPO_REVERSAL: "Typo Reversal",
          METER_REPLACEMENT: "Meter Replacement (Resets Baseline)",
          DISPUTED_READING_FIX: "Disputed Reading Fix",
        },
        reasonLabel: "Audit Reason (min 15 chars)",
        reasonPlaceholder: "Document verification details for audit trail and farmer transparency…",
        evidenceLabel: "Evidence Reference (required for Meter Replacement, min 5 chars)",
        evidencePlaceholder: "e.g. JOB-TB-4412 / New VDO Hour Gauge Serial #MH-889",
        submitModeration: "Apply Audited Moderation",
        moderationSuccess: "Meter moderation applied and logged.",
      },
      facilityGovernance: {
        soloClosureNoticeTitle: "Facility Owner Notice",
        soloClosureNoticeBody:
          "If you own a workshop facility, co-staffed workshops must transfer ownership first. Active solo workshops must be permanently closed from Technician Portal before deleting your account.",
        ownershipTransferRequired:
          "Transfer facility ownership or remove active workshop members before deleting your account.",
        activeRepairsExist:
          "Complete, cancel, or reroute all active workshop repairs before deleting your account.",
        unreleasedCustodyExists:
          "Confirm physical release of all checked-in workshop machinery before deleting your account.",
        activeReservationsExist:
          "Active workshop bay reservations must expire, cancel, or be rerouted before deleting your account.",
        soloClosureRequired:
          "Close your owned workshop facility before deleting your account. Visit Technician Portal -> Manage Workshop -> Governance to close it permanently.",
        closedWorkshopBadge: "Closed / Inactive",
        closedWorkshopNotice:
          "This workshop facility is permanently closed. Contact details are redacted and operations are ceased.",
        contactRedacted: "Contact Redacted",
        closeWorkshopButton: "Close Workshop Permanently",
        closeWorkshopConfirmTitle: "Permanently Close Workshop?",
        closeWorkshopConfirmWarning:
          "This action is permanent and irreversible. The workshop will cease all operations, invitations will be revoked, and contact details will be scrubbed upon account deletion.",
        closeWorkshopPrerequisites:
          "Prerequisites: All active teammates must be removed, open repairs completed/cancelled, machinery released from bay custody, and bay reservations expired or cancelled.",
        typeWorkshopNameToConfirm: "Type the exact workshop name to confirm:",
        closeWorkshopPermanentAction: "Close Workshop Permanently",
        closingWorkshop: "Closing workshop…",
        workshopClosedSuccess: "Workshop facility closed permanently.",
        unassignedClosedOwner: "Workshop Closed (No Active Owner)",
      },
      maintenanceProfile: {
        label: "Maintenance Profile",
        auto: "Auto (Match Equipment Type)",
        thresher: "Thresher (Isolated Rule Profile)",
        thresherBadge: "Thresher Profile",
        helperText:
          "Use Thresher for threshing machinery registered under Harvester so combine-harvester rules stay excluded.",
      },
      preventiveAlerts: {
        sectionTitle: "Preventive Maintenance & Health Alerts",
        sectionSubtitle: "Meter-anchored and seasonal maintenance reminders for your machine.",
        dormantNotice:
          "No verified OEM or ICAR preventive maintenance rules are active yet. Alerts will appear automatically once verified rules are published.",
        noDueAlerts: "No preventive maintenance alerts are currently due for this machine.",
        evaluateBtn: "Refresh Alerts",
        evaluatingBtn: "Refreshing…",
        dueBadge: "{count} Maintenance Due",
        snoozedBadge: "Snoozed",
        severity: {
          DUE_SOON: "Due Soon",
          DUE: "Due Now",
          OVERDUE: "Overdue",
          SNOOZED: "Snoozed",
          RESOLVED_TERRABYTE: "Resolved (TerraByte)",
          RESOLVED_EXTERNAL: "Resolved (External)",
        },
        hoursRemaining: "{hours} hrs remaining",
        hoursOverdue: "{hours} hrs past interval",
        targetMeter: "Due at {hours} hrs",
        targetDate: "Due by {date}",
        snoozedUntil: "Snoozed until {date}",
        snoozeAction: "Snooze",
        snoozeDaysLabel: "Snooze Duration",
        days7: "7 days",
        days14: "14 days",
        days30: "30 days",
        snoozeNoteLabel: "Snooze Reason (optional)",
        snoozeNotePlaceholder: "e.g. Waiting until cotton picking finishes…",
        confirmSnooze: "Confirm Snooze",
        cancelSnooze: "Cancel",
        snoozeSuccess: "Maintenance alert snoozed.",
        refreshedToast: "Preventive maintenance alerts refreshed.",
      },
      vidarbhaAdvisories: {
        cardTitle: "Vidarbha Seasonal & Crop Advisories",
        dormantNotice:
          "No validated Vidarbha agronomy advisories are active for this season and crop profile yet.",
        cropScope: "Crop Scope",
        allCrops: "All Vidarbha Crops",
        peakMonthTag: "Peak Monsoon Check",
        seasonLabels: {
          PRE_KHARIF: "Pre-Kharif (May–Jun)",
          MID_SEASON: "Mid-Season / Monsoon (Jul–Sep)",
          HARVEST_PRE_RABI: "Harvest & Pre-Rabi (Oct–Nov)",
          OFF_SEASON: "Off-Season",
        },
      },
      externalMaintenance: {
        cardTitle: "External Service & Self-Log History",
        formTitle: "Log External Maintenance",
        unverifiedBadge: "Farmer-Reported External Service (Unverified)",
        historicalConflictTitle: "Back-Dated Meter Conflict Retained",
        historicalConflictNote:
          "The entered reading exceeded the current machine meter on a past date, so the current operating meter was preserved.",
        serviceDateLabel: "Service Date",
        meterHoursLabel: "Meter Reading at Service (hrs)",
        ruleSelectLabel: "Preventive Rule Addressed (optional)",
        ruleNoneOption: "General External Service (No Specific Rule)",
        workSummaryLabel: "Work Performed (min 5 chars)",
        workSummaryPlaceholder: "e.g. Replaced engine oil, oil filter, and cleaned fuel strainer…",
        providerNoteLabel: "Garage / Mechanic Note (optional)",
        providerNotePlaceholder: "e.g. Patidar Diesel Works, Wardha",
        submitButton: "Save External Service Log",
        submittingButton: "Saving…",
        saveSuccess: "External maintenance log recorded.",
        emptyHistory: "No farmer-reported external service logs recorded yet.",
        editButton: "Edit Log",
        deleteButton: "Delete",
        editTitle: "Edit External Maintenance Log",
        saveEditButton: "Save Changes",
        savingEditButton: "Updating…",
        cancelEditButton: "Cancel",
        amendSuccess: "External maintenance log updated and alerts recalculated.",
        deleteConfirm:
          "Delete this unverified external maintenance log and recalculate maintenance alerts?",
        deleteSuccess: "External maintenance log deleted.",
        syncStatusLabels: {
          ADVANCED_CURRENT_METER: "Meter Advanced",
          MATCHED_CURRENT_METER: "Matched Meter",
          HISTORICAL_RETAINED_BELOW_CURRENT: "Historical Entry",
          HISTORICAL_CONFLICT_RETAINED: "Historical Conflict Retained",
        },
      },
      equipmentRemoval: {
        button: "Remove Machine",
        dialogTitle: "Remove or Archive Machine",
        dialogBodyClean:
          "This machine has no repair or service records. Removing it permanently deletes it from your farm fleet.",
        dialogBodyHistory:
          "This machine has completed repair or service history. Removing it archives the machine from your active fleet while preserving immutable service invoices.",
        activeRepairBlocked:
          "Complete or cancel all active repairs on this machine before removing it.",
        confirmDeleteButton: "Delete Permanently",
        confirmArchiveButton: "Archive Machine",
        deletingButton: "Removing…",
        cancelButton: "Cancel",
        deletedToast: "Machine permanently deleted from your fleet.",
        archivedToast: "Machine archived while preserving historical service records.",
      },
      preventivePackages: {
        sectionTitle: "Curated Preventive Service Packages",
        sectionSubtitle: "Verified maintenance bundles aligned with your equipment profile.",
        dormantNotice:
          "No validated preventive service packages are active for this equipment profile yet.",
        inspectFirstDisclosure:
          "Quote provided after technician inspection — no guaranteed fixed prices.",
        coveredRulesLabel: "Covered Rules",
        checklistLabel: "Inspection & Service Checklist",
        turnaroundLabel: "Est. Turnaround",
        bookButton: "1-Click Book Service",
        inRepairDisabled: "Active repair in progress",
        dialogTitle: "Book Preventive Service Package",
        deliveryModeLabel: "Service Delivery Mode",
        doorstepOption: "Doorstep Service",
        doorstepDesc: "A verified technician visits your machine location for preventive service.",
        workshopDropoffOption: "Workshop Drop-Off (24h Bay Hold)",
        workshopDropoffDesc:
          "Bring your machine to an approved workshop with an automatic 24-hour bay hold.",
        immobileLockedNotice:
          "This machine is currently marked immobile, so only Doorstep Service is permitted.",
        facilityLabel: "Approved Workshop Facility",
        facilityPlaceholder: "Select a drop-off workshop…",
        noFacilitiesNotice: "No drop-off approved workshops are currently available.",
        linkedAlertLabel: "Open Alert Covered (optional)",
        linkedAlertAutoNone: "General preventive package booking",
        notesLabel: "Farmer Notes (optional)",
        notesPlaceholder: "e.g. Available after 8 AM near borewell road…",
        confirmBookingButton: "Confirm Preventive Booking",
        bookingInProgress: "Booking…",
        cancelButton: "Cancel",
        bookingSuccess: "Preventive service booked! Job {{jobNumber}} created.",
        bookingSuccessDropoff:
          "Preventive workshop drop-off booked ({{jobNumber}}) with a 24-hour bay hold.",
        repairDetailBadge: "Preventive Maintenance",
        repairDetailScopeTitle: "Curated Preventive Package Scope",
        repairDetailPackageCode: "Package Code",
        repairDetailAlertLinked:
          "Linked to your open preventive maintenance alert; resolves upon verified completion.",
        seasonLabels: {
          PRE_KHARIF: "Pre-Kharif",
          MID_SEASON: "Mid-Season / Monsoon",
          HARVEST_PRE_RABI: "Harvest & Pre-Rabi",
          ALL_SEASON: "All-Season",
        },
      },
      checklists: {
        sectionTitle: "Technician Inspection Checklist",
        sectionSubtitle: "Live itemized verification status recorded for this repair.",
        progressSummary:
          "{{completed}} of {{total}} checks reviewed ({{requiredCompleted}} / {{requiredTotal}} mandatory)",
        mandatoryTag: "Mandatory",
        optionalTag: "Optional",
        attentionBadge: "{{count}} flagged for attention",
        replacedBadge: "{{count}} replaced",
        notesLabel: "Technician note",
        emptyNotice: "No structured checklist items attached to this repair yet.",
        allMandatoryComplete: "All mandatory inspection items checked",
        stateLabels: {
          PENDING: "Pending",
          PASS: "Passed",
          ATTENTION_NEEDED: "Attention Needed",
          REPLACED: "Replaced",
          NOT_APPLICABLE: "Not Applicable",
        },
      },
    },
  },
  hi: {
    phase15: {
      primaryCrops: {
        label: "मुख्य फसल",
        optional: "वैकल्पिक",
        notSet: "सेट नहीं है",
        COTTON: "कपास",
        SOYBEAN: "सोयाबीन",
        PADDY: "धान",
        CITRUS: "संतरा / नींबूवर्गीय",
        WHEAT_GRAM: "गेहूँ / चना",
        MIXED: "मिश्रित फसलें",
      },
      equipmentProfile: {
        title: "मशीन प्रोफ़ाइल और मुख्य फसल",
        saveProfile: "प्रोफ़ाइल सहेजें",
        savingProfile: "सहेजा जा रहा है…",
        profileSaved: "मशीन प्रोफ़ाइल अपडेट हो गई।",
        immobileBadge: "अचल खराबी",
      },
      hourLogging: {
        cardTitle: "संचालन घंटे दर्ज करें",
        techCardTitle: "मशीन के संचालन घंटे दर्ज करें",
        currentMeter: "वर्तमान मीटर",
        baselineHours: "आधारभूत घंटे",
        hoursInputLabel: "मीटर रीडिंग (घंटे)",
        notesLabel: "टिप्पणी (वैकल्पिक)",
        notesPlaceholder: "जैसे बुवाई के बाद मीटर जांच, मरम्मत पूर्व निरीक्षण…",
        submitButton: "संचालन घंटे सहेजें",
        submittingButton: "सहेजा जा रहा है…",
        logSuccess: "संचालन घंटे सफलतापूर्वक अपडेट हो गए।",
        correctionModeHint:
          "दर्ज मान वर्तमान मीटर से कम है। इसे सबमिट करने पर सेवा केंद्र एडमिन सत्यापन के लिए सुधार अनुरोध भेजा जाएगा।",
        correctionReasonLabel: "घंटे कम करने का कारण (न्यूनतम 10 अक्षर)",
        correctionReasonPlaceholder:
          "समझाएं कि रीडिंग वर्तमान मीटर से कम क्यों है (जैसे टाइपिंग त्रुटि, मीटर खराबी)…",
        submitCorrectionButton: "घंटे सुधार का अनुरोध करें",
        correctionSuccess: "सुधार अनुरोध समीक्षा के लिए सेवा केंद्र एडमिन को भेजा गया।",
        ledgerTitle: "संचालन घंटे ऑडिट खाता",
        ledgerEmpty: "अभी तक कोई संचालन घंटे दर्ज नहीं किए गए हैं।",
        correctionsTitle: "घंटे सुधार और मॉडरेशन इतिहास",
        correctionsEmpty: "कोई सुधार या मॉडरेशन रिकॉर्ड नहीं है।",
        previousCol: "पिछला",
        recordedCol: "दर्ज",
        sourceCol: "स्रोत",
        roleCol: "भूमिका",
        notesCol: "विवरण",
        dateCol: "तिथि",
        statusCol: "स्थिति",
        adminReadOnlyNote:
          "नियमित मीटर प्रविष्टि केवल मशीन मालिक किसान या सक्रिय रूप से नियुक्त तकनीशियन द्वारा की जाती है। एडमिन केवल सुधारों की समीक्षा और ऑडिट मॉडरेशन करते हैं।",
      },
      preAcceptanceLock: {
        title: "स्वीकृति-पूर्व प्रतिबंध",
        description:
          "संचालन घंटे, मरम्मत नोट्स या चेकलिस्ट दर्ज करने से पहले इस मरम्मत कार्य को स्वीकार करें।",
      },
      adminGovernance: {
        sectionTitle: "घंटे प्रबंधन और मीटर मॉडरेशन",
        sectionSubtitle:
          "कम किए गए घंटों के अनुरोधों की समीक्षा करें और ऑडिटेड मीटर मॉडरेशन लागू करें।",
        pendingTitle: "लंबित घंटे सुधार अनुरोध",
        pendingEmpty: "कोई लंबित घंटे सुधार अनुरोध नहीं है।",
        approveBtn: "सुधार स्वीकृत करें",
        rejectBtn: "अस्वीकार करें",
        reviewNotePlaceholder: "वैकल्पिक समीक्षा टिप्पणी…",
        approvedToast: "घंटे सुधार स्वीकृत और लागू किया गया।",
        rejectedToast: "घंटे सुधार अस्वीकार किया गया।",
        staleToast: "सुधार स्वतः अस्वीकृत: समीक्षा से पहले मशीन का मीटर बदल गया था।",
        moderationTitle: "ऑडिटेड प्रत्यक्ष मीटर मॉडरेशन",
        selectMachine: "मशीन चुनें",
        moderatedHoursLabel: "संशोधित मीटर रीडिंग (घंटे)",
        categoryLabel: "मॉडरेशन श्रेणी",
        categories: {
          TYPO_REVERSAL: "टाइपिंग त्रुटि सुधार",
          METER_REPLACEMENT: "मीटर प्रतिस्थापन (नया आधार)",
          DISPUTED_READING_FIX: "विवादित रीडिंग सुधार",
        },
        reasonLabel: "ऑडिट कारण (न्यूनतम 15 अक्षर)",
        reasonPlaceholder: "ऑडिट रिकॉर्ड और किसान पारदर्शिता के लिए सत्यापन विवरण लिखें…",
        evidenceLabel: "साक्ष्य संदर्भ (मीटर प्रतिस्थापन हेतु अनिवार्य, न्यूनतम 5 अक्षर)",
        evidencePlaceholder: "जैसे JOB-TB-4412 / नया मीटर सीरियल नंबर",
        submitModeration: "ऑडिटेड मॉडरेशन लागू करें",
        moderationSuccess: "मीटर मॉडरेशन सफलतापूर्वक लागू और दर्ज हो गया।",
      },
      facilityGovernance: {
        soloClosureNoticeTitle: "कार्यशाला मालिक सूचना",
        soloClosureNoticeBody:
          "यदि आपके पास कार्यशाला सुविधा है, तो सह-कार्यरत कार्यशालाओं का स्वामित्व पहले स्थानांतरित किया जाना चाहिए। सक्रिय कार्यशालाओं को खाता हटाने से पहले तकनीशियन पोर्टल से स्थायी रूप से बंद किया जाना चाहिए।",
        ownershipTransferRequired:
          "अपना खाता हटाने से पहले कार्यशाला का स्वामित्व स्थानांतरित करें या सक्रिय सदस्यों को हटाएं।",
        activeRepairsExist:
          "अपना खाता हटाने से पहले कार्यशाला की सभी सक्रिय मरम्मत पूरी करें, रद्द करें या पुनः रूट करें।",
        unreleasedCustodyExists:
          "अपना खाता हटाने से पहले चेक-इन की गई सभी मशीनों की भौतिक सुपुर्दगी की पुष्टि करें।",
        activeReservationsExist:
          "अपना खाता हटाने से पहले कार्यशाला बे आरक्षण समाप्त, रद्द या पुनः रूट होने चाहिए।",
        soloClosureRequired:
          "अपना खाता हटाने से पहले अपनी कार्यशाला बंद करें। इसे स्थायी रूप से बंद करने के लिए तकनीशियन पोर्टल -> कार्यशाला प्रबंधन -> शासन पर जाएं।",
        closedWorkshopBadge: "बंद / निष्क्रिय",
        closedWorkshopNotice:
          "यह कार्यशाला स्थायी रूप से बंद है। संपर्क विवरण हटा दिए गए हैं और संचालन समाप्त कर दिया गया है।",
        contactRedacted: "संपर्क विवरण हटा दिया गया",
        closeWorkshopButton: "कार्यशाला स्थायी रूप से बंद करें",
        closeWorkshopConfirmTitle: "क्या कार्यशाला स्थायी रूप से बंद करें?",
        closeWorkshopConfirmWarning:
          "यह कार्रवाई स्थायी और अपरिवर्तनीय है। कार्यशाला सभी कार्य बंद कर देगी, निमंत्रण रद्द कर दिए जाएंगे, और खाता हटाने पर संपर्क विवरण हटा दिए जाएंगे।",
        closeWorkshopPrerequisites:
          "शर्तें: सभी सक्रिय सहकर्मियों को हटाया जाना चाहिए, खुली मरम्मत पूरी/रद्द होनी चाहिए, मशीनों की कस्टडी जारी होनी चाहिए, और बे आरक्षण समाप्त या रद्द होने चाहिए।",
        typeWorkshopNameToConfirm: "पुष्टि करने के लिए कार्यशाला का सटीक नाम टाइप करें:",
        closeWorkshopPermanentAction: "कार्यशाला स्थायी रूप से बंद करें",
        closingWorkshop: "कार्यशाला बंद की जा रही है…",
        workshopClosedSuccess: "कार्यशाला स्थायी रूप से बंद कर दी गई है।",
        unassignedClosedOwner: "कार्यशाला बंद (कोई सक्रिय मालिक नहीं)",
      },
      maintenanceProfile: {
        label: "रखरखाव प्रोफ़ाइल",
        auto: "स्वचालित (मशीन प्रकार के अनुसार)",
        thresher: "थ्रेशर (पृथक नियम प्रोफ़ाइल)",
        thresherBadge: "थ्रेशर प्रोफ़ाइल",
        helperText:
          "हार्वेस्टर श्रेणी में दर्ज थ्रेशर मशीनों के लिए थ्रेशर चुनें ताकि कंबाइन-हार्वेस्टर नियम अलग रहें।",
      },
      preventiveAlerts: {
        sectionTitle: "निवारक रखरखाव और स्वास्थ्य अलर्ट",
        sectionSubtitle: "आपकी मशीन के घंटों और मौसम पर आधारित रखरखाव सूचनाएं।",
        dormantNotice:
          "अभी कोई सत्यापित OEM या ICAR निवारक रखरखाव नियम सक्रिय नहीं हैं। नियम प्रकाशित होने पर अलर्ट अपने आप दिखेंगे।",
        noDueAlerts: "इस मशीन के लिए अभी कोई रखरखाव अलर्ट बकाया नहीं है।",
        evaluateBtn: "अलर्ट जांचें",
        evaluatingBtn: "जांच हो रही है…",
        dueBadge: "{count} रखरखाव बकाया",
        snoozedBadge: "स्थगित",
        severity: {
          DUE_SOON: "जल्द देय",
          DUE: "अभी देय",
          OVERDUE: "समय-सीमा पार",
          SNOOZED: "स्थगित",
          RESOLVED_TERRABYTE: "पूर्ण (टेराबाइट)",
          RESOLVED_EXTERNAL: "पूर्ण (बाहरी सेवा)",
        },
        hoursRemaining: "{hours} घंटे शेष",
        hoursOverdue: "{hours} घंटे अतिरिक्त",
        targetMeter: "{hours} घंटे पर देय",
        targetDate: "{date} तक देय",
        snoozedUntil: "{date} तक स्थगित",
        snoozeAction: "स्थगित करें",
        snoozeDaysLabel: "स्थगन अवधि",
        days7: "7 दिन",
        days14: "14 दिन",
        days30: "30 दिन",
        snoozeNoteLabel: "स्थगित करने का कारण (वैकल्पिक)",
        snoozeNotePlaceholder: "जैसे कपास तुड़ाई समाप्त होने तक प्रतीक्षा…",
        confirmSnooze: "स्थगित करें",
        cancelSnooze: "रद्द करें",
        snoozeSuccess: "रखरखाव अलर्ट स्थगित कर दिया गया।",
        refreshedToast: "निवारक रखरखाव अलर्ट अपडेट हो गए।",
      },
      vidarbhaAdvisories: {
        cardTitle: "विदर्भ मौसमी और फसल सलाह",
        dormantNotice:
          "इस मौसम और फसल प्रोफ़ाइल के लिए अभी कोई सत्यापित विदर्भ कृषि सलाह सक्रिय नहीं है।",
        cropScope: "फसल दायरा",
        allCrops: "सभी विदर्भ फसलें",
        peakMonthTag: "मानसून मुख्य जांच",
        seasonLabels: {
          PRE_KHARIF: "खरीफ-पूर्व (मई–जून)",
          MID_SEASON: "मध्य-मौसम / मानसून (जुलाई–सितंबर)",
          HARVEST_PRE_RABI: "कटाई और रबी-पूर्व (अक्टूबर–नवंबर)",
          OFF_SEASON: "ऑफ-सीजन समय",
        },
      },
      externalMaintenance: {
        cardTitle: "बाहरी सर्विस और स्व-लॉग इतिहास",
        formTitle: "बाहरी रखरखाव दर्ज करें",
        unverifiedBadge: "किसान-दर्ज बाहरी सर्विस (असत्यापित)",
        historicalConflictTitle: "पुरानी तिथि का मीटर अंतर सुरक्षित",
        historicalConflictNote:
          "पुरानी तिथि पर दर्ज रीडिंग वर्तमान मीटर से अधिक थी, इसलिए मशीन का वर्तमान मीटर सुरक्षित रखा गया है।",
        serviceDateLabel: "सर्विस तिथि",
        meterHoursLabel: "सर्विस के समय मीटर (घंटे)",
        ruleSelectLabel: "संबंधित रखरखाव नियम (वैकल्पिक)",
        ruleNoneOption: "सामान्य बाहरी सर्विस (कोई विशेष नियम नहीं)",
        workSummaryLabel: "किए गए कार्य का विवरण (न्यूनतम 5 अक्षर)",
        workSummaryPlaceholder: "जैसे इंजन ऑयल, ऑयल फिल्टर बदला और ईंधन छलनी साफ की…",
        providerNoteLabel: "गैरेज / मैकेनिक विवरण (वैकल्पिक)",
        providerNotePlaceholder: "जैसे पाटीदार डीजल वर्क्स, वर्धा",
        submitButton: "बाहरी सर्विस लॉग सहेजें",
        submittingButton: "सहेजा जा रहा है…",
        saveSuccess: "बाहरी रखरखाव रिकॉर्ड सहेजा गया।",
        emptyHistory: "अभी तक कोई किसान-दर्ज बाहरी सर्विस लॉग नहीं है।",
        editButton: "संपादित करें",
        deleteButton: "हटाएं",
        editTitle: "बाहरी रखरखाव लॉग संपादित करें",
        saveEditButton: "परिवर्तन सहेजें",
        savingEditButton: "अपडेट हो रहा है…",
        cancelEditButton: "रद्द करें",
        amendSuccess: "बाहरी रखरखाव लॉग अपडेट किया गया और अलर्ट पुनः गणना की गई।",
        deleteConfirm:
          "क्या आप इस अपुष्ट बाहरी रखरखाव लॉग को हटाकर अलर्ट पुनः गणना करना चाहते हैं?",
        deleteSuccess: "बाहरी रखरखाव लॉग हटाया गया।",
        syncStatusLabels: {
          ADVANCED_CURRENT_METER: "मीटर आगे बढ़ाया",
          MATCHED_CURRENT_METER: "मीटर मेल खाया",
          HISTORICAL_RETAINED_BELOW_CURRENT: "पुराना रिकॉर्ड",
          HISTORICAL_CONFLICT_RETAINED: "मीटर अंतर सुरक्षित",
        },
      },
      equipmentRemoval: {
        button: "मशीन हटाएं",
        dialogTitle: "मशीन हटाएं या संग्रहीत करें",
        dialogBodyClean:
          "इस मशीन का कोई मरम्मत या सर्विस इतिहास नहीं है। इसे हटाने पर यह आपके बेड़े से स्थायी रूप से हट जाएगी।",
        dialogBodyHistory:
          "इस मशीन का पूर्ण मरम्मत या सर्विस इतिहास मौजूद है। हटाने पर यह सक्रिय सूची से संग्रहीत हो जाएगी और चालान सुरक्षित रहेंगे।",
        activeRepairBlocked:
          "इस मशीन को हटाने से पहले सभी सक्रिय मरम्मत अनुरोध पूर्ण या रद्द करें।",
        confirmDeleteButton: "स्थायी रूप से हटाएं",
        confirmArchiveButton: "मशीन संग्रहीत करें",
        deletingButton: "हटाया जा रहा है…",
        cancelButton: "रद्द करें",
        deletedToast: "मशीन आपके बेड़े से स्थायी रूप से हटा दी गई।",
        archivedToast: "मशीन संग्रहीत की गई और ऐतिहासिक सर्विस रिकॉर्ड सुरक्षित रखे गए।",
      },
      preventivePackages: {
        sectionTitle: "चयनित निवारक सर्विस पैकेज",
        sectionSubtitle: "आपकी मशीन प्रोफ़ाइल के अनुरूप सत्यापित रखरखाव पैकेज।",
        dormantNotice:
          "इस मशीन प्रोफ़ाइल के लिए अभी कोई सत्यापित निवारक सर्विस पैकेज सक्रिय नहीं है।",
        inspectFirstDisclosure:
          "तकनीशियन की जांच के बाद ही कोटेशन दिया जाएगा — कोई निश्चित मूल्य गारंटी नहीं।",
        coveredRulesLabel: "शामिल नियम",
        checklistLabel: "जांच और सर्विस सूची",
        turnaroundLabel: "अनुमानित समय",
        bookButton: "1-क्लिक में बुक करें",
        inRepairDisabled: "सक्रिय मरम्मत जारी है",
        dialogTitle: "निवारक सर्विस पैकेज बुक करें",
        deliveryModeLabel: "सर्विस का तरीका",
        doorstepOption: "खेत/घर पर सर्विस",
        doorstepDesc: "सत्यापित तकनीशियन निवारक सर्विस के लिए आपके स्थान पर आएगा।",
        workshopDropoffOption: "वर्कशॉप ड्रॉप-ऑफ (24 घंटे बे होल्ड)",
        workshopDropoffDesc:
          "मशीन को स्वीकृत वर्कशॉप पर ले जाएं; 24 घंटे का बे आरक्षण तुरंत मिलेगा।",
        immobileLockedNotice:
          "यह मशीन अभी अचल (इमोबाइल) चिह्नित है, इसलिए केवल खेत/घर पर सर्विस ही उपलब्ध है।",
        facilityLabel: "स्वीकृत वर्कशॉप चुनें",
        facilityPlaceholder: "ड्रॉप-ऑफ वर्कशॉप चुनें…",
        noFacilitiesNotice: "अभी कोई स्वीकृत ड्रॉप-ऑफ वर्कशॉप उपलब्ध नहीं है।",
        linkedAlertLabel: "संबंधित खुला अलर्ट (वैकल्पिक)",
        linkedAlertAutoNone: "सामान्य निवारक पैकेज बुकिंग",
        notesLabel: "किसान नोट (वैकल्पिक)",
        notesPlaceholder: "जैसे सुबह 8 बजे के बाद बोरवेल रोड के पास उपलब्ध…",
        confirmBookingButton: "निवारक बुकिंग की पुष्टि करें",
        bookingInProgress: "बुक हो रहा है…",
        cancelButton: "रद्द करें",
        bookingSuccess: "निवारक सर्विस बुक हो गई! जॉब {{jobNumber}} बनाया गया।",
        bookingSuccessDropoff:
          "निवारक वर्कशॉप ड्रॉप-ऑफ ({{jobNumber}}) 24 घंटे बे होल्ड के साथ बुक हुआ।",
        repairDetailBadge: "निवारक रखरखाव",
        repairDetailScopeTitle: "चयनित निवारक पैकेज कार्य-विवरण",
        repairDetailPackageCode: "पैकेज कोड",
        repairDetailAlertLinked:
          "यह बुकिंग आपके खुले रखरखाव अलर्ट से जुड़ी है; सत्यापित कार्य पूर्ण होने पर अलर्ट बंद होगा।",
        seasonLabels: {
          PRE_KHARIF: "खरीफ-पूर्व",
          MID_SEASON: "मध्य-मौसम / मानसून",
          HARVEST_PRE_RABI: "कटाई और रबी-पूर्व",
          ALL_SEASON: "सभी मौसम",
        },
      },
      checklists: {
        sectionTitle: "तकनीशियन जांच सूची (चेकलिस्ट)",
        sectionSubtitle: "इस मरम्मत के लिए दर्ज की गई लाइव क्रमवार जांच स्थिति।",
        progressSummary:
          "{{total}} में से {{completed}} जांच पूर्ण ({{requiredTotal}} में से {{requiredCompleted}} अनिवार्य)",
        mandatoryTag: "अनिवार्य",
        optionalTag: "वैकल्पिक",
        attentionBadge: "{{count}} पर ध्यान आवश्यक",
        replacedBadge: "{{count}} बदला गया",
        notesLabel: "तकनीशियन टिप्पणी",
        emptyNotice: "इस मरम्मत के लिए अभी कोई जांच सूची नहीं जोड़ी गई है।",
        allMandatoryComplete: "सभी अनिवार्य जांच बिंदु पूर्ण हो चुके हैं",
        stateLabels: {
          PENDING: "लंबित",
          PASS: "सही (पास)",
          ATTENTION_NEEDED: "ध्यान आवश्यक",
          REPLACED: "बदला गया",
          NOT_APPLICABLE: "लागू नहीं",
        },
      },
    },
  },
  mr: {
    phase15: {
      primaryCrops: {
        label: "मुख्य पीक",
        optional: "पर्यायी",
        notSet: "निश्चित केलेले नाही",
        COTTON: "कापूस",
        SOYBEAN: "सोयाबीन",
        PADDY: "भात",
        CITRUS: "संत्रा / लिंबूवर्गीय",
        WHEAT_GRAM: "गहू / हरभरा",
        MIXED: "मिश्र पिके",
      },
      equipmentProfile: {
        title: "यंत्र प्रोफाइल आणि मुख्य पीक",
        saveProfile: "प्रोफाइल जतन करा",
        savingProfile: "जतन करत आहे…",
        profileSaved: "यंत्र प्रोफाइल अद्ययावत झाली.",
        immobileBadge: "निश्चल बिघाड",
      },
      hourLogging: {
        cardTitle: "चालण्याचे तास नोंदवा",
        techCardTitle: "यंत्राचे चालण्याचे तास नोंदवा",
        currentMeter: "सध्याचे मीटर",
        baselineHours: "मूळ आधार तास",
        hoursInputLabel: "मीटर नोंद (तास)",
        notesLabel: "नोंद टीप (पर्यायी)",
        notesPlaceholder: "उदा. पेरणीनंतरची मीटर तपासणी, दुरुस्तीपूर्व पाहणी…",
        submitButton: "चालण्याचे तास जतन करा",
        submittingButton: "जतन करत आहे…",
        logSuccess: "चालण्याचे तास यशस्वीरित्या अद्ययावत झाले.",
        correctionModeHint:
          "नोंदवलेले तास सध्याच्या मीटरपेक्षा कमी आहेत. सबमिट केल्यास सेवा केंद्र प्रशासकाच्या पडताळणीसाठी दुरुस्ती विनंती पाठवली जाईल.",
        correctionReasonLabel: "तास कमी करण्याचे कारण (किमान 10 अक्षरे)",
        correctionReasonPlaceholder:
          "सध्याच्या मीटरपेक्षा नोंद कमी का आहे ते लिहा (उदा. टायपिंग चूक, मीटर बिघाड)…",
        submitCorrectionButton: "तास दुरुस्तीची विनंती करा",
        correctionSuccess: "तास दुरुस्ती विनंती सेवा केंद्र प्रशासकाकडे तपासणीसाठी पाठवली.",
        ledgerTitle: "चालण्याचे तास ऑडिट नोंदवही",
        ledgerEmpty: "अद्याप चालण्याचे तास नोंदवलेले नाहीत.",
        correctionsTitle: "तास दुरुस्ती व नियंत्रण इतिहास",
        correctionsEmpty: "कोणतीही दुरुस्ती किंवा नियंत्रण नोंद नाही.",
        previousCol: "मागील",
        recordedCol: "नोंदवलेले",
        sourceCol: "स्रोत",
        roleCol: "भूमिका",
        notesCol: "तपशील",
        dateCol: "दिनांक",
        statusCol: "स्थिती",
        adminReadOnlyNote:
          "नियमित तास नोंद फक्त मालक शेतकरी किंवा नेमलेल्या सक्रिय तंत्रज्ञाकडून केली जाते. प्रशासक फक्त दुरुस्त्या तपासून ऑडिटेड बदल करतात.",
      },
      preAcceptanceLock: {
        title: "स्वीकृतीपूर्व निर्बंध",
        description:
          "चालण्याचे तास, दुरुस्ती नोंदी किंवा तपासणी यादी भरण्यापूर्वी हे दुरुस्ती काम स्वीकारा.",
      },
      adminGovernance: {
        sectionTitle: "तास नियंत्रण आणि मीटर दुरुस्ती",
        sectionSubtitle: "तास कमी करण्याच्या विनंत्या तपासा आणि ऑडिटेड मीटर बदल लागू करा.",
        pendingTitle: "प्रलंबित तास दुरुस्ती विनंत्या",
        pendingEmpty: "कोणत्याही प्रलंबित तास दुरुस्ती विनंत्या नाहीत.",
        approveBtn: "दुरुस्ती मंजूर करा",
        rejectBtn: "नाकारा",
        reviewNotePlaceholder: "पर्यायी पुनरावलोकन टीप…",
        approvedToast: "तास दुरुस्ती मंजूर करून लागू केली.",
        rejectedToast: "तास दुरुस्ती नाकारली.",
        staleToast: "विनंती आपोआप नाकारली: तुमच्या तपासणीपूर्वी यंत्राचे मीटर बदलले होते.",
        moderationTitle: "ऑडिटेड थेट मीटर सुधारणा",
        selectMachine: "यंत्र निवडा",
        moderatedHoursLabel: "सुधारित मीटर नोंद (तास)",
        categoryLabel: "सुधारणा प्रकार",
        categories: {
          TYPO_REVERSAL: "टायपिंग चूक दुरुस्ती",
          METER_REPLACEMENT: "मीटर बदल (नवीन मूळ आधार)",
          DISPUTED_READING_FIX: "वादग्रस्त नोंद सुधारणा",
        },
        reasonLabel: "ऑडिट कारण (किमान 15 अक्षरे)",
        reasonPlaceholder: "ऑडिट नोंदीसाठी आणि शेतकरी पारदर्शकतेसाठी पडताळणी तपशील लिहा…",
        evidenceLabel: "पुराव्याचा संदर्भ (मीटर बदलासाठी आवश्यक, किमान 5 अक्षरे)",
        evidencePlaceholder: "उदा. JOB-TB-4412 / नवीन मीटर अनुक्रमांक",
        submitModeration: "ऑडिटेड सुधारणा लागू करा",
        moderationSuccess: "मीटर सुधारणा यशस्वीरित्या लागू आणि नोंदवली.",
      },
      facilityGovernance: {
        soloClosureNoticeTitle: "कार्यशाळा मालक सूचना",
        soloClosureNoticeBody:
          "आपल्याकडे कार्यशाळा असल्यास, सहकारी असलेल्या कार्यशाळांचे मालकी हक्क प्रथम हस्तांतरित केले पाहिजेत. खाते हटवण्यापूर्वी तंत्रज्ञ पोर्टलवरून सक्रिय कार्यशाळा कायमस्वरूपी बंद केल्या पाहिजेत.",
        ownershipTransferRequired:
          "आपले खाते हटवण्यापूर्वी कार्यशाळेची मालकी हस्तांतरित करा किंवा सक्रिय सदस्यांना काढून टाका.",
        activeRepairsExist:
          "आपले खाते हटवण्यापूर्वी कार्यशाळेतील सर्व सक्रिय दुरुस्त्या पूर्ण करा, रद्द करा किंवा इतरत्र वळवा.",
        unreleasedCustodyExists:
          "आपले खाते हटवण्यापूर्वी तपासणीसाठी जमा केलेल्या सर्व यंत्रसामग्रीच्या प्रत्यक्ष वितरणाची खात्री करा.",
        activeReservationsExist:
          "आपले खाते हटवण्यापूर्वी कार्यशाळा बे आरक्षणे मुदत संपलेली, रद्द केलेली किंवा इतरत्र वळवलेली असावीत.",
        soloClosureRequired:
          "आपले खाते हटवण्यापूर्वी आपल्या मालकीची कार्यशाळा बंद करा. ती कायमस्वरूपी बंद करण्यासाठी तंत्रज्ञ पोर्टल -> कार्यशाळा व्यवस्थापन -> प्रशासन वर जा.",
        closedWorkshopBadge: "बंद / निष्क्रिय",
        closedWorkshopNotice:
          "ही कार्यशाळा कायमस्वरूपी बंद आहे. संपर्क माहिती हटवली आहे आणि कामकाज थांबवले आहे.",
        contactRedacted: "संपर्क माहिती काढली",
        closeWorkshopButton: "कार्यशाळा कायमस्वरूपी बंद करा",
        closeWorkshopConfirmTitle: "कार्यशाळा कायमस्वरूपी बंद करायची का?",
        closeWorkshopConfirmWarning:
          "ही कृती कायमस्वरूपी आणि अपरिवर्तनीय आहे. कार्यशाळेचे सर्व कामकाज थांबेल, निमंत्रणे रद्द केली जातील आणि खाते हटवताना संपर्क माहिती काढून टाकली जाईल.",
        closeWorkshopPrerequisites:
          "अटी: सर्व सक्रिय सहकारी काढले पाहिजेत, चालू दुरुस्त्या पूर्ण/रद्द असाव्यात, यंत्रसामग्री ताब्यातून मुक्त केलेली असावी आणि बे आरक्षणे रद्द किंवा संपलेली असावीत.",
        typeWorkshopNameToConfirm: "पुष्टी करण्यासाठी कार्यशाळेचे अचूक नाव टाईप करा:",
        closeWorkshopPermanentAction: "कार्यशाळा कायमस्वरूपी बंद करा",
        closingWorkshop: "कार्यशाला बंद होत आहे…",
        workshopClosedSuccess: "कार्यशाळा कायमस्वरूपी बंद करण्यात आली आहे.",
        unassignedClosedOwner: "कार्यशाळा बंद (सक्रिय मालक नाही)",
      },
      maintenanceProfile: {
        label: "देखभाल प्रोफाइल",
        auto: "स्वयंचलित (यंत्र प्रकारानुसार)",
        thresher: "थ्रेशर (स्वतंत्र नियम प्रोफाइल)",
        thresherBadge: "थ्रेशर प्रोफाइल",
        helperText:
          "हार्वेस्टर प्रकारात नोंदवलेल्या थ्रेशर यंत्रांसाठी थ्रेशर निवडा जेणेकरून कंबाइन-हार्वेस्टर नियम वेगळे राहतील.",
      },
      preventiveAlerts: {
        sectionTitle: "प्रतिबंधात्मक देखभाल आणि आरोग्य सूचना",
        sectionSubtitle: "यंत्राचे तास आणि हंगामानुसार देखभाल स्मरणपत्रे.",
        dormantNotice:
          "सध्या कोणतेही पडताळलेले OEM किंवा ICAR देखभाल नियम सक्रिय नाहीत. पडताळलेले नियम प्रसिद्ध झाल्यावर सूचना आपोआप दिसतील.",
        noDueAlerts: "या यंत्रासाठी सध्या कोणतीही देखभाल सूचना देय नाही.",
        evaluateBtn: "सूचना तपासा",
        evaluatingBtn: "तपासत आहे…",
        dueBadge: "{count} देखभाल देय",
        snoozedBadge: "तात्पुरती पुढे ढकलली",
        severity: {
          DUE_SOON: "लवकरच देय",
          DUE: "आता देय",
          OVERDUE: "मुदत उलटली",
          SNOOZED: "पुढे ढकलली",
          RESOLVED_TERRABYTE: "पूर्ण (टेराबाइट)",
          RESOLVED_EXTERNAL: "पूर्ण (बाह्य सेवा)",
        },
        hoursRemaining: "{hours} तास शिल्लक",
        hoursOverdue: "{hours} तास जास्त",
        targetMeter: "{hours} तासांनी देय",
        targetDate: "{date} पर्यंत देय",
        snoozedUntil: "{date} पर्यंत पुढे ढकलली",
        snoozeAction: "पुढे ढकला",
        snoozeDaysLabel: "पुढे ढकलण्याचा कालावधी",
        days7: "7 दिवस",
        days14: "14 दिवस",
        days30: "30 दिवस",
        snoozeNoteLabel: "पुढे ढकलण्याचे कारण (पर्यायी)",
        snoozeNotePlaceholder: "उदा. कापूस वेचणी पूर्ण होईपर्यंत थांबा…",
        confirmSnooze: "पुष्टी करा",
        cancelSnooze: "रद्द करा",
        snoozeSuccess: "देखभाल सूचना पुढे ढकलली.",
        refreshedToast: "प्रतिबंधात्मक देखभाल सूचना अद्ययावत झाल्या.",
      },
      vidarbhaAdvisories: {
        cardTitle: "विदर्भ हंगामी व पीक सल्ले",
        dormantNotice:
          "या हंगामासाठी व पिकासाठी सध्या कोणताही प्रमाणित विदर्भ कृषी सल्ला सक्रिय नाही.",
        cropScope: "पीक व्याप्ती",
        allCrops: "सर्व विदर्भ पिके",
        peakMonthTag: "मुख्य पावसाळी तपासणी",
        seasonLabels: {
          PRE_KHARIF: "खरीप-पूर्व (मे–जून)",
          MID_SEASON: "हंगाम मध्य / पावसाळा (जुलै–सप्टें)",
          HARVEST_PRE_RABI: "कापणी व रब्बी-पूर्व (ऑक्टो–नोव्हें)",
          OFF_SEASON: "हंगामबाह्य कालावधी",
        },
      },
      externalMaintenance: {
        cardTitle: "बाह्य सेवा आणि स्व-नोंद इतिहास",
        formTitle: "बाह्य देखभाल नोंदवा",
        unverifiedBadge: "शेतकरी-नोंदवलेली बाह्य सेवा (अपडताळलेली)",
        historicalConflictTitle: "मागील तारखेची मीटर विसंगती जतन",
        historicalConflictNote:
          "मागील तारखेस नोंदवलेले तास सध्याच्या मीटरपेक्षा जास्त असल्यामुळे सध्याचे चालू मीटर तसेच जतन केले आहे.",
        serviceDateLabel: "सेवा दिनांक",
        meterHoursLabel: "सेवेच्या वेळचे मीटर (तास)",
        ruleSelectLabel: "संबंधित देखभाल नियम (पर्यायी)",
        ruleNoneOption: "सर्वसाधारण बाह्य सेवा (विशिष्ट नियम नाही)",
        workSummaryLabel: "केलेल्या कामाचा तपशील (किमान 5 अक्षरे)",
        workSummaryPlaceholder: "उदा. इंजिन ऑईल, ऑईल फिल्टर बदलले आणि डिझेल गाळणी साफ केली…",
        providerNoteLabel: "गॅरेज / मेकॅनिक माहिती (पर्यायी)",
        providerNotePlaceholder: "उदा. पाटीदार डिझेल वर्क्स, वर्धा",
        submitButton: "बाह्य सेवा नोंद जतन करा",
        submittingButton: "जतन करत आहे…",
        saveSuccess: "बाह्य देखभाल नोंद जतन झाली.",
        emptyHistory: "अद्याप कोणतीही शेतकरी-नोंदवलेली बाह्य सेवा नोंद नाही.",
        editButton: "संपादित करा",
        deleteButton: "हटवा",
        editTitle: "बाह्य देखभाल नोंद संपादित करा",
        saveEditButton: "बदल जतन करा",
        savingEditButton: "अद्यतनित करत आहे…",
        cancelEditButton: "रद्द करा",
        amendSuccess: "बाह्य देखभाल नोंद सुधारली आणि अलर्ट पुन्हा मोजले गेले.",
        deleteConfirm: "ही अपडताळलेली बाह्य देखभाल नोंद हटवून अलर्ट पुन्हा मोजायचे का?",
        deleteSuccess: "बाह्य देखभाल नोंद हटवली.",
        syncStatusLabels: {
          ADVANCED_CURRENT_METER: "मीटर पुढे वाढवले",
          MATCHED_CURRENT_METER: "मीटर जुळले",
          HISTORICAL_RETAINED_BELOW_CURRENT: "जुनी नोंद",
          HISTORICAL_CONFLICT_RETAINED: "मीटर विसंगती जतन",
        },
      },
      equipmentRemoval: {
        button: "यंत्र काढून टाका",
        dialogTitle: "यंत्र काढून टाका किंवा संग्रहित करा",
        dialogBodyClean:
          "या यंत्राची कोणतीही दुरुस्ती किंवा सेवा नोंद नाही. काढून टाकल्यास ते कायमचे हटवले जाईल.",
        dialogBodyHistory:
          "या यंत्राची पूर्ण झालेली सेवा नोंद आहे. काढून टाकल्यास ते सक्रिय यादीतून संग्रहित केले जाईल आणि सेवा पावत्या सुरक्षित राहतील.",
        activeRepairBlocked:
          "हे यंत्र काढून टाकण्यापूर्वी सर्व सक्रिय दुरुस्ती कामे पूर्ण किंवा रद्द करा.",
        confirmDeleteButton: "कायमचे हटवा",
        confirmArchiveButton: "यंत्र संग्रहित करा",
        deletingButton: "काढत आहे…",
        cancelButton: "रद्द करा",
        deletedToast: "यंत्र तुमच्या ताफ्यातून कायमचे हटवले गेले.",
        archivedToast: "यंत्र संग्रहित केले गेले आणि ऐतिहासिक सेवा नोंदी सुरक्षित ठेवल्या.",
      },
      preventivePackages: {
        sectionTitle: "निवडक प्रतिबंधात्मक सेवा पॅकेजेस",
        sectionSubtitle: "तुमच्या यंत्र प्रोफाइलनुसार प्रमाणित देखभाल पॅकेजेस.",
        dormantNotice:
          "या यंत्र प्रोफाइलसाठी सध्या कोणतेही प्रमाणित प्रतिबंधात्मक सेवा पॅकेज सक्रिय नाही.",
        inspectFirstDisclosure:
          "तंत्रज्ञाच्या तपासणीनंतरच दरपत्रक (कोट) दिले जाईल — निश्चित किंमतीची हमी नाही.",
        coveredRulesLabel: "समाविष्ट नियम",
        checklistLabel: "तपासणी व सेवा यादी",
        turnaroundLabel: "अंदाजे कालावधी",
        bookButton: "1-क्लिक बुकिंग करा",
        inRepairDisabled: "सक्रिय दुरुस्ती सुरू आहे",
        dialogTitle: "प्रतिबंधात्मक सेवा पॅकेज बुक करा",
        deliveryModeLabel: "सेवेचा प्रकार",
        doorstepOption: "शेतावर / घरपोच सेवा",
        doorstepDesc: "प्रमाणित तंत्रज्ञ प्रतिबंधात्मक सेवेसाठी तुमच्या ठिकाणी येईल.",
        workshopDropoffOption: "वर्कशॉप ड्रॉप-ऑफ (24 तास बे होल्ड)",
        workshopDropoffDesc:
          "यंत्र मान्यताप्राप्त वर्कशॉपवर आणा; 24 तासांचे बे आरक्षण आपोआप मिळेल.",
        immobileLockedNotice:
          "हे यंत्र सध्या अचल (इमोबाइल) नोंदवलेले आहे, त्यामुळे फक्त घरपोच सेवा उपलब्ध आहे.",
        facilityLabel: "मान्यताप्राप्त वर्कशॉप निवडा",
        facilityPlaceholder: "ड्रॉप-ऑफ वर्कशॉप निवडा…",
        noFacilitiesNotice: "सध्या कोणतेही मान्यताप्राप्त ड्रॉप-ऑफ वर्कशॉप उपलब्ध नाही.",
        linkedAlertLabel: "संबंधित खुला अलर्ट (पर्यायी)",
        linkedAlertAutoNone: "सर्वसाधारण प्रतिबंधात्मक पॅकेज बुकिंग",
        notesLabel: "शेतकरी नोंद (पर्यायी)",
        notesPlaceholder: "उदा. सकाळी 8 नंतर बोअरवेल रोडजवळ उपलब्ध…",
        confirmBookingButton: "प्रतिबंधात्मक बुकिंग निश्चित करा",
        bookingInProgress: "बुक करत आहे…",
        cancelButton: "रद्द करा",
        bookingSuccess: "प्रतिबंधात्मक सेवा बुक झाली! जॉब {{jobNumber}} तयार झाला.",
        bookingSuccessDropoff:
          "प्रतिबंधात्मक वर्कशॉप ड्रॉप-ऑफ ({{jobNumber}}) 24 तास बे होल्डसह बुक झाले.",
        repairDetailBadge: "प्रतिबंधात्मक देखभाल",
        repairDetailScopeTitle: "निवडक प्रतिबंधात्मक पॅकेज तपशील",
        repairDetailPackageCode: "पॅकेज कोड",
        repairDetailAlertLinked:
          "ही बुकिंग तुमच्या खुल्या देखभाल अलर्टशी जोडलेली आहे; काम पूर्ण झाल्यावर अलर्ट बंद होईल.",
        seasonLabels: {
          PRE_KHARIF: "खरीप-पूर्व",
          MID_SEASON: "हंगाम मध्य / पावसाळा",
          HARVEST_PRE_RABI: "कापणी व रब्बी-पूर्व",
          ALL_SEASON: "सर्व हंगाम",
        },
      },
      checklists: {
        sectionTitle: "तंत्रज्ञ तपासणी यादी (चेकलिस्ट)",
        sectionSubtitle: "या दुरुस्तीसाठी नोंदवलेली थेट मुद्दा-निहाय तपासणी स्थिती.",
        progressSummary:
          "{{total}} पैकी {{completed}} तपासण्या पूर्ण ({{requiredTotal}} पैकी {{requiredCompleted}} अनिवार्य)",
        mandatoryTag: "अनिवार्य",
        optionalTag: "पर्यायी",
        attentionBadge: "{{count}} मुद्द्यांवर लक्ष आवश्यक",
        replacedBadge: "{{count}} भाग बदलले",
        notesLabel: "तंत्रज्ञ टीप",
        emptyNotice: "या दुरुस्तीसाठी अद्याप कोणतीही तपासणी यादी जोडलेली नाही.",
        allMandatoryComplete: "सर्व अनिवार्य तपासणी मुद्दे पूर्ण झाले आहेत",
        stateLabels: {
          PENDING: "प्रलंबित",
          PASS: "योग्य (पास)",
          ATTENTION_NEEDED: "लक्ष आवश्यक",
          REPLACED: "बदलले",
          NOT_APPLICABLE: "लागू नाही",
        },
      },
    },
  },
};
