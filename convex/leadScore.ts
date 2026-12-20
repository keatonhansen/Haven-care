// Pure lead-scoring logic shared by the backend (pipeline/analytics queries) and tests.
// Score is 0-100 built from pipeline stage, recent engagement, recency, source quality
// and follow-up discipline. Intentionally simple and explainable: every point has a reason.

export type LeadStage = "inquiry" | "tour" | "application" | "approved" | "moved_in" | "moved_out";
export type LeadSource = "website" | "referral" | "walk_in" | "phone" | "social_media" | "hospital" | "other";
export type ScoreTier = "hot" | "warm" | "cold";

export type ScoreInput = {
  stage: LeadStage;
  source?: LeadSource;
  nextFollowUpDate?: string; // YYYY-MM-DD
  activities: { type: string; at: number }[]; // at = ms timestamp
};

export type ScoreResult = { score: number; tier: ScoreTier; reasons: string[]; lastTouchAt: number | null };

const DAY = 86_400_000;

const STAGE_POINTS: Record<LeadStage, number> = {
  inquiry: 10, tour: 30, application: 45, approved: 55, moved_in: 100, moved_out: 0,
};

const SOURCE_POINTS: Record<LeadSource, number> = {
  referral: 10, hospital: 10, walk_in: 8, phone: 5, website: 3, social_media: 3, other: 0,
};

// Staff touches = real outreach, not automatic stage-change entries
const TOUCH_TYPES = new Set(["call", "tour", "email", "note"]);

export const HOT_THRESHOLD = 60;
export const WARM_THRESHOLD = 35;

export function tierFor(score: number): ScoreTier {
  if (score >= HOT_THRESHOLD) return "hot";
  if (score >= WARM_THRESHOLD) return "warm";
  return "cold";
}

export function scoreLead(input: ScoreInput, now: number, today: string): ScoreResult {
  const reasons: string[] = [];
  let score = STAGE_POINTS[input.stage];
  reasons.push(`${input.stage.replace("_", " ")} stage (+${score})`);

  const touches = input.activities.filter((a) => TOUCH_TYPES.has(a.type));
  const recentTouches = touches.filter((a) => now - a.at <= 30 * DAY).length;
  const engagement = Math.min(recentTouches * 5, 20);
  if (engagement > 0) {
    score += engagement;
    reasons.push(`${recentTouches} touch${recentTouches === 1 ? "" : "es"} in 30 days (+${engagement})`);
  }

  if (input.activities.some((a) => a.type === "tour") && input.stage === "inquiry") {
    // Tour logged but stage not advanced yet: still a strong buying signal
    score += 10;
    reasons.push("Toured (+10)");
  }

  const lastTouchAt = input.activities.length ? Math.max(...input.activities.map((a) => a.at)) : null;
  if (lastTouchAt !== null) {
    const days = (now - lastTouchAt) / DAY;
    if (days <= 3) { score += 15; reasons.push("Contacted in last 3 days (+15)"); }
    else if (days <= 7) { score += 10; reasons.push("Contacted this week (+10)"); }
    else if (days <= 14) { score += 5; reasons.push("Contacted in last 2 weeks (+5)"); }
    else if (days > 30) { score -= 10; reasons.push("No contact in 30+ days (-10)"); }
  }

  if (input.source) {
    const pts = SOURCE_POINTS[input.source];
    if (pts > 0) { score += pts; reasons.push(`${input.source.replace("_", " ")} source (+${pts})`); }
  }

  if (input.nextFollowUpDate) {
    if (input.nextFollowUpDate < today) { score -= 10; reasons.push("Follow-up overdue (-10)"); }
    else { score += 5; reasons.push("Follow-up scheduled (+5)"); }
  }

  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  return { score: clamped, tier: tierFor(clamped), reasons, lastTouchAt };
}

const STAGE_RANK: Record<LeadStage, number> = {
  inquiry: 0, tour: 1, application: 2, approved: 3, moved_in: 4, moved_out: 4,
};

export function reachedStage(stage: LeadStage, target: LeadStage): boolean {
  return STAGE_RANK[stage] >= STAGE_RANK[target];
}

export function isMovedIn(stage: LeadStage): boolean {
  return stage === "moved_in" || stage === "moved_out";
}
