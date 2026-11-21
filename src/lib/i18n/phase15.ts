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
    },
  },
};
