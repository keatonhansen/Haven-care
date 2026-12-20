// Shared by the backend (filing scans) and the frontend (checklists).
// Canonical list of all required documents for move-in
// key: internal identifier, label: display name, category: grouping, required: must be completed before move-in

export type DocumentType = {
  key: string;
  label: string;
  category: string;
  signable: boolean; // can be sent for e-signature
  required: boolean;
  /** Also required when the resident lives in memory care / a secure unit. */
  memoryCareRequired?: boolean;
  templateUrl?: string; // CDN URL to a blank template PDF
  wordUrl?: string; // CDN URL to an editable Word version, when available
};

/** Memory care is recorded as free text in the care level field. */
export const isMemoryCare = (careLevel?: string) => /memory|secure/i.test(careLevel ?? "");

export const isRequiredFor = (doc: DocumentType, careLevel?: string) =>
  doc.required || (!!doc.memoryCareRequired && isMemoryCare(careLevel));

export const requiredDocsFor = (careLevel?: string) => DOCUMENT_TYPES.filter((d) => isRequiredFor(d, careLevel));

export const DOCUMENT_TYPES: DocumentType[] = [
  // Pre-Admission
  {
    key: "reservation",
    label: "Reservation Agreement",
    category: "Pre-Admission",
    signable: true,
    required: true,
  },
  {
    key: "reservation_deposit",
    label: "Reservation Deposit",
    category: "Pre-Admission",
    signable: false,
    required: true,
  },
  {
    key: "physician_paperwork",
    label: "Physician Paperwork",
    category: "Pre-Admission",
    signable: false,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_amj0nflJRqkXL7G5XH3Ys4YL",
    wordUrl: "https://hercules-cdn.com/file_exrSSyQ74Jq8ympIEtMtb6qN",
  },
  {
    key: "application_for_residency",
    label: "Application for Residency",
    category: "Pre-Admission",
    signable: true,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_OcmcWhvyyPggH7s9aCKHAanv",
  },
  {
    key: "resident_facesheet",
    label: "Resident Information / Facesheet",
    category: "Pre-Admission",
    signable: false,
    required: true,
    wordUrl: "https://hercules-cdn.com/file_Z8gS9oQ4LSrnwu18WIhqBQrZ",
  },
  // Consents & Agreements
  {
    key: "consent_to_photograph",
    label: "Consent to Photograph",
    category: "Consents & Agreements",
    signable: true,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_0Zcq7KmjqRAz5Q5LosxwSujX",
    wordUrl: "https://hercules-cdn.com/file_lzEXPIVwsQ0SMxyLwIi3LeY1",
  },
  {
    key: "medication_destruction",
    label: "Medication Destruction & Disposal",
    category: "Consents & Agreements",
    signable: true,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_0kxEpkeOTB3W54IYN2MQTILU",
    wordUrl: "https://hercules-cdn.com/file_nquOjBVPVE81yfi1q2U0Xtqw",
  },
  {
    key: "food_preference",
    label: "Food Preference Form",
    category: "Consents & Agreements",
    signable: false,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_jEdcK0kLWlljQSyU5Z9NM6Vo",
    wordUrl: "https://hercules-cdn.com/file_LR4XqQzJfrYXiypLUv116vtW",
  },
  {
    key: "getting_to_know_you",
    label: "Getting to Know You",
    category: "Consents & Agreements",
    signable: false,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_sdQ70VxJW6e1oZIELk4a7yJh",
  },
  // Financial
  {
    key: "recurring_payment",
    label: "Recurring Payment Authorization",
    category: "Financial",
    signable: true,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_Bys4lVpnKPjHxbjSkUUH5kUA",
  },
  {
    key: "one_time_payment",
    label: "One Time Payment Form",
    category: "Financial",
    signable: true,
    required: false,
  },
  {
    key: "initial_payment",
    label: "Initial Payment",
    category: "Financial",
    signable: false,
    required: true,
  },
  // Residency
  {
    key: "residency_agreement",
    label: "Residency Agreement",
    category: "Residency",
    signable: true,
    required: true,
  },
  {
    key: "negotiated_risk",
    label: "Negotiated Risk Agreement",
    category: "Residency",
    signable: true,
    required: false,
    templateUrl: "https://hercules-cdn.com/file_Pwh17VaxQJiv14hcboZoeAkw",
  },
  {
    key: "addendums",
    label: "Addendums",
    category: "Residency",
    signable: true,
    required: false,
  },
  {
    key: "pharmacy_agreement",
    label: "Pharmacy Agreement",
    category: "Residency",
    signable: true,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_J2naP0S8Vnmza7OdUTsnslJw",
  },
  // Admission Rights (R432-270-10)
  {
    key: "resident_rights_ack",
    label: "Resident Rights Acknowledgment",
    category: "Admission Rights",
    signable: true,
    required: true,
  },
  {
    key: "secure_unit_agreement",
    label: "Secure Unit Admission Agreement",
    category: "Admission Rights",
    signable: true,
    required: false,
    memoryCareRequired: true,
  },
  {
    key: "wander_risk_agreement",
    label: "Wander Risk Agreement",
    category: "Admission Rights",
    signable: true,
    required: false,
    memoryCareRequired: true,
  },
  // Medical & Legal
  {
    key: "advanced_directive",
    label: "Advanced Directive / Living Will / POLST",
    category: "Medical & Legal",
    signable: false,
    required: false,
    templateUrl: "https://hercules-cdn.com/file_x22bVcYcodPRzYUtcgVw003f",
  },
  // Move-In
  {
    key: "nursing_move_in_checklist",
    label: "Move-In Checklist (Nursing)",
    category: "Move-In",
    signable: false,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_CyRp7s7lNgsDZhWImn3TLxOF",
  },
  {
    key: "pre_move_in_instructions",
    label: "Pre Move-In Instructions (given to family)",
    category: "Move-In",
    signable: false,
    required: true,
    templateUrl: "https://hercules-cdn.com/file_FI5U8q3HnuktrASzzXUWa16d",
  },
  {
    key: "welcome_folder",
    label: "Welcome Folder / Basket",
    category: "Move-In",
    signable: false,
    required: false,
  },
];

export const DOCUMENT_CATEGORIES = [
  "Pre-Admission",
  "Consents & Agreements",
  "Financial",
  "Residency",
  "Admission Rights",
  "Medical & Legal",
  "Move-In",
] as const;
