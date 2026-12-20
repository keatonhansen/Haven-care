// Shared constants for RaiseTracker — safe to import in both frontend and backend

export const REQUIREMENTS = [
  { id: "food_handler",   label: "Food Handler's Card",            category: "credentials", required: true,  points: 50 },
  { id: "fingerprint",    label: "Fingerprint Clearance",          category: "credentials", required: true,  points: 50 },
  { id: "role_cert",      label: "Role-Specific Certifications",   category: "credentials", required: true,  points: 40 },
  { id: "onboarding",     label: "Onboarding & Orientation",       category: "training",    required: true,  points: 30 },
  { id: "compliance",     label: "Annual Compliance Training",     category: "training",    required: true,  points: 40 },
  { id: "role_training",  label: "Role-Specific Training",         category: "training",    required: true,  points: 35 },
  { id: "extra_training", label: "Additional / Voluntary Training",category: "training",    required: false, points: 20 },
  { id: "attendance",     label: "Attendance & Punctuality",       category: "core_comp",   required: true,  points: 45 },
  { id: "performance",    label: "Performance Review (Meets+)",    category: "core_comp",   required: true,  points: 60 },
  { id: "conduct",        label: "No Active Disciplinary Actions", category: "core_comp",   required: true,  points: 45 },
  { id: "tenure",         label: "Tenure Minimum Met",             category: "core_comp",   required: true,  points: 30 },
  { id: "teamwork",       label: "Teamwork & Communication",       category: "core_comp",   required: false, points: 25 },
] as const;

export const CAT_LABELS: Record<string, string> = {
  credentials: "Credentials & Compliance",
  training: "Training Completion",
  core_comp: "Core Competencies",
};
